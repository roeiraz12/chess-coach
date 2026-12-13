import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { saveProfile } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { fillUserColors } from '../../services/import/importGames';
import { ChessToken } from '../../components/ChessToken';
import { t } from '../../i18n/t';
import type { LocalProfile, MoveNotation } from '../../model/types';
import pageStyles from '../Page.module.css';
import controls from '../../components/controls.module.css';
import styles from './SettingsPage.module.css';

const NOTATIONS: {
  value: MoveNotation;
  label: 'settings.figurine' | 'settings.san';
  sample: string;
}[] = [
  { value: 'figurine', label: 'settings.figurine', sample: '♘f3' },
  { value: 'san', label: 'settings.san', sample: 'Nf3' },
];

/** More → Settings: the Chess.com username and the move notation (spec 4.5, lesson 6). */
export function SettingsPage() {
  const profile = useProfile();
  return (
    <section>
      <Link to="/more" className={controls.back}>
        {t('settings.back')}
      </Link>
      <h1 className={pageStyles.title}>{t('settings.title')}</h1>
      {profile ? (
        // The name field starts from the saved name once; later saves keep what was typed.
        <SettingsForm profile={profile} />
      ) : (
        <p className={pageStyles.muted}>{t('common.loading')}</p>
      )}
    </section>
  );
}

function SettingsForm({ profile }: { profile: LocalProfile }) {
  const [username, setUsername] = useState(profile.chessUsername ?? '');
  const [message, setMessage] = useState<string | null>(null);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    const name = username.trim();
    await saveProfile({ chessUsername: name || null });
    const changed = name ? await fillUserColors(name) : 0;
    setMessage(changed > 0 ? t('settings.savedColors', { count: changed }) : t('settings.saved'));
  }

  function setNotation(moveNotation: MoveNotation) {
    void saveProfile({ settings: { ...profile.settings, moveNotation } });
  }

  return (
    <>
      <form className={controls.group} onSubmit={onSave}>
        <label htmlFor="username" className={controls.label}>
          {t('settings.username')}
        </label>
        <div className={controls.row}>
          <input
            id="username"
            className={controls.input}
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setMessage(null);
            }}
            dir="ltr"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
          />
          <button type="submit" className={`${controls.primary} ${styles.save}`}>
            {t('settings.save')}
          </button>
        </div>
        <p className={pageStyles.muted} role="status">
          {message ?? t('settings.usernameHint')}
        </p>
      </form>

      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('settings.notation')}</legend>
        <div className={controls.row}>
          {NOTATIONS.map((n) => (
            <button
              key={n.value}
              type="button"
              className={styles.choice}
              aria-pressed={profile.settings.moveNotation === n.value}
              onClick={() => setNotation(n.value)}
            >
              <span className={styles.sample}>
                <ChessToken>{n.sample}</ChessToken>
              </span>
              {t(n.label)}
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { saveProfile } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { fillUserColors } from '../../services/import/importGames';
import { ChessToken } from '../../components/ChessToken';
import { t, type StringKey } from '../../i18n/t';
import type { AnalysisProfile, LocalProfile, MoveNotation } from '../../model/types';
import { LEVEL_ORDER } from '../../services/engine/config';
import { queueRunner } from '../../services/analysis/queue';
import { clearAllData } from '../../services/storage/clearAll';
import { DAILY_LIMITS, DEFAULT_DAILY_LIMIT, type DailyLimit } from '../../services/training/daily';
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

/**
 * More → Settings: Chess.com username, analysis level, move notation (spec 4.5, lesson 6),
 * exercises a day (A4.3), saving games against the bot (A5), board sounds (ADR-0012), and deleting all data on this device.
 */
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

  function setSounds(sounds: boolean) {
    void saveProfile({ settings: { ...profile.settings, sounds } });
  }

  function setDailyLimit(dailyLimit: DailyLimit) {
    void saveProfile({ settings: { ...profile.settings, dailyLimit } });
  }

  function setSaveBotGames(saveBotGames: boolean) {
    void saveProfile({ settings: { ...profile.settings, saveBotGames } });
  }

  function setProfileIncludesBots(profileIncludesBots: boolean) {
    void saveProfile({ settings: { ...profile.settings, profileIncludesBots } });
  }

  function setLevel(analysisProfile: AnalysisProfile) {
    void saveProfile({ settings: { ...profile.settings, analysisProfile } });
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

      {/* One level for the whole app (owner, 2026-12-14): the library queue and opened games. */}
      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('settings.level')}</legend>
        <div className={styles.levels}>
          {LEVEL_ORDER.map((level) => (
            <button
              key={level}
              type="button"
              className={styles.level}
              aria-pressed={profile.settings.analysisProfile === level}
              onClick={() => setLevel(level)}
            >
              <span className={styles.levelName}>{t(`level.${level}` as StringKey)}</span>
              <span className={styles.levelTime}>
                {t(`settings.levelTime.${level}` as StringKey)}
              </span>
            </button>
          ))}
        </div>
        <p className={pageStyles.muted}>{t('settings.levelHint')}</p>
      </fieldset>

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

      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('settings.dailyLimit')}</legend>
        <div className={controls.row}>
          {DAILY_LIMITS.map((n) => (
            <button
              key={n}
              type="button"
              className={styles.choice}
              aria-pressed={(profile.settings.dailyLimit ?? DEFAULT_DAILY_LIMIT) === n}
              onClick={() => setDailyLimit(n)}
            >
              {n}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('settings.saveBotGames')}</legend>
        <div className={controls.row}>
          {([true, false] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              className={styles.choice}
              aria-pressed={(profile.settings.saveBotGames ?? true) === on}
              onClick={() => setSaveBotGames(on)}
            >
              {t(on ? 'settings.yes' : 'settings.no')}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('profile.settingBots')}</legend>
        <div className={controls.row}>
          {([true, false] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              className={styles.choice}
              aria-pressed={(profile.settings.profileIncludesBots ?? false) === on}
              onClick={() => setProfileIncludesBots(on)}
            >
              {t(on ? 'settings.yes' : 'settings.no')}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('settings.sounds')}</legend>
        <div className={controls.row}>
          {([true, false] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              className={styles.choice}
              aria-pressed={profile.settings.sounds === on}
              onClick={() => setSounds(on)}
            >
              {t(on ? 'settings.soundsOn' : 'settings.soundsOff')}
            </button>
          ))}
        </div>
      </fieldset>

      <DeleteAll />
    </>
  );
}

/** One tap opens the question; only "yes" deletes (owner, 2026-12-14). */
function DeleteAll() {
  const [mode, setMode] = useState<'closed' | 'confirm' | 'deleting'>('closed');

  async function deleteAll() {
    setMode('deleting');
    // Stop this window's analysis, so nothing is written back after the tables are emptied.
    await clearAllData({ beforeClear: () => queueRunner().stop() });
    location.assign('/'); // a fresh start: the queue and the screens read the empty database
  }

  if (mode === 'closed') {
    return (
      <div className={controls.group}>
        <button type="button" className={styles.deleteAll} onClick={() => setMode('confirm')}>
          {t('settings.deleteAll')}
        </button>
      </div>
    );
  }
  return (
    <div
      className={`${controls.group} ${styles.confirm}`}
      role="alertdialog"
      aria-labelledby="del-q"
      // The question opens at the bottom of the page: bring its buttons above the bars.
      ref={(el) => el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })}
    >
      <p id="del-q" className={styles.confirmText}>
        {t('settings.deleteAllQuestion')}
      </p>
      <div className={controls.row}>
        <button
          type="button"
          className={`${controls.primary} ${styles.danger}`}
          disabled={mode === 'deleting'}
          onClick={() => void deleteAll()}
        >
          {t('settings.deleteAllYes')}
        </button>
        <button
          type="button"
          className={controls.secondary}
          disabled={mode === 'deleting'}
          onClick={() => setMode('closed')}
        >
          {t('library.cancel')}
        </button>
      </div>
    </div>
  );
}

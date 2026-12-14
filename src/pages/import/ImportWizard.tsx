import { useState } from 'react';
import { Link } from 'react-router';
import { getProfile, saveProfile } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { fillUserColors, importGames, type ImportResult } from '../../services/import/importGames';
import {
  currentMonth,
  monthArchiveUrl,
  monthRange,
  monthsBetween,
  type Month,
} from '../../services/import/chesscomLinks';
import { t } from '../../i18n/t';
import type { ImportFilters, LocalProfile, Speed } from '../../model/types';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import { ImportSummary } from './ImportSummary';
import styles from './Import.module.css';

const SPEEDS: Exclude<Speed, 'unknown'>[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily'];

interface WizardSettings {
  username: string;
  from: Month;
  to: Month;
  speeds: Speed[]; // the chosen ones; all chosen = no time-control filter
  skipVariants: boolean;
  importFilteredWithoutStats: boolean;
}

function initialSettings(profile: LocalProfile): WizardSettings {
  const d = profile.settings.importDefaults;
  return {
    username: profile.chessUsername ?? '',
    from: currentMonth(),
    to: currentMonth(),
    speeds: d.speeds.length > 0 ? d.speeds : SPEEDS,
    skipVariants: d.skipVariants,
    importFilteredWithoutStats: d.importFilteredWithoutStats,
  };
}

function toFilters(s: WizardSettings): ImportFilters {
  const allSpeeds = SPEEDS.every((sp) => s.speeds.includes(sp));
  return {
    ...monthRange(s.from, s.to),
    speeds: allSpeeds ? [] : s.speeds,
    skipVariants: s.skipVariants,
    importFilteredWithoutStats: s.importFilteredWithoutStats,
  };
}

/**
 * "Import many games" (lesson 21): settings → a link per month → upload → summary.
 * The app never fetches from Chess.com itself (spec 4.5): the user downloads and uploads.
 */
export function ImportWizard() {
  const profile = useProfile();
  return (
    <section>
      <Link to="/import" className={controls.back}>
        {t('settings.back')}
      </Link>
      <h1 className={pageStyles.title}>{t('wizard.title')}</h1>
      {profile ? (
        <Wizard profile={profile} />
      ) : (
        <p className={pageStyles.muted}>{t('common.loading')}</p>
      )}
    </section>
  );
}

function Wizard({ profile }: { profile: LocalProfile }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [settings, setSettings] = useState(() => initialSettings(profile));
  const [result, setResult] = useState<ImportResult | null>(null);

  if (result) {
    return (
      <ImportSummary
        result={result}
        onMore={() => {
          setResult(null);
          setStep(1);
        }}
      />
    );
  }

  async function saveSettings() {
    const name = settings.username.trim();
    if (name !== profile.chessUsername) {
      await saveProfile({ chessUsername: name });
      await fillUserColors(name);
    }
    const { speeds, skipVariants, importFilteredWithoutStats } = toFilters(settings);
    const current = await getProfile();
    await saveProfile({
      settings: {
        ...current.settings,
        importDefaults: { speeds, skipVariants, importFilteredWithoutStats },
      },
    });
  }

  return (
    <>
      {step === 1 && (
        <StepSettings
          settings={settings}
          onChange={setSettings}
          onNext={async () => {
            await saveSettings();
            setStep(2);
          }}
        />
      )}
      {step === 2 && (
        <StepDownload settings={settings} onPrev={() => setStep(1)} onNext={() => setStep(3)} />
      )}
      {step === 3 && (
        <StepUpload
          settings={settings}
          onPrev={() => setStep(2)}
          onImport={async (text, fileName) => {
            setResult(
              await importGames(text, {
                source: 'file',
                fileName,
                filters: toFilters(settings),
                username: settings.username.trim(),
              }),
            );
          }}
        />
      )}
    </>
  );
}

function StepSettings({
  settings: s,
  onChange,
  onNext,
}: {
  settings: WizardSettings;
  onChange: (s: WizardSettings) => void;
  onNext: () => void;
}) {
  const set = (change: Partial<WizardSettings>) => onChange({ ...s, ...change });
  const toggleSpeed = (sp: Speed) =>
    set({ speeds: s.speeds.includes(sp) ? s.speeds.filter((x) => x !== sp) : [...s.speeds, sp] });
  const ready = s.username.trim() !== '' && s.speeds.length > 0 && s.from !== '' && s.to !== '';

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onNext();
      }}
    >
      <h2 className={styles.stepTitle}>
        {t('wizard.step', { n: 1 })} · {t('wizard.s1.title')}
      </h2>
      <p className={styles.note}>{t('wizard.s1.hint')}</p>

      <div className={controls.group}>
        <label htmlFor="w-user" className={controls.label}>
          {t('settings.username')}
        </label>
        <input
          id="w-user"
          className={controls.input}
          value={s.username}
          onChange={(e) => set({ username: e.target.value })}
          dir="ltr"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>

      <div className={`${controls.row} ${controls.group}`}>
        <label className={styles.month}>
          <span className={controls.label}>{t('wizard.from')}</span>
          <input
            type="month"
            className={controls.input}
            value={s.from}
            max={currentMonth()}
            onChange={(e) => set({ from: e.target.value })}
          />
        </label>
        <label className={styles.month}>
          <span className={controls.label}>{t('wizard.to')}</span>
          <input
            type="month"
            className={controls.input}
            value={s.to}
            max={currentMonth()}
            onChange={(e) => set({ to: e.target.value })}
          />
        </label>
      </div>

      <fieldset className={controls.group}>
        <legend className={controls.label}>{t('wizard.speeds')}</legend>
        <div className={controls.chips}>
          {SPEEDS.map((sp) => (
            <button
              key={sp}
              type="button"
              className={controls.chip}
              aria-pressed={s.speeds.includes(sp)}
              onClick={() => toggleSpeed(sp)}
            >
              {t(`speed.${sp}`)}
            </button>
          ))}
        </div>
      </fieldset>

      <div className={controls.group}>
        <label className={controls.check}>
          <input
            type="checkbox"
            checked={s.skipVariants}
            onChange={(e) => set({ skipVariants: e.target.checked })}
          />
          {t('wizard.skipVariants')}
        </label>
        <label className={controls.check}>
          <input
            type="checkbox"
            checked={s.importFilteredWithoutStats}
            onChange={(e) => set({ importFilteredWithoutStats: e.target.checked })}
          />
          {t('wizard.filteredWithoutStats')}
        </label>
      </div>

      <div className={controls.row}>
        <button type="submit" className={controls.primary} disabled={!ready}>
          {t('wizard.next')}
        </button>
      </div>
    </form>
  );
}

function StepDownload({
  settings,
  onPrev,
  onNext,
}: {
  settings: WizardSettings;
  onPrev: () => void;
  onNext: () => void;
}) {
  const [copied, setCopied] = useState<Month | null>(null);
  const months = monthsBetween(settings.from, settings.to).reverse(); // newest first

  return (
    <div>
      <h2 className={styles.stepTitle}>
        {t('wizard.step', { n: 2 })} · {t('wizard.s2.title')}
      </h2>
      <p className={styles.note}>{t('wizard.s2.hint')}</p>
      <ul className={styles.months}>
        {months.map((m) => {
          const url = monthArchiveUrl(settings.username, m);
          return (
            <li key={m} className={styles.monthRow}>
              <bdi dir="ltr" className={styles.monthName}>
                {m}
              </bdi>
              <a className={controls.secondary} href={url} target="_blank" rel="noreferrer">
                {t('wizard.open')}
              </a>
              <button
                type="button"
                className={controls.secondary}
                onClick={async () => {
                  await navigator.clipboard?.writeText(url);
                  setCopied(m);
                }}
              >
                {copied === m ? t('wizard.copied') : t('wizard.copy')}
              </button>
            </li>
          );
        })}
      </ul>
      <div className={controls.row}>
        <button type="button" className={controls.secondary} onClick={onPrev}>
          {t('wizard.prev')}
        </button>
        <button type="button" className={controls.primary} onClick={onNext}>
          {t('wizard.next')}
        </button>
      </div>
    </div>
  );
}

function StepUpload({
  settings,
  onPrev,
  onImport,
}: {
  settings: WizardSettings;
  onPrev: () => void;
  onImport: (text: string, fileName?: string) => Promise<void>;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = files.length > 0 || text.trim() !== '';

  async function run() {
    setBusy(true);
    try {
      const parts = await Promise.all(files.map((f) => f.text()));
      const all = [...parts, text].filter((p) => p.trim()).join('\n\n');
      await onImport(all, files.map((f) => f.name).join(', ') || undefined);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h2 className={styles.stepTitle}>
        {t('wizard.step', { n: 3 })} · {t('wizard.s3.title')}
      </h2>
      <p className={styles.note}>{t('wizard.s3.hint')}</p>
      <p className={styles.note}>
        {t('wizard.settingsSummary', {
          user: `⁨${settings.username.trim()}⁩`,
          from: settings.from,
          to: settings.to,
        })}
      </p>

      <div className={controls.group}>
        <label className={controls.secondary}>
          {files.length > 0
            ? t('wizard.filesChosen', { count: files.length })
            : t('wizard.chooseFile')}
          <input
            type="file"
            // No `accept`: Android knows no type for .pgn and greys the file out.
            // Any file can be chosen; text that is not PGN is reported in the summary.
            multiple
            className={styles.fileInput}
            onChange={(e) => setFiles([...(e.target.files ?? [])])}
          />
        </label>
      </div>

      <div className={controls.group}>
        <label htmlFor="w-paste" className={controls.label}>
          {t('wizard.orPaste')}
        </label>
        <textarea
          id="w-paste"
          className={controls.textarea}
          value={text}
          onChange={(e) => setText(e.target.value)}
          dir="ltr"
          spellCheck={false}
        />
      </div>

      <div className={controls.row}>
        <button type="button" className={controls.secondary} onClick={onPrev}>
          {t('wizard.prev')}
        </button>
        <button type="button" className={controls.primary} disabled={!ready || busy} onClick={run}>
          {busy ? t('import.working') : t('wizard.import')}
        </button>
      </div>
    </div>
  );
}

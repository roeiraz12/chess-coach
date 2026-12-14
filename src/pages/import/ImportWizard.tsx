import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { getProfile, saveProfile } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import {
  fillUserColors,
  importGames,
  type ImportProgress,
  type ImportResult,
} from '../../services/import/importGames';
import { parseInWorker } from '../../services/pgn/parseInWorker';
import {
  currentMonth,
  monthArchiveUrl,
  monthLabel,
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
  const [progress, setProgress] = useState<ImportProgress | null>(null);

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
          progress={progress}
          onImport={async (text, fileName) => {
            try {
              setResult(
                await importGames(text, {
                  source: 'file',
                  fileName,
                  filters: toFilters(settings),
                  username: settings.username.trim(),
                  // Hundreds of games: read them in a worker, so the screen stays responsive.
                  parse: parseInWorker,
                  onProgress: setProgress,
                }),
              );
            } finally {
              setProgress(null);
            }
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

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" className={styles.icon}>
      <rect
        x="3"
        y="5"
        width="18"
        height="16"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" className={styles.icon}>
      <path
        d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M14 2v5h5M8 13h8M8 17h5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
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
  const months = monthsBetween(settings.from, settings.to).reverse(); // newest first
  const [downloaded, setDownloaded] = useState<Month[]>([]);
  const [showTextHelp, setShowTextHelp] = useState(false);
  const allDownloaded = months.every((m) => downloaded.includes(m));

  // The page cannot see the download finish. It sees the user come back to the app after
  // starting it: once every month was started, move on to the upload step by itself.
  useEffect(() => {
    if (!allDownloaded) return;
    const onBack = () => {
      if (document.visibilityState === 'visible') onNext();
    };
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onBack);
    return () => {
      window.removeEventListener('focus', onBack);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [allDownloaded, onNext]);

  return (
    <div>
      <h2 className={styles.stepTitle}>
        {t('wizard.step', { n: 2 })} · {t('wizard.s2.title')}
      </h2>
      <ul className={styles.months}>
        {months.map((m) => (
          <li key={m} className={styles.monthCard}>
            <span className={styles.monthName}>
              <CalendarIcon />
              {monthLabel(m)}
            </span>
            <a
              className={controls.primary}
              href={monthArchiveUrl(settings.username, m)}
              target="_blank"
              rel="noreferrer"
              onClick={() => setDownloaded((d) => (d.includes(m) ? d : [...d, m]))}
            >
              {downloaded.includes(m) ? t('wizard.downloadAgain') : t('wizard.download')}
            </a>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={styles.linkButton}
        aria-expanded={showTextHelp}
        onClick={() => setShowTextHelp(!showTextHelp)}
      >
        {t('wizard.openedAsText')}
      </button>
      {showTextHelp && <p className={styles.note}>{t('wizard.openedAsTextHelp')}</p>}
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

interface Chosen {
  name: string;
  text: string;
  games: number;
}

/** Reading is the first half of the bar, checking and saving the second. */
const progressPct = (p: ImportProgress) =>
  Math.round(p.phase === 'read' ? p.fraction * 50 : 50 + p.fraction * 50);

function StepUpload({
  settings,
  onPrev,
  onImport,
  progress,
}: {
  settings: WizardSettings;
  onPrev: () => void;
  onImport: (text: string, fileName?: string) => Promise<void>;
  progress: ImportProgress | null;
}) {
  const [files, setFiles] = useState<Chosen[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = files.length > 0 || text.trim() !== '';
  const months = monthsBetween(settings.from, settings.to);
  const monthsText =
    months.length === 1
      ? monthLabel(months[0]!)
      : `${monthLabel(months[0]!)} – ${monthLabel(months[months.length - 1]!)}`;

  async function choose(list: FileList | null) {
    const chosen = await Promise.all(
      [...(list ?? [])].map(async (f) => {
        const content = await f.text();
        // A quick count for the card; the import itself checks every game.
        return { name: f.name, text: content, games: (content.match(/^\[Event /gm) ?? []).length };
      }),
    );
    setFiles(chosen);
  }

  async function run() {
    setBusy(true);
    try {
      const all = [...files.map((f) => f.text), text].filter((p) => p.trim()).join('\n\n');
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

      {files.length === 0 ? (
        <>
          <p className={styles.note}>{t('wizard.s3.hint')}</p>
          <div className={controls.group}>
            <label className={controls.primary}>
              {t('wizard.chooseFile')}
              <input
                type="file"
                // No `accept`: Android knows no type for .pgn and greys the file out.
                // Any file can be chosen; text that is not PGN is reported in the summary.
                multiple
                className={styles.fileInput}
                onChange={(e) => void choose(e.target.files)}
              />
            </label>
          </div>
        </>
      ) : (
        <ul className={styles.months}>
          {files.map((f) => (
            <li key={f.name} className={styles.fileCard}>
              <FileIcon />
              <span className={styles.fileInfo}>
                <span className={styles.fileMonths}>{monthsText}</span>
                <span className={styles.fileMeta}>
                  {t('summary.total', { count: f.games })} · <bdi>{f.name}</bdi>
                </span>
              </span>
              <button
                type="button"
                className={styles.remove}
                aria-label={t('wizard.removeFile')}
                onClick={() => setFiles((all) => all.filter((x) => x !== f))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      {files.length === 0 && (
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
      )}

      {busy && progress && (
        <div className={styles.progress}>
          <span>
            {t(progress.phase === 'read' ? 'import.reading' : 'import.saving', {
              pct: progressPct(progress),
            })}
          </span>
          <progress max={100} value={progressPct(progress)} />
        </div>
      )}
      <div className={controls.row}>
        <button type="button" className={controls.secondary} onClick={onPrev} disabled={busy}>
          {t('wizard.prev')}
        </button>
        <button type="button" className={controls.primary} disabled={!ready || busy} onClick={run}>
          {busy ? t('import.working') : t('wizard.import')}
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { db, getProfile, saveProfile } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import {
  ChesscomError,
  fetchLatestGames,
  IMPORT_COUNTS,
  RECOMMENDED_COUNT,
} from '../../services/import/chesscomApi';
import {
  fillUserColors,
  importGames,
  type ImportOptions,
  type ImportProgress,
  type ImportResult,
} from '../../services/import/importGames';
import { parseInWorker } from '../../services/pgn/parseInWorker';
import { isStorageFull } from '../../services/storage/errors';
import { t, type StringKey } from '../../i18n/t';
import type { AnalysisProfile, LocalProfile, Speed } from '../../model/types';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import { ImportSummary } from './ImportSummary';
import styles from './Import.module.css';

const SPEEDS: Exclude<Speed, 'unknown'>[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily'];

/** Minutes to analyse one game on a phone, as the settings page promises. */
const MINUTES_PER_GAME: Record<AnalysisProfile, number> = { fast: 1 / 3, balanced: 1, deep: 2 };

interface WizardSettings {
  username: string;
  count: number;
  speeds: Speed[]; // the chosen ones; all chosen = no time-control filter
  skipVariants: boolean;
}

function initialSettings(profile: LocalProfile): WizardSettings {
  const d = profile.settings.importDefaults;
  return {
    username: profile.chessUsername ?? '',
    count: RECOMMENDED_COUNT,
    speeds: d.speeds.length > 0 ? d.speeds : SPEEDS,
    skipVariants: d.skipVariants,
  };
}

/** An empty list means every time control. */
const chosenSpeeds = (s: WizardSettings) =>
  SPEEDS.every((sp) => s.speeds.includes(sp)) ? [] : s.speeds;

/** "About 50 minutes" / "about 3.5 hours" of analysis on a phone at the app's level. */
function analysisTime(count: number, level: AnalysisProfile): string {
  const minutes = count * MINUTES_PER_GAME[level];
  if (minutes < 60) return t('wizard.timeMinutes', { n: Math.max(1, Math.round(minutes)) });
  return t('wizard.timeHours', { n: Math.round((minutes / 60) * 2) / 2 });
}

/** Reading is the first half of the bar, checking and saving the second. */
const progressPct = (p: ImportProgress) =>
  Math.round(p.phase === 'read' ? p.fraction * 50 : 50 + p.fraction * 50);

/** Chess.com's answer has its own messages; anything else went wrong here, while saving. */
function errorKey(e: unknown): StringKey {
  if (e instanceof ChesscomError) return `wizard.error.${e.kind}`;
  return isStorageFull(e) ? 'import.error.storage-full' : 'import.error.failed';
}

type Stage =
  | { kind: 'fetch'; found: number; count: number }
  | { kind: 'import'; progress: ImportProgress | null };

/**
 * "Import many games": the user's latest N games straight from Chess.com (ADR-0008),
 * or a PGN file they already have. Then the summary.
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
  const [mode, setMode] = useState<'chesscom' | 'file'>('chesscom');
  const [settings, setSettings] = useState(() => initialSettings(profile));
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState<StringKey | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const abort = useRef<AbortController | null>(null);

  // Leaving the page stops a download that is still running.
  useEffect(() => () => abort.current?.abort(), []);

  if (result) {
    return (
      <ImportSummary
        result={result}
        onMore={() => {
          setResult(null);
          setMode('chesscom');
        }}
      />
    );
  }

  async function saveSettings() {
    const name = settings.username.trim();
    // Only the first name is saved here: looking up another player must not replace who the user
    // is. Changing it is in the settings.
    if (name && !profile.chessUsername) {
      await saveProfile({ chessUsername: name });
      await fillUserColors(name);
    }
    const current = await getProfile();
    await saveProfile({
      settings: {
        ...current.settings,
        importDefaults: {
          ...current.settings.importDefaults,
          speeds: chosenSpeeds(settings),
          skipVariants: settings.skipVariants,
        },
      },
    });
  }

  async function runImport(text: string, source: ImportOptions['source'], fileName?: string) {
    setStage({ kind: 'import', progress: null });
    setResult(
      await importGames(text, {
        source,
        fileName,
        filters: {
          // The time controls are chosen on the Chess.com form; a file does not show them, so
          // all its games come in.
          speeds: source === 'chesscom' ? chosenSpeeds(settings) : [],
          skipVariants: settings.skipVariants,
          importFilteredWithoutStats: profile.settings.importDefaults.importFilteredWithoutStats,
        },
        username: settings.username.trim() || null,
        // Many games: read them in a worker, so the screen stays responsive.
        parse: parseInWorker,
        onProgress: (progress) => setStage({ kind: 'import', progress }),
      }),
    );
  }

  async function fromChesscom() {
    setError(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      setStage({ kind: 'fetch', found: 0, count: settings.count });
      const text = await fetchLatestGames(settings.username, {
        count: settings.count,
        speeds: chosenSpeeds(settings),
        skipVariants: settings.skipVariants,
        known: await knownLinks(),
        signal: controller.signal,
        onProgress: (found, count) => setStage({ kind: 'fetch', found, count }),
      });
      await saveSettings(); // only now: a mistyped name is not saved
      await runImport(text, 'chesscom');
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(errorKey(e));
    } finally {
      setStage(null);
    }
  }

  async function fromFile(text: string, fileName?: string) {
    setError(null);
    try {
      await saveSettings();
      await runImport(text, 'file', fileName);
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setStage(null);
    }
  }

  return mode === 'chesscom' ? (
    <ChesscomForm
      settings={settings}
      onChange={setSettings}
      level={profile.settings.analysisProfile}
      stage={stage}
      error={error}
      onImport={fromChesscom}
      onFile={() => {
        setError(null);
        setMode('file');
      }}
    />
  ) : (
    <FileForm
      stage={stage}
      error={error}
      onError={(e) => setError(e === null ? null : errorKey(e))}
      onPrev={() => {
        setError(null);
        setMode('chesscom');
      }}
      onImport={fromFile}
    />
  );
}

function StageProgress({ stage }: { stage: Stage }) {
  const [text, pct] =
    stage.kind === 'fetch'
      ? [
          t('wizard.fetching', { found: stage.found, count: stage.count }),
          Math.round((stage.found / stage.count) * 100),
        ]
      : stage.progress
        ? [
            t(stage.progress.phase === 'read' ? 'import.reading' : 'import.saving', {
              pct: progressPct(stage.progress),
            }),
            progressPct(stage.progress),
          ]
        : [t('import.working'), 0];
  return (
    <div className={styles.progress} role="status">
      <span>{text}</span>
      <progress max={100} value={pct} />
    </div>
  );
}

function ChesscomForm({
  settings: s,
  onChange,
  level,
  stage,
  error,
  onImport,
  onFile,
}: {
  settings: WizardSettings;
  onChange: (s: WizardSettings) => void;
  level: AnalysisProfile;
  stage: Stage | null;
  error: StringKey | null;
  onImport: () => void;
  onFile: () => void;
}) {
  const set = (change: Partial<WizardSettings>) => onChange({ ...s, ...change });
  const toggleSpeed = (sp: Speed) =>
    set({ speeds: s.speeds.includes(sp) ? s.speeds.filter((x) => x !== sp) : [...s.speeds, sp] });
  const busy = stage !== null;
  const ready = s.username.trim() !== '' && s.speeds.length > 0 && !busy;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onImport();
      }}
    >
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
          disabled={busy}
        />
      </div>

      <fieldset className={controls.group} disabled={busy}>
        <legend className={controls.label}>{t('wizard.count')}</legend>
        <div className={styles.countChoice}>
          {IMPORT_COUNTS.map((n) => (
            <button
              key={n}
              type="button"
              className={`${controls.chip} ${styles.countChip}`}
              aria-pressed={s.count === n}
              onClick={() => set({ count: n })}
            >
              <span className={styles.countNumber}>{n}</span>
              {n === RECOMMENDED_COUNT && (
                <span className={styles.recommended}>{t('wizard.recommended')}</span>
              )}
            </button>
          ))}
        </div>
        <p className={styles.note}>
          {t('wizard.countWhy')}
          <br />
          <strong>{analysisTime(s.count, level)}</strong>
        </p>
      </fieldset>

      <fieldset className={controls.group} disabled={busy}>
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
        <label className={controls.check}>
          <input
            type="checkbox"
            checked={s.skipVariants}
            onChange={(e) => set({ skipVariants: e.target.checked })}
          />
          {t('wizard.skipVariants')}
        </label>
      </fieldset>

      {error && (
        <p className={controls.error} role="alert">
          {t(error)}
        </p>
      )}
      {stage && <StageProgress stage={stage} />}

      <div className={controls.row}>
        <button type="submit" className={controls.primary} disabled={!ready}>
          {busy ? t('import.working') : t('wizard.fetch')}
        </button>
      </div>
      <button type="button" className={styles.linkButton} onClick={onFile} disabled={busy}>
        {t('wizard.haveFile')}
      </button>
    </form>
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

interface Chosen {
  name: string;
  text: string;
  games: number;
}

function FileForm({
  stage,
  error,
  onError,
  onPrev,
  onImport,
}: {
  stage: Stage | null;
  error: StringKey | null;
  /** Reading a chosen file failed; null = trying again. */
  onError: (e: unknown) => void;
  onPrev: () => void;
  onImport: (text: string, fileName?: string) => Promise<void>;
}) {
  const [files, setFiles] = useState<Chosen[]>([]);
  const [text, setText] = useState('');
  const busy = stage !== null;
  const ready = (files.length > 0 || text.trim() !== '') && !busy;

  async function choose(list: FileList | null) {
    onError(null);
    try {
      const chosen = await Promise.all(
        [...(list ?? [])].map(async (f) => {
          const content = await f.text();
          // A quick count for the card; the import itself checks every game.
          const games = (content.match(/^\[Event /gm) ?? []).length;
          return { name: f.name, text: content, games };
        }),
      );
      setFiles(chosen);
    } catch (e) {
      onError(e);
    }
  }

  function run() {
    const all = [...files.map((f) => f.text), text].filter((p) => p.trim()).join('\n\n');
    void onImport(all, files.map((f) => f.name).join(', ') || undefined);
  }

  return (
    <div>
      <h2 className={styles.stepTitle}>{t('wizard.fileTitle')}</h2>

      {files.length === 0 ? (
        <>
          <p className={styles.note}>{t('wizard.fileHint')}</p>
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
        </>
      ) : (
        <ul className={styles.months}>
          {files.map((f) => (
            <li key={f.name} className={styles.fileCard}>
              <FileIcon />
              <span className={styles.fileInfo}>
                <span className={styles.fileMonths}>{t('summary.total', { count: f.games })}</span>
                <span className={styles.fileMeta}>
                  <bdi>{f.name}</bdi>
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

      {error && (
        <p className={controls.error} role="alert">
          {t(error)}
        </p>
      )}
      {stage && <StageProgress stage={stage} />}
      <div className={controls.row}>
        <button type="button" className={controls.secondary} onClick={onPrev} disabled={busy}>
          {t('wizard.prev')}
        </button>
        <button type="button" className={controls.primary} disabled={!ready} onClick={run}>
          {busy ? t('import.working') : t('wizard.import')}
        </button>
      </div>
    </div>
  );
}

/** Links of every game in the library, deleted ones too (4.10). */
async function knownLinks(): Promise<Set<string>> {
  const links = new Set<string>();
  await db.games.each((g) => {
    if (g.platformGameUrl) links.add(g.platformGameUrl);
  });
  return links;
}

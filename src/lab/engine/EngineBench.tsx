import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { t } from '../../i18n/t';
import page from '../../pages/Page.module.css';
import styles from './EngineBench.module.css';
import { BENCH_GAME_PGN, FAST_CANDIDATES } from './positions';
import { pgnToPositions, type GamePositions } from './pgn-positions';
import {
  BUILDS,
  ENGINE_DIR,
  describeDevice,
  measureMemoryMB,
  runDeterminism,
  runGameTiming,
  runNps,
  runQueue,
  type BuildInfo,
  type EngineSettings,
} from './bench';

const LABEL_KEY = 'lab.deviceLabel';

function readLabel(): string {
  try {
    return localStorage.getItem(LABEL_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * The engine measurement page for stage A0. Lab tool: text is Hebrew but not in he.json,
 * because this page is not part of the product.
 */
export default function EngineBench() {
  const location = useLocation();
  const isolated = globalThis.crossOriginIsolated === true;
  const [label, setLabel] = useState(readLabel);
  const [available, setAvailable] = useState<Record<string, boolean>>({});
  const [build, setBuild] = useState<BuildInfo>(BUILDS[0]!);
  const [threads, setThreads] = useState(1);
  const [hashMb, setHashMb] = useState(16);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [report, setReport] = useState<Record<string, unknown>>({});
  const [queueGames, setQueueGames] = useState<GamePositions[]>([]);
  const [queueCount, setQueueCount] = useState(10);
  const [queueNodes, setQueueNodes] = useState(100_000);
  const stopRef = useRef(false);

  useEffect(() => {
    // Which engine files were deployed? (The full build is ~94MB and is only available locally.)
    for (const b of BUILDS) {
      fetch(ENGINE_DIR + b.file, { method: 'HEAD' })
        // A missing file returns the SPA page (200, text/html), so check the content type too.
        .then((r) =>
          setAvailable((prev) => ({
            ...prev,
            [b.id]: r.ok && (r.headers.get('content-type') ?? '').includes('javascript'),
          })),
        )
        .catch(() => setAvailable((prev) => ({ ...prev, [b.id]: false })));
    }
  }, []);

  const settings: EngineSettings = { build, threads: build.multiThread ? threads : 1, hashMb };

  async function run(name: string, task: () => Promise<unknown>) {
    setBusy(true);
    stopRef.current = false;
    setProgress(name + '…');
    try {
      const result = await task();
      const key = `${build.id}${build.multiThread ? `-t${threads}` : ''}-h${hashMb}`;
      setReport((prev) => ({
        ...prev,
        device: describeDevice(label),
        [key]: { ...((prev[key] as object) ?? {}), [name]: result },
      }));
      setProgress(`${name}: הסתיים`);
    } catch (error) {
      setProgress(`${name}: שגיאה — ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }

  const json = JSON.stringify(report, null, 1);
  const benchGame = pgnToPositions(BENCH_GAME_PGN)[0]!;

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      const games = pgnToPositions(await file.text()).filter((g) => g.moves.length > 0);
      setQueueGames(games);
      setQueueCount(games.length);
      setProgress(`נטענו ${games.length} משחקים מהקובץ`);
    } catch (error) {
      setProgress(`שגיאה בקובץ: ${String(error)}`);
    }
  }

  return (
    <section className={styles.bench}>
      <h1 className={page.title}>{t('lab.engine')}</h1>

      <label className={styles.field}>
        שם המכשיר
        <input
          value={label}
          placeholder="pc / nord4 / iphone"
          dir="ltr"
          onChange={(e) => {
            setLabel(e.target.value);
            try {
              localStorage.setItem(LABEL_KEY, e.target.value);
            } catch {
              /* private mode: not saved */
            }
          }}
        />
      </label>

      <div className={styles.chips} role="radiogroup" aria-label="build">
        {BUILDS.map((b) => {
          const missing = available[b.id] === false;
          const needsIsolation = b.multiThread && !isolated;
          return (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={build.id === b.id}
              className={build.id === b.id ? styles.chipOn : styles.chip}
              disabled={busy || missing || needsIsolation}
              onClick={() => setBuild(b)}
            >
              {b.label}
              {missing && <small>לא פרוס</small>}
              {!missing && needsIsolation && <small>דורש מצב מבודד</small>}
            </button>
          );
        })}
      </div>

      <div className={styles.row}>
        {build.multiThread && (
          <label className={styles.field}>
            Threads
            <select value={threads} onChange={(e) => setThreads(Number(e.target.value))}>
              {[1, 2, 4, navigator.hardwareConcurrency].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={styles.field}>
          Hash MB
          <select value={hashMb} onChange={(e) => setHashMb(Number(e.target.value))}>
            {[16, 64].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p className={styles.note}>
        מצב מבודד (COOP/COEP): <b>{isolated ? 'כן' : 'לא'}</b>
        {!isolated && !location.pathname.startsWith('/lab/mt') && (
          <>
            {' · '}
            <a href="/lab/mt/engine">לפתוח במצב מבודד</a>
          </>
        )}
      </p>

      <div className={styles.buttons}>
        <button
          type="button"
          disabled={busy}
          onClick={() => run('nps', () => runNps(settings, 1_000_000, setProgress))}
        >
          מהירות
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            run('game', () => runGameTiming(settings, benchGame, FAST_CANDIDATES, setProgress))
          }
        >
          משחק שלם
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run('determinism', () => runDeterminism(settings, 200_000, setProgress))}
        >
          דטרמיניזם
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run('memory', async () => ({ mb: await measureMemoryMB() }))}
        >
          זיכרון
        </button>
      </div>

      <fieldset className={styles.queue}>
        <legend>תור משחקים (קובץ PGN)</legend>
        <input type="file" accept=".pgn,text/plain" onChange={(e) => onFile(e.target.files?.[0])} />
        <div className={styles.row}>
          <label className={styles.field}>
            כמה משחקים
            <input
              type="number"
              min={1}
              max={queueGames.length || 1}
              value={queueCount}
              onChange={(e) => setQueueCount(Number(e.target.value))}
            />
          </label>
          <label className={styles.field}>
            nodes
            <select value={queueNodes} onChange={(e) => setQueueNodes(Number(e.target.value))}>
              {FAST_CANDIDATES.map((n) => (
                <option key={n} value={n}>
                  {n / 1000}k
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={styles.buttons}>
          <button
            type="button"
            disabled={busy || queueGames.length === 0}
            onClick={() =>
              run('queue', () =>
                runQueue(
                  settings,
                  queueGames.slice(0, queueCount),
                  queueNodes,
                  setProgress,
                  () => stopRef.current,
                ),
              )
            }
          >
            התחל תור
          </button>
          <button type="button" disabled={!busy} onClick={() => (stopRef.current = true)}>
            עצור אחרי המשחק הנוכחי
          </button>
        </div>
      </fieldset>

      <p className={styles.progress} aria-live="polite">
        {progress}
      </p>

      <Summary report={report} />

      <div className={styles.buttons}>
        <button type="button" onClick={() => navigator.clipboard?.writeText(json)}>
          העתק JSON
        </button>
        <a
          className={styles.buttonLink}
          download={`${label || 'device'}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`}
          href={`data:application/json;charset=utf-8,${encodeURIComponent(json)}`}
        >
          הורד JSON
        </a>
      </div>

      <p>
        <Link to="/lab">{t('lab.back')}</Link>
      </p>
    </section>
  );
}

/** A short table of the headline numbers, so results can be read on the phone right away. */
function Summary({ report }: { report: Record<string, unknown> }) {
  const rows: [string, string][] = [];
  for (const [key, value] of Object.entries(report)) {
    if (key === 'device') continue;
    const tests = value as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    if (tests.nps) rows.push([`${key} · טעינה`, `${tests.nps.load.ms} ms`]);
    if (tests.nps) rows.push([`${key} · nps`, tests.nps.avgNps.toLocaleString('en')]);
    if (tests.game?.memoryMB) rows.push([`${key} · זיכרון במשחק`, `${tests.game.memoryMB} MB`]);
    for (const r of tests.game?.runs ?? []) {
      rows.push([`${key} · משחק ${r.nodes / 1000}k`, `${(r.totalMs / 1000).toFixed(1)} s`]);
    }
    if (tests.determinism) {
      rows.push([
        `${key} · דטרמיניזם`,
        `${tests.determinism.identical ? 'זהה' : 'שונה!'} · ${tests.determinism.fingerprint}`,
      ]);
    }
    if (tests.memory)
      rows.push([
        `${key} · זיכרון`,
        tests.memory.mb === null ? 'לא זמין' : `${tests.memory.mb} MB`,
      ]);
    if (tests.queue) {
      rows.push([
        `${key} · תור`,
        `${tests.queue.games.length} משחקים · ${(tests.queue.avgMsPerGame / 1000).toFixed(1)} s למשחק`,
      ]);
    }
  }
  if (rows.length === 0) return null;
  return (
    <table className={styles.table}>
      <tbody>
        {rows.map(([name, value]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td className="ltr">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

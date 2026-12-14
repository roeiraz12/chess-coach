/**
 * The engine measurements, separated from the page so they read top to bottom.
 * Each function starts a fresh engine, runs one test and stops the engine.
 */
import {
  UciClient,
  workerTransport,
  sideToMove,
  toWhitePov,
  type WhiteEval,
} from '../../services/engine/uci';
import { BENCH_POSITIONS, benchCriticalPlies } from './positions';
import type { GamePositions } from './pgn-positions';

export { ENGINE_DIR } from '../../services/engine/config';
import { ENGINE_DIR } from '../../services/engine/config';

export interface BuildInfo {
  id: 'lite-single' | 'single' | 'lite' | 'full';
  file: string;
  multiThread: boolean;
  label: string;
}

export const BUILDS: BuildInfo[] = [
  {
    id: 'lite-single',
    file: 'stockfish-19-lite-single.js',
    multiThread: false,
    label: 'קל · ליבה אחת',
  },
  { id: 'single', file: 'stockfish-19-single.js', multiThread: false, label: 'מלא · ליבה אחת' },
  { id: 'lite', file: 'stockfish-19-lite.js', multiThread: true, label: 'קל · כמה ליבות' },
  { id: 'full', file: 'stockfish-19.js', multiThread: true, label: 'מלא · כמה ליבות' },
];

export interface EngineSettings {
  build: BuildInfo;
  threads: number;
  hashMb: number;
}

export type Progress = (text: string) => void;

export interface LoadResult {
  ms: number;
  transferKB: number | null;
  idName: string;
  nnue: string | null;
}

/** Starts the engine and measures the time from creating the Worker until "readyok". */
export async function loadEngine(
  s: EngineSettings,
): Promise<{ client: UciClient; load: LoadResult }> {
  const url = ENGINE_DIR + s.build.file;
  const start = performance.now();
  const client = new UciClient(workerTransport(new Worker(url)));
  const idLine = new Promise<string>((resolve) => {
    const check = () => {
      const line = client.log.find((l) => l.startsWith('id name'));
      if (line) resolve(line.slice(8));
      else setTimeout(check, 5);
    };
    check();
  });
  const options: Record<string, number> = { Hash: s.hashMb };
  if (s.build.multiThread) options.Threads = s.threads;
  await client.init(options);
  const ms = performance.now() - start;
  const wasm = performance
    .getEntriesByType('resource')
    .filter((e): e is PerformanceResourceTiming => e.name.includes(s.build.file.replace('.js', '')))
    .at(-1);
  const nnue =
    client.log.find((l) => l.includes('.nnue'))?.match(/nn-[0-9a-f]+\.nnue/)?.[0] ?? null;
  return {
    client,
    load: {
      ms: Math.round(ms),
      transferKB: wasm ? Math.round(wasm.transferSize / 1024) : null,
      idName: await idLine,
      nnue,
    },
  };
}

// --- Test 1: nodes per second --------------------------------------------------------------

export interface NpsRow {
  name: string;
  nps: number;
  depth: number;
  ms: number;
}

export async function runNps(s: EngineSettings, nodes: number, progress: Progress) {
  const { client, load } = await loadEngine(s);
  const rows: NpsRow[] = [];
  try {
    for (const [i, pos] of BENCH_POSITIONS.entries()) {
      progress(`nps ${i + 1}/${BENCH_POSITIONS.length}`);
      await client.newGame();
      const r = await client.analyse(pos.fen, nodes);
      const last = r.lines[0];
      rows.push({
        name: pos.name,
        nps: last?.nps ?? 0,
        depth: last?.depth ?? 0,
        ms: Math.round(r.wallMs),
      });
    }
  } finally {
    client.terminate();
  }
  const avgNps = Math.round(rows.reduce((sum, r) => sum + r.nps, 0) / rows.length);
  return { load, nodes, avgNps, rows };
}

// --- Test 2: analyse a whole game ----------------------------------------------------------

export interface PositionResult {
  ply: number;
  best: string;
  eval: WhiteEval;
}

/** Pass 1 (MultiPV 1) on every position, then pass 2 (MultiPV 3) on the critical ones. */
export async function analyseGame(
  client: UciClient,
  game: GamePositions,
  nodes: number,
  onPosition?: (done: number, total: number) => void,
) {
  await client.newGame();
  const positions: PositionResult[] = [];
  const total = game.fens.length + benchCriticalPlies(game.fens.length).length;
  const t0 = performance.now();
  for (const [ply, fen] of game.fens.entries()) {
    const r = await client.analyse(fen, nodes, 1);
    const top = r.lines[0];
    positions.push({
      ply,
      best: r.bestmove,
      eval: top ? toWhitePov(top.score, sideToMove(fen)) : { kind: 'cp', value: 0 },
    });
    onPosition?.(ply + 1, total);
  }
  const pass1Ms = performance.now() - t0;
  const t1 = performance.now();
  const critical = benchCriticalPlies(game.fens.length);
  for (const [i, ply] of critical.entries()) {
    await client.analyse(game.fens[ply]!, nodes, 3);
    onPosition?.(game.fens.length + i + 1, total);
  }
  await client.setOption('MultiPV', 1);
  const pass2Ms = performance.now() - t1;
  return {
    nodes,
    positions: game.fens.length,
    criticalPositions: critical.length,
    pass1Ms: Math.round(pass1Ms),
    pass2Ms: Math.round(pass2Ms),
    totalMs: Math.round(pass1Ms + pass2Ms),
    results: positions,
  };
}

export async function runGameTiming(
  s: EngineSettings,
  game: GamePositions,
  candidates: number[],
  progress: Progress,
) {
  const { client, load } = await loadEngine(s);
  const runs = [];
  let memoryMB: number | null;
  try {
    for (const nodes of candidates) {
      runs.push(
        await analyseGame(client, game, nodes, (done, total) =>
          progress(`${nodes / 1000}k · ${done}/${total}`),
        ),
      );
    }
    // Measured while the engine is still loaded (only works in an isolated page on Chrome).
    progress('זיכרון…');
    memoryMB = await measureMemoryMB();
  } finally {
    client.terminate();
  }
  return { load, runs, memoryMB };
}

// --- Test 3: determinism -------------------------------------------------------------------

/** Same positions, same nodes, fresh hash each time → the results must be identical. */
export async function runDeterminism(s: EngineSettings, nodes: number, progress: Progress) {
  const once = async (round: number) => {
    const { client } = await loadEngine(s);
    const out: string[] = [];
    try {
      for (const [i, pos] of BENCH_POSITIONS.entries()) {
        progress(`סבב ${round} · ${i + 1}/${BENCH_POSITIONS.length}`);
        await client.newGame();
        const r = await client.analyse(pos.fen, nodes);
        const top = r.lines[0];
        out.push(`${pos.name}:${r.bestmove}:${top?.score.kind}${top?.score.value}`);
      }
    } finally {
      client.terminate();
    }
    return out;
  };
  const a = await once(1);
  const b = await once(2);
  return {
    nodes,
    identical: a.join('|') === b.join('|'),
    fingerprint: await sha1(a.join('|')),
    results: a,
  };
}

async function sha1(text: string): Promise<string> {
  if (!crypto.subtle) return 'n/a';
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 12);
}

// --- Test 4: a queue of games (e.g. a month), with tab visibility -------------------------

export interface QueueGame {
  index: number;
  plies: number;
  ms: number;
  hiddenMs: number;
}

export async function runQueue(
  s: EngineSettings,
  games: GamePositions[],
  nodes: number,
  progress: Progress,
  shouldStop: () => boolean,
) {
  const { client, load } = await loadEngine(s);
  const visibility: { atMs: number; state: DocumentVisibilityState }[] = [];
  const t0 = performance.now();
  const onVis = () =>
    visibility.push({ atMs: Math.round(performance.now() - t0), state: document.visibilityState });
  document.addEventListener('visibilitychange', onVis);
  const rows: QueueGame[] = [];
  try {
    for (const [index, game] of games.entries()) {
      if (shouldStop()) break;
      progress(`משחק ${index + 1} מתוך ${games.length}`);
      const start = performance.now() - t0;
      await analyseGame(client, game, nodes);
      const end = performance.now() - t0;
      rows.push({
        index,
        plies: game.moves.length,
        ms: Math.round(end - start),
        hiddenMs: hiddenBetween(visibility, start, end),
      });
    }
  } finally {
    document.removeEventListener('visibilitychange', onVis);
    client.terminate();
  }
  const totalMs = rows.reduce((sum, r) => sum + r.ms, 0);
  return {
    load,
    nodes,
    games: rows,
    totalMs,
    avgMsPerGame: rows.length ? Math.round(totalMs / rows.length) : 0,
    visibility,
  };
}

/**
 * How long the page was hidden between `from` and `to` (ms since the queue started).
 * The queue starts from a button press, so the page is visible at time 0.
 */
export function hiddenBetween(
  changes: { atMs: number; state: DocumentVisibilityState }[],
  from: number,
  to: number,
): number {
  let hidden = 0;
  let state: DocumentVisibilityState = 'visible';
  let since = 0;
  for (const change of [...changes, { atMs: to, state: 'visible' as const }]) {
    if (state === 'hidden') {
      hidden += Math.max(0, Math.min(change.atMs, to) - Math.max(since, from));
    }
    state = change.state;
    since = change.atMs;
  }
  return Math.round(hidden);
}

// --- Device description --------------------------------------------------------------------

export function describeDevice(label: string) {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    label,
    userAgent: navigator.userAgent,
    cores: navigator.hardwareConcurrency,
    deviceMemoryGB: nav.deviceMemory ?? null,
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    standalone: matchMedia('(display-mode: standalone)').matches,
    at: new Date().toISOString(),
  };
}

/** Memory of this page including workers. Only works when the page is cross-origin isolated (Chrome). */
export async function measureMemoryMB(): Promise<number | null> {
  const perf = performance as Performance & {
    measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
  };
  if (!globalThis.crossOriginIsolated || !perf.measureUserAgentSpecificMemory) return null;
  const result = await perf.measureUserAgentSpecificMemory();
  return Math.round(result.bytes / 1024 / 1024);
}

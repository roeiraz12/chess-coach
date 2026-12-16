// Quality vs. nodes: how close is the lite engine at N nodes to a strong reference?
//
//   node scripts/engine-quality.ts [--ref-nodes 2000000] [--max-games 5] [--builds lite-single,single] [file.pgn ...]
//
// With no PGN files it uses the bench game. The reference is the full single-thread build.
// For every position we compare the best move and the evaluation (as Win%), and for every move
// the provisional classification (Win% drop ≥5 inaccuracy, ≥10 mistake, ≥15 blunder — the
// Lichess thresholds, to be verified in A3).
//
// Runs in Node 22+ (TypeScript type stripping). Results go to docs/experiments/engine-results/.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  UciClient,
  sideToMove,
  toWhitePov,
  winPct,
  type WhiteEval,
} from '../src/services/engine/uci.ts';
import { BENCH_GAME_PGN, FAST_CANDIDATES } from '../src/lab/engine/positions.ts';
import { pgnToPositions, type GamePositions } from '../src/lab/engine/pgn-positions.ts';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const flag = (name: string, fallback: number) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const refNodes = flag('--ref-nodes', 2_000_000);
const maxGames = flag('--max-games', 5);
const buildsArg = args.indexOf('--builds');
const builds = buildsArg >= 0 ? args[buildsArg + 1]!.split(',') : ['lite-single', 'single'];
const files = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));

const games: GamePositions[] = (
  files.length
    ? files.flatMap((f) => pgnToPositions(readFileSync(f, 'utf8')))
    : pgnToPositions(BENCH_GAME_PGN)
)
  .filter((g) => g.moves.length >= 10)
  .slice(0, maxGames);

function startEngine(kind: string): UciClient {
  const initEngine = require('stockfish') as (
    kind: string,
    onLine: (line: string) => void,
  ) => { processCommand(cmd: string): void; terminate?: () => void };
  let listener: (line: string) => void = () => {};
  const engine = initEngine(kind, (line) => listener(line));
  return new UciClient({
    // Commands are queued to the next tick: calling the engine from inside its own callback crashes it.
    send: (cmd) => setTimeout(() => engine.processCommand(cmd), 0),
    onLine: (l) => (listener = l),
    terminate: () => engine.terminate?.(),
  });
}

interface PositionEval {
  best: string;
  eval: WhiteEval;
}

// One engine per build for the whole run: the npm module cannot start a second instance of the
// same build in one Node process.
const engines = new Map<string, UciClient>();
async function engineFor(kind: string): Promise<UciClient> {
  let client = engines.get(kind);
  if (!client) {
    client = startEngine(kind);
    await client.init({ Hash: 16 });
    engines.set(kind, client);
  }
  return client;
}

async function evaluateAll(
  kind: string,
  nodes: number,
  label: string,
): Promise<{ evals: PositionEval[][]; seconds: number }> {
  const client = await engineFor(kind);
  const out: PositionEval[][] = [];
  const t0 = performance.now();
  for (const [g, game] of games.entries()) {
    await client.newGame();
    const evals: PositionEval[] = [];
    for (const fen of game.fens) {
      const r = await client.analyse(fen, nodes);
      const top = r.lines[0];
      evals.push({
        best: r.bestmove,
        eval: top ? toWhitePov(top.score, sideToMove(fen)) : { kind: 'cp', value: 0 },
      });
    }
    out.push(evals);
    process.stdout.write(`  ${label}: game ${g + 1}/${games.length}\r`);
  }
  const seconds = (performance.now() - t0) / 1000;
  console.log(`  ${label}: ${seconds.toFixed(0)} s            `);
  return { evals: out, seconds };
}

type Judgment = 'ok' | 'inaccuracy' | 'mistake' | 'blunder';
function judge(before: WhiteEval, after: WhiteEval, mover: 'w' | 'b'): Judgment {
  const pov = (e: WhiteEval) => (mover === 'w' ? winPct(e) : 100 - winPct(e));
  const drop = pov(before) - pov(after);
  if (drop >= 15) return 'blunder';
  if (drop >= 10) return 'mistake';
  if (drop >= 5) return 'inaccuracy';
  return 'ok';
}

function compare(ref: PositionEval[][], test: PositionEval[][]) {
  let positions = 0;
  let sameBest = 0;
  let sumDelta = 0;
  let moves = 0;
  let sameJudgment = 0;
  let refErrors = 0;
  let caughtErrors = 0;
  let falseErrors = 0;
  for (const [g, game] of games.entries()) {
    const r = ref[g]!;
    const t = test[g]!;
    for (let i = 0; i < game.fens.length; i++) {
      positions++;
      if (r[i]!.best === t[i]!.best) sameBest++;
      sumDelta += Math.abs(winPct(r[i]!.eval) - winPct(t[i]!.eval));
      if (i < game.moves.length) {
        const mover = sideToMove(game.fens[i]!);
        const jr = judge(r[i]!.eval, r[i + 1]!.eval, mover);
        const jt = judge(t[i]!.eval, t[i + 1]!.eval, mover);
        moves++;
        if (jr === jt) sameJudgment++;
        if (jr !== 'ok') {
          refErrors++;
          if (jt !== 'ok') caughtErrors++;
        } else if (jt !== 'ok') falseErrors++;
      }
    }
  }
  const pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null);
  return {
    sameBestPct: pct(sameBest, positions),
    meanAbsDeltaWinPct: Math.round((10 * sumDelta) / positions) / 10,
    sameJudgmentPct: pct(sameJudgment, moves),
    errorsFoundPct: pct(caughtErrors, refErrors),
    falseErrors,
    refErrors,
    moves,
  };
}

console.log(`Games: ${games.length}, positions: ${games.reduce((s, g) => s + g.fens.length, 0)}`);
const { evals: reference } = await evaluateAll(
  'single',
  refNodes,
  `reference full ${refNodes / 1e6}M`,
);
const rows: Record<string, unknown>[] = [];
for (const kind of builds) {
  for (const nodes of FAST_CANDIDATES) {
    const { evals, seconds } = await evaluateAll(kind, nodes, `${kind} ${nodes / 1000}k`);
    const secondsPerGame = Math.round((10 * seconds) / games.length) / 10;
    rows.push({ build: kind, nodes, secondsPerGame, ...compare(reference, evals) });
  }
}

console.table(rows);
const outDir = join(root, 'docs', 'experiments', 'engine-results');
mkdirSync(outDir, { recursive: true });
const outFile = join(
  outDir,
  `quality-${files.length ? 'private' : 'bench'}-${new Date().toISOString().slice(0, 10)}.json`,
);
writeFileSync(
  outFile,
  JSON.stringify(
    {
      engine: 'stockfish 19.0.1 (npm), Node ' + process.version,
      reference: { build: 'single', nodes: refNodes },
      thresholds: 'Win% drop: 5 inaccuracy, 10 mistake, 15 blunder (provisional)',
      // No player names: the games may come from fixtures/private (spec 12.5).
      source: files.length ? 'private PGN files' : 'bench game (Kasparov–Topalov 1999)',
      games: games.map((g) => ({ plies: g.moves.length })),
      rows,
    },
    null,
    1,
  ),
);
console.log('saved', outFile);
process.exit(0);

// Our engine against Lichess's, on public Lichess games that Lichess has analysed (A3.1).
//
//   npm run compare:lichess -- [--levels fast,balanced,deep,1000000] [--build single] [--append]
//
// With two or more levels, a last section compares the levels with each other, the same way:
// how far one engine agrees with itself at two depths (the floor for any comparison).
// --build: the Stockfish build (default lite-single, the app's; "single" has the full NNUE net,
// about 94 MB, local only). --append adds the sections to the results file instead of rewriting.
// A number in --levels is a node count of its own (deeper than the app goes, to see whether
// depth closes the gap).
//
// The games are fixtures/lichess-golden.json: moves, Lichess's eval after every move, and the
// accuracy and inaccuracy / mistake / blunder counts Lichess shows. For every level we analyse
// the same positions with our engine (the lite-single build the app uses, at the level's nodes),
// grade with the app's own code (grade.ts), and compare with Lichess:
//   - accuracy per side,
//   - counts per side,
//   - move by move: where the grades differ, and why (how far apart the two evals are).
// The rules themselves are checked in grade.test.ts: on Lichess's own evals they give Lichess's
// accuracy within 1 point and 58 of its 60 counts. So what differs here comes from the engine:
// another build, net and depth.
//
// Results go to docs/experiments/engine-results/lichess-compare.md; conclusions in
// docs/experiments/lichess-compare.md.
import { createRequire } from 'node:module';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseFen } from 'chessops/fen';
import { Chess } from 'chessops/chess';
import { pgnToPositions } from '../src/lab/engine/pgn-positions.ts';
import { UciClient, sideToMove, toWhitePov, winPct } from '../src/services/engine/uci.ts';
import { ENGINE_HASH_MB, LEVEL_NODES } from '../src/services/engine/config.ts';
import { gameAccuracy, gradeMove } from '../src/services/analysis/grade.ts';
import type { AnalysisProfile, Eval, PositionEval } from '../src/model/types.ts';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const build = option('--build') ?? 'lite-single';
const append = args.includes('--append');
const levelsArg = args.indexOf('--levels');
const levels = (
  levelsArg >= 0 ? args[levelsArg + 1]!.split(',') : ['fast', 'balanced', 'deep']
) as (AnalysisProfile | `${number}`)[];

interface Golden {
  id: string;
  moves: string;
  evals: Eval[];
  accuracy: { white: number; black: number };
  counts: Record<'white' | 'black', Record<'inaccuracy' | 'mistake' | 'blunder', number>>;
}
const golden = JSON.parse(readFileSync(join(root, 'fixtures/lichess-golden.json'), 'utf8')) as {
  games: Golden[];
};

type Side = 'white' | 'black';
type Judgment = 'ok' | 'inaccuracy' | 'mistake' | 'blunder';

const at = (ev: Eval, whiteWinPct: number, bestUci: string | null = null): PositionEval => ({
  ply: 0,
  bestUci,
  lineUci: [],
  eval: ev,
  winPct: whiteWinPct,
  depth: 0,
});

/** As in grade.test.ts: Lichess's "mate 0" is the mated position, the side to move lost. */
function lichessPositions(evals: Eval[]): PositionEval[] {
  const start = { kind: 'cp', value: 15 } as const;
  const after = evals.map((ev, i) =>
    at(ev, ev.kind === 'mate' && ev.value === 0 ? (i % 2 === 0 ? 100 : 0) : winPct(ev)),
  );
  return [at(start, winPct(start)), ...after];
}

/** A finished game's last position: mate or stalemate, without the engine. */
function terminal(fen: string): PositionEval | null {
  const pos = Chess.fromSetup(parseFen(fen).unwrap()).unwrap();
  if (pos.isCheckmate()) return at({ kind: 'mate', value: 0 }, pos.turn === 'white' ? 0 : 100);
  if (pos.isStalemate() || pos.isInsufficientMaterial()) return at({ kind: 'cp', value: 0 }, 50);
  return null;
}

function startEngine(): UciClient {
  const initEngine = require('stockfish') as (
    kind: string,
    onLine: (line: string) => void,
  ) => { processCommand(cmd: string): void; terminate?: () => void };
  let listener: (line: string) => void = () => {};
  const engine = initEngine(build, (line) => listener(line));
  return new UciClient({
    // Queued to the next tick: calling the engine from inside its own callback crashes it.
    send: (cmd) => setTimeout(() => engine.processCommand(cmd), 0),
    onLine: (l) => (listener = l),
    terminate: () => engine.terminate?.(),
  });
}

async function analyse(client: UciClient, fens: string[], nodes: number) {
  await client.newGame();
  const out: PositionEval[] = [];
  for (const fen of fens) {
    const end = terminal(fen);
    if (end) {
      out.push(end);
      continue;
    }
    const r = await client.analyse(fen, nodes);
    const top = r.lines[0];
    const ev = top ? toWhitePov(top.score, sideToMove(fen)) : ({ kind: 'cp', value: 0 } as Eval);
    out.push(at(ev, winPct(ev), r.bestmove));
  }
  return out;
}

/** Each move's grade as Lichess counts it: the three error levels, everything else fine. */
const grades = (positions: PositionEval[], ucis: string[]) =>
  ucis.map((uci, i) => {
    const mover: Side = i % 2 === 0 ? 'white' : 'black';
    const c = gradeMove({
      mover,
      before: positions[i]!,
      after: positions[i + 1]!,
      playedUci: uci,
      isBook: false,
    }).classification;
    const judgment: Judgment = c === 'inaccuracy' || c === 'mistake' || c === 'blunder' ? c : 'ok';
    return { mover, judgment };
  });

const count = (gs: { mover: Side; judgment: Judgment }[], side: Side, j: Judgment) =>
  gs.filter((g) => g.mover === side && g.judgment === j).length;

const fmt = (n: number, d = 1) => n.toFixed(d);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const out: string[] = [];
const log = (s = '') => {
  out.push(s);
  console.log(s);
};

const client = startEngine();
await client.init({ Hash: ENGINE_HASH_MB });

const games = golden.games.map((g) => {
  const [p] = pgnToPositions(g.moves);
  return { ...g, fens: p!.fens, ucis: p!.moves, lichess: lichessPositions(g.evals) };
});
const moveCount = games.reduce((n, g) => n + g.ucis.length, 0);

if (!append) {
  log('# Our engine against Lichess on the same games');
  log();
  log(
    `${games.length} public Lichess games (${moveCount} moves) that Lichess analysed, from ` +
      "`fixtures/lichess-golden.json`. Ours: Stockfish 19 lite-single (the app's build), the " +
      "level's nodes per position, graded by `grade.ts`. Lichess: its own evals and counts. " +
      `Generated by \`npm run compare:lichess\` on ${new Date().toISOString().slice(0, 10)}.`,
  );
}

// Every level's evals, kept for the comparison of the levels with each other at the end.
const byLevel: PositionEval[][][] = [];

for (const level of levels) {
  const levelEvals: PositionEval[][] = [];
  byLevel.push(levelEvals);
  const nodes = level in LEVEL_NODES ? LEVEL_NODES[level as AnalysisProfile] : Number(level);
  const t0 = performance.now();
  const accDiffs: number[] = [];
  let winDiff = 0;
  let positions = 0;
  const totals = { ours: [0, 0, 0], lichess: [0, 0, 0] };
  let agree = 0;
  let flagged = 0; // moves either side flagged
  let missed = 0; // Lichess flagged, we did not
  let extra = 0; // we flagged, Lichess did not
  let severity = 0; // both flagged, at a different level
  const gapsWhenDiffer: number[] = [];
  const gapsWhenAgree: number[] = [];
  const rows: string[] = [];

  for (const [gi, game] of games.entries()) {
    process.stdout.write(`  ${level}: game ${gi + 1}/${games.length}\r`);
    const ours = await analyse(client, game.fens, nodes);
    levelEvals.push(ours);
    const acc = gameAccuracy(ours.map((p) => p.winPct));
    for (const side of ['white', 'black'] as const) {
      accDiffs.push(Math.abs(acc[side]! - game.accuracy[side]));
    }
    for (let i = 0; i < game.fens.length; i++) {
      winDiff += Math.abs(ours[i]!.winPct - game.lichess[i]!.winPct);
      positions++;
    }
    const og = grades(ours, game.ucis);
    const lg = grades(game.lichess, game.ucis);
    for (const [i, o] of og.entries()) {
      const l = lg[i]!;
      if (o.judgment === 'ok' && l.judgment === 'ok') continue;
      flagged++;
      // How far apart the two engines are on this move: before or after, in Win% points.
      const gap = Math.max(
        Math.abs(ours[i]!.winPct - game.lichess[i]!.winPct),
        Math.abs(ours[i + 1]!.winPct - game.lichess[i + 1]!.winPct),
      );
      if (o.judgment === l.judgment) {
        agree++;
        gapsWhenAgree.push(gap);
      } else {
        gapsWhenDiffer.push(gap);
        if (o.judgment === 'ok') missed++;
        else if (l.judgment === 'ok') extra++;
        else severity++;
      }
    }
    const c = (side: Side) =>
      `${count(og, side, 'inaccuracy')}/${count(og, side, 'mistake')}/${count(og, side, 'blunder')}`;
    const lc = (side: Side) =>
      `${game.counts[side].inaccuracy}/${game.counts[side].mistake}/${game.counts[side].blunder}`;
    rows.push(
      `| ${game.id} | ${game.ucis.length} | ${fmt(acc.white!)} / ${game.accuracy.white} | ` +
        `${fmt(acc.black!)} / ${game.accuracy.black} | ${c('white')} / ${lc('white')} | ` +
        `${c('black')} / ${lc('black')} |`,
    );
    for (const side of ['white', 'black'] as const) {
      (['inaccuracy', 'mistake', 'blunder'] as const).forEach((j, k) => {
        totals.ours[k]! += count(og, side, j);
        totals.lichess[k]! += game.counts[side][j];
      });
    }
  }
  const seconds = (performance.now() - t0) / 1000;
  const name =
    (level in LEVEL_NODES ? level : 'not in the app') +
    (build === 'lite-single' ? '' : `, ${build} build (full net)`);

  log();
  log(`## ${name} (${nodes / 1000}k nodes per position, ${fmt(seconds, 0)} s on this PC)`);
  log();
  log(
    `- **Accuracy:** off by ${fmt(mean(accDiffs))} points on average, ` +
      `${fmt(Math.max(...accDiffs))} at most; within 2 points in ` +
      `${accDiffs.filter((d) => d <= 2).length} of ${accDiffs.length}.`,
  );
  log(`- **Evals:** ${fmt(winDiff / positions)} Win% points apart per position on average.`);
  log(
    `- **Counts** (inaccuracies / mistakes / blunders, both sides): ours ${totals.ours.join(' / ')}, ` +
      `Lichess ${totals.lichess.join(' / ')}.`,
  );
  log(
    `- **Move by move:** of ${flagged} moves that either engine flagged, ${agree} got the same ` +
      `grade. Differ: ${missed} only Lichess flagged, ${extra} only we flagged, ${severity} ` +
      'flagged by both at a different level.',
  );
  log(
    `- **Why they differ:** where the grades differ, the two evals are ` +
      `${fmt(mean(gapsWhenDiffer))} Win% points apart (the larger of before and after); where ` +
      `they agree, ${fmt(mean(gapsWhenAgree))}.`,
  );
  log();
  log(
    '| game | moves | accuracy White (ours / Lichess) | Black | counts White ?!/?/?? (ours / Lichess) | Black |',
  );
  log('| --- | --- | --- | --- | --- | --- |');
  for (const r of rows) log(r);
}

if (byLevel.length >= 2) {
  log();
  log('## Our engine against itself');
  log();
  log('The same comparison between two of our own runs: what agreement to expect at best.');
  log();
  for (let a = 0; a < byLevel.length; a++) {
    for (let b = a + 1; b < byLevel.length; b++) {
      let flagged = 0;
      let agree = 0;
      let winDiff = 0;
      let positions = 0;
      for (const [gi, game] of games.entries()) {
        const x = byLevel[a]![gi]!;
        const y = byLevel[b]![gi]!;
        x.forEach((p, i) => {
          winDiff += Math.abs(p.winPct - y[i]!.winPct);
          positions++;
        });
        const gx = grades(x, game.ucis);
        const gy = grades(y, game.ucis);
        gx.forEach((g, i) => {
          if (g.judgment === 'ok' && gy[i]!.judgment === 'ok') return;
          flagged++;
          if (g.judgment === gy[i]!.judgment) agree++;
        });
      }
      log(
        `- **${levels[a]} against ${levels[b]}:** evals ${fmt(winDiff / positions)} Win% points ` +
          `apart; of ${flagged} moves either run flagged, ${agree} got the same grade.`,
      );
    }
  }
}

client.terminate();
const file = join(root, 'docs/experiments/engine-results/lichess-compare.md');
if (append) appendFileSync(file, out.join('\n') + '\n');
else writeFileSync(file, out.join('\n') + '\n');
console.log('\nWritten: docs/experiments/lichess-compare.md');
process.exit(0);

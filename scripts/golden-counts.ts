// How many of Lichess's inaccuracy / mistake / blunder counts our grading gives back on
// Lichess's own evals (fixtures/lichess-golden.json). Grading only, no engine: what is left
// over is a difference in the rules.
//
//   node --import ./scripts/ts-resolve.mjs scripts/golden-counts.ts
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pgnToPositions } from '../src/lab/engine/pgn-positions.ts';
import { winPct } from '../src/services/engine/uci.ts';
import { gradeMove } from '../src/services/analysis/grade.ts';
import type { Eval } from '../src/model/types.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const golden = JSON.parse(readFileSync(join(root, 'fixtures/lichess-golden.json'), 'utf8'));
const KINDS = ['inaccuracy', 'mistake', 'blunder'] as const;

let match = 0;
let total = 0;
for (const game of golden.games) {
  const [p] = pgnToPositions(game.moves);
  const evals: Eval[] = [{ kind: 'cp', value: 15 }, ...game.evals];
  const pos = (i: number) => {
    const ev = evals[i]!;
    // Lichess's "mate 0" is the mated position: the side to move (after move i) lost.
    const w = ev.kind === 'mate' && ev.value === 0 ? (i % 2 === 1 ? 100 : 0) : winPct(ev);
    return { ply: i, bestUci: null, lineUci: [], eval: ev, winPct: w, depth: 0 };
  };
  const counts = {
    white: { inaccuracy: 0, mistake: 0, blunder: 0 },
    black: { inaccuracy: 0, mistake: 0, blunder: 0 },
  };
  p!.moves.forEach((uci, i) => {
    const mover = i % 2 === 0 ? 'white' : 'black';
    const c = gradeMove({
      mover,
      before: pos(i),
      after: pos(i + 1),
      playedUci: uci,
      isBook: false,
    }).classification;
    if (c === 'inaccuracy' || c === 'mistake' || c === 'blunder') counts[mover][c]++;
  });
  for (const side of ['white', 'black'] as const) {
    for (const k of KINDS) {
      total++;
      const ok = counts[side][k] === game.counts[side][k];
      if (ok) match++;
      else
        console.log(
          `${game.id} ${side} ${k}: ours ${counts[side][k]}, Lichess ${game.counts[side][k]}`,
        );
    }
  }
}
console.log(`${match} of ${total} counts match`);

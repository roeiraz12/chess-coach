/**
 * Judging a try in "find a better move" (spec 4.3, A4.2): the move the user played in the game
 * is refused with a word of its own; a move close enough to the best one is accepted (owner's
 * choice: less than TRAINING.acceptDrop win% points lost). The saved pass-2 lines answer at
 * once; a try that ends the game is judged by the board; any other move needs the engine on the
 * position after it.
 */
import type { Color, Eval, PositionEval } from '../../model/types';
import { terminalEval } from '../analysis/analyseGame';
import { forMover } from '../analysis/grade';
import { winPct } from '../engine/uci';
import { TRAINING } from '../engine/config';

export type Verdict = 'played' | 'correct' | 'wrong';

/** The verdict from what is already known, or undefined when the engine must say. */
export function judgeKnown(
  before: PositionEval,
  tryUci: string,
  playedUci: string,
  mover: Color,
): Verdict | undefined {
  if (tryUci === playedUci) return 'played';
  if (tryUci === before.bestUci) return 'correct';
  const line = before.lines?.find((l) => l.uciMoves[0] === tryUci);
  return line ? judgeByEval(before, line.eval, mover) : undefined;
}

/**
 * The verdict when the try ends the game: a mate is always correct, a stalemate is worth a draw.
 * Not from an eval: on a mated board the engine says "mate 0", which does not say who won.
 */
export function judgeEnd(
  before: PositionEval,
  fenAfter: string,
  mover: Color,
): Verdict | undefined {
  const end = terminalEval(fenAfter);
  return end ? judgeWinPct(before, end.winPct, mover) : undefined;
}

/** The verdict from the eval after the try (White's view): close enough to the best? */
export function judgeByEval(before: PositionEval, after: Eval, mover: Color): Verdict {
  return judgeWinPct(before, winPct(after), mover);
}

function judgeWinPct(before: PositionEval, whiteWinPct: number, mover: Color): Verdict {
  const best = forMover(before.winPct, mover);
  return best - forMover(whiteWinPct, mover) < TRAINING.acceptDrop ? 'correct' : 'wrong';
}

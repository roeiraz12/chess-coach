/**
 * The engine's threat (A4.1), when it is one. Pass 3 saves the opponent's best move on a passed
 * turn before every mistake that has no threat found in code, and there always is a best move:
 * most of the time it only improves their position. Filtered here, when read, so analyses saved
 * before this rule are right too.
 */
import type { Color, PositionEval } from '../../model/types';
import { forMover, GRADE } from '../analysis/grade';
import { winPct } from '../engine/uci';

/**
 * How much win% the user must lose by passing for it to be a threat: a blunder's worth. Just
 * giving a move away costs up to about 14 points in a quiet position (measured with the engine
 * on the golden games, most of all in the opening), so a lower bar would call that a threat.
 */
const MIN_SWING = GRADE.blunder;

/** The saved threat before `user`'s move, if it really hurts: a mate, or a big swing. */
export function engineThreat(position: PositionEval, user: Color): PositionEval['threat'] {
  const { threat } = position;
  if (!threat) return undefined;
  const { eval: ev } = threat;
  if (ev.kind === 'mate' && ev.value !== 0 && ev.value > 0 !== (user === 'white')) return threat;
  const swing = forMover(position.winPct, user) - forMover(winPct(ev), user);
  return swing >= MIN_SWING ? threat : undefined;
}

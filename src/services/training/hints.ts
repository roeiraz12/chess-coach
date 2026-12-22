/**
 * Graded hints for "find a better move" (spec 4.3, A4.2): (1) the kind of idea, (2) which piece,
 * (3) where to. The fourth step, the solution, is the move itself. Built from the facts layer
 * (A4.1): the tactic of the best move, a mate, or the opponent's threat to stop.
 */
import type { NormalMove, Square } from 'chessops/types';
import { makeSquare, parseUci } from 'chessops/util';
import type { PositionEval } from '../../model/types';
import { t } from '../../i18n/t';
import { term } from '../../i18n/glossary';
import { positionOf } from '../game/position';
import { codeThreat, isHanging } from '../facts/board';
import { tagsOfMove } from '../facts/tactics';
import { fill, token, type Line } from '../explain/explain';

export interface Hints {
  /** Hint 1: the idea, in a sentence. */
  idea: Line;
  /** Hint 2: the piece to move, and where it stands. */
  piece: { square: Square; line: Line };
  /** Hint 3: the square it goes to. */
  target: { square: Square; line: Line };
}

const TACTICS = [
  'back-rank-mate',
  'fork',
  'pin',
  'skewer',
  'discovered-attack',
  'mate-threat',
] as const;

/** The three hints for the position before the user's mistake; none without a best move. */
export function hintsFor(fen: string, before: PositionEval): Hints | undefined {
  const pos = positionOf(fen);
  const best = before.bestUci ? (parseUci(before.bestUci) as NormalMove | undefined) : undefined;
  if (!pos || !best || !pos.isLegal(best)) return undefined;
  const mover = pos.turn;
  const role = pos.board.getRole(best.from)!;

  let idea: Line;
  const ev = before.eval;
  const tags = tagsOfMove(pos, best);
  const tactic = TACTICS.find((x) => tags.includes(x));
  const taken = pos.board.get(best.to);
  const threat = codeThreat(pos);
  if (ev.kind === 'mate' && ev.value !== 0 && ev.value > 0 === (mover === 'white')) {
    idea =
      Math.abs(ev.value) === 1
        ? [t('hint.mate1')]
        : fill('hint.mate', { n: token(String(Math.abs(ev.value))) });
  } else if (tactic) {
    idea = fill('hint.theme', { theme: term(tactic) });
  } else if (taken && taken.color !== mover && isHanging(pos, best.to)) {
    idea = [t('hint.capture')];
  } else if (threat?.kind === 'hanging-capture') {
    idea = fill('hint.threat.hanging-capture', {
      piece: term(pos.board.getRole(threat.target)!),
      square: token(makeSquare(threat.target)),
    });
  } else if (threat) {
    idea = [t(`hint.threat.${threat.kind}`)];
  } else if (before.threat) {
    idea = [t('hint.threat.engine')];
  } else {
    idea = [t('hint.general')];
  }

  return {
    idea,
    piece: {
      square: best.from,
      line: fill('hint.piece', { piece: term(role), square: token(makeSquare(best.from)) }),
    },
    target: { square: best.to, line: fill('hint.target', { square: token(makeSquare(best.to)) }) },
  };
}

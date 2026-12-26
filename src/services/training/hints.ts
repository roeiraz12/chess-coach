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
import { focusOf, tagsOfMove, type TacticFocus } from '../facts/tactics';
import type { Position } from 'chessops/chess';
import { fill, token, type Line } from '../explain/explain';

export interface Hints {
  /** Hint 1: the idea, in a sentence. */
  idea: Line;
  /** The squares hint 1 names (the pinned piece and what is behind it, a fork's targets...). */
  focus: Square[];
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
  let focus: Square[] = [];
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
    const detail = focusOf(pos, best, tactic);
    const named = detail && describe(pos, detail);
    idea = named
      ? [...fill('hint.theme', { theme: term(tactic) }), ' ', ...named.line]
      : fill('hint.theme', { theme: term(tactic) });
    focus = named?.squares ?? [];
  } else if (taken && taken.color !== mover && isHanging(pos, best.to)) {
    idea = [t('hint.capture')];
  } else if (threat?.kind === 'hanging-capture') {
    idea = fill('hint.threat.hanging-capture', {
      piece: term(pos.board.getRole(threat.target)!),
      square: token(makeSquare(threat.target)),
    });
    focus = [threat.target];
  } else if (threat) {
    idea = [t(`hint.threat.${threat.kind}`)];
  } else if (before.threat) {
    idea = [t('hint.threat.engine')];
  } else {
    idea = [t('hint.general')];
  }

  return {
    idea,
    focus,
    piece: {
      square: best.from,
      line: fill('hint.piece', { piece: term(role), square: token(makeSquare(best.from)) }),
    },
    target: { square: best.to, line: fill('hint.target', { square: token(makeSquare(best.to)) }) },
  };
}

/** "the knight on c6": a piece and its square, for a hint. */
function pieceAt(pos: Position, square: Square): Line {
  return fill('hint.pieceAt', {
    piece: term(pos.board.getRole(square)!),
    square: token(makeSquare(square)),
  });
}

/** Hint 1's second sentence: which pieces the tactic is about, and their squares. */
function describe(pos: Position, f: TacticFocus): { line: Line; squares: Square[] } {
  switch (f.kind) {
    case 'fork': {
      const [a, b] = f.targets as [Square, Square];
      return {
        line: fill('hint.focus.fork', { a: pieceAt(pos, a), b: pieceAt(pos, b) }),
        squares: [a, b],
      };
    }
    case 'pin':
      return {
        line: fill(f.made ? 'hint.focus.pinMade' : 'hint.focus.pin', {
          front: pieceAt(pos, f.front),
          back: pieceAt(pos, f.back),
        }),
        squares: [f.front, f.back],
      };
    case 'skewer':
      return {
        line: fill('hint.focus.skewer', {
          front: pieceAt(pos, f.front),
          back: pieceAt(pos, f.back),
        }),
        squares: [f.front, f.back],
      };
    case 'discovered-attack':
      return {
        line: fill('hint.focus.discovered', {
          piece: pieceAt(pos, f.piece),
          target: pieceAt(pos, f.target),
        }),
        squares: [f.piece, f.target],
      };
    default:
      return { line: fill('hint.focus.king', { king: pieceAt(pos, f.king) }), squares: [f.king] };
  }
}

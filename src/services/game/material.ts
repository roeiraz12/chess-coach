/**
 * The pieces taken so far and who is ahead in material (owner's ask, in the analysis and against
 * the bot). Counted from the position alone: what is missing from each side's starting set. A
 * piece beyond that set is a promoted pawn, so that pawn was not taken. (A promoted queen after
 * the first one was taken looks like the first one: the position alone cannot tell.)
 */
import type { Role } from 'chessops/types';
import type { Color } from '../../model/types';
import { VALUE } from '../facts/board';
import { positionOf } from './position';

export const CAPTURE_ROLES = ['queen', 'rook', 'bishop', 'knight', 'pawn'] as const;
type CaptureRole = (typeof CAPTURE_ROLES)[number];
const START: Record<CaptureRole, number> = { queen: 1, rook: 2, bishop: 2, knight: 2, pawn: 8 };

export interface Material {
  /** The pieces each side took: `taken.white` are Black's pieces that White took. */
  taken: Record<Color, Record<CaptureRole, number>>;
  /** White's material minus Black's, in pawns (a promoted pawn counts as its new piece). */
  diff: number;
}

export function materialOf(fen: string): Material | undefined {
  const pos = positionOf(fen);
  if (!pos) return undefined;
  const count = (color: Color, role: Role) => pos.board[color].intersect(pos.board[role]).size();
  const missing = (color: Color) => {
    const lost = Object.fromEntries(
      CAPTURE_ROLES.map((role) => [role, Math.max(0, START[role] - count(color, role))]),
    ) as Record<CaptureRole, number>;
    const promoted = CAPTURE_ROLES.filter((role) => role !== 'pawn').reduce(
      (sum, role) => sum + Math.max(0, count(color, role) - START[role]),
      0,
    );
    return { ...lost, pawn: Math.max(0, lost.pawn - promoted) };
  };
  const total = (color: Color) =>
    CAPTURE_ROLES.reduce((sum, role) => sum + count(color, role) * VALUE[role], 0);
  return {
    taken: { white: missing('black'), black: missing('white') },
    diff: total('white') - total('black'),
  };
}

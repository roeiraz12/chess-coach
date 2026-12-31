/**
 * Piece safety (spec 10.2, lesson 32, A5): on the user's turn in a game against the bot,
 * - a red arrow to each of the user's pieces the opponent could win by taking it, from the
 *   cheapest piece that legally can;
 * - a green arrow to each opponent's piece the user can win now, the same way.
 * Pawns and kings are left out: too many arrows for the habit this builds (check before
 * every move). Counting only, on top of board.ts.
 */
import type { Position } from 'chessops/chess';
import { makeSquare, opposite } from 'chessops/util';
import type { Color } from 'chessops/types';
import { exposed } from './board';

export interface SafetyArrow {
  uci: string;
  brush: 'red' | 'green';
}

export function safetyArrows(pos: Position, user: Color): SafetyArrow[] {
  const arrowsTo = (side: Color, brush: SafetyArrow['brush']): SafetyArrow[] =>
    [...pos.board[side]].flatMap((sq) => {
      if (pos.board.getRole(sq) === 'pawn') return [];
      const danger = exposed(pos, sq);
      return danger ? [{ uci: makeSquare(danger.from) + makeSquare(sq), brush }] : [];
    });
  return [...arrowsTo(user, 'red'), ...arrowsTo(opposite(user), 'green')];
}

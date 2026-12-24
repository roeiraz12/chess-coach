/**
 * Piece safety (spec 10.2, lesson 32, A5): on the user's turn in a game against the bot,
 * - a red arrow to each of the user's pieces in danger (undefended, or attacked by a cheaper
 *   piece), from the opponent's cheapest attacker;
 * - a green arrow to each opponent's piece the user can win now, from the user's cheapest
 *   attacker.
 * Pawns and kings are left out: too many arrows for the habit this builds (check before
 * every move). Counting only, on top of board.ts.
 */
import type { Position } from 'chessops/chess';
import { makeSquare, opposite } from 'chessops/util';
import type { Color, Square } from 'chessops/types';
import { attackersOf, hangingPieces, VALUE } from './board';

export interface SafetyArrow {
  uci: string;
  brush: 'red' | 'green';
}

function cheapest(pos: Position, target: Square, by: Color): Square | undefined {
  let best: Square | undefined;
  for (const sq of attackersOf(pos, target, by)) {
    if (best === undefined || VALUE[pos.board.getRole(sq)!] < VALUE[pos.board.getRole(best)!])
      best = sq;
  }
  return best;
}

export function safetyArrows(pos: Position, user: Color): SafetyArrow[] {
  const out: SafetyArrow[] = [];
  const them = opposite(user);
  for (const sq of hangingPieces(pos, user)) {
    const from = cheapest(pos, sq, them);
    if (from !== undefined) out.push({ uci: makeSquare(from) + makeSquare(sq), brush: 'red' });
  }
  for (const sq of hangingPieces(pos, them)) {
    const from = cheapest(pos, sq, user);
    if (from !== undefined) out.push({ uci: makeSquare(from) + makeSquare(sq), brush: 'green' });
  }
  return out;
}

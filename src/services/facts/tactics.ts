/**
 * Tactical tags of a move (spec 6.4, layer 1): what the move does on the board, from the
 * position before it. Fork, pin, skewer, discovered attack, back-rank mate, mate threat, and a
 * piece of the mover's left undefended. Plus the game phase. Counting on top of chessops.
 */
import { attacks, between, ray } from 'chessops/attacks';
import type { Position } from 'chessops/chess';
import { opposite } from 'chessops/util';
import type { NormalMove, Square } from 'chessops/types';
import type { GamePhase, TacticalTheme } from '../../model/types';
import { PHASE } from '../engine/config';
import {
  after,
  attackersOf,
  hangingPieces,
  isHanging,
  mateInOne,
  passTurn,
  VALUE,
  valuableTargets,
} from './board';

const SLIDERS = new Set(['bishop', 'rook', 'queen']);

/**
 * Pins and skewers by the piece on `square`: an enemy piece it attacks, with another behind it.
 * `pinned` lists the pinned pieces (the front ones).
 */
function lineTactics(
  pos: Position,
  square: Square,
): { pin: boolean; skewer: boolean; pinned: Square[] } {
  const piece = pos.board.get(square);
  const found = { pin: false, skewer: false, pinned: [] as Square[] };
  if (!piece || !SLIDERS.has(piece.role)) return found;
  const enemy = opposite(piece.color);
  const occupied = pos.board.occupied;
  for (const front of attacks(piece, square, occupied).intersect(pos.board[enemy])) {
    for (const back of ray(square, front).intersect(pos.board[enemy])) {
      if (back === front) continue;
      const blockers = between(square, back).intersect(occupied);
      if (blockers.size() !== 1 || !blockers.has(front)) continue; // `back` is right behind `front`
      const f = pos.board.getRole(front)!;
      const b = pos.board.getRole(back)!;
      if (b === 'king' || (f !== 'king' && VALUE[b] > VALUE[f])) {
        found.pin = true;
        found.pinned.push(front);
      } else if (b !== 'pawn' && (f === 'king' || VALUE[f] > VALUE[b])) found.skewer = true;
    }
  }
  return found;
}

/** What the move does, as tags. `pos` is the position before it. */
export function tagsOfMove(pos: Position, move: NormalMove): TacticalTheme[] {
  const mover = pos.turn;
  const next = after(pos, move);
  const tags = new Set<TacticalTheme>();

  if (next.isCheckmate()) {
    const king = next.board.kingOf(opposite(mover));
    const backRank = mover === 'white' ? 7 : 0;
    const piece = next.board.getRole(move.to);
    if (king !== undefined && king >> 3 === backRank && (piece === 'rook' || piece === 'queen')) {
      tags.add('back-rank-mate');
    }
    return [...tags];
  }

  // A fork: the moved piece attacks two worthwhile targets and is not simply lost.
  const targets = valuableTargets(next, move.to);
  if (targets.length >= 2 && (!isHanging(next, move.to) || next.isCheck())) tags.add('fork');

  const line = lineTactics(next, move.to);
  if (line.pin) tags.add('pin');
  if (line.skewer) tags.add('skewer');
  // Using a pin that is already there: the moved piece attacks a piece pinned by another of
  // the mover's (it cannot step away). Lichess's "pin" puzzles are mostly this.
  const piece = next.board.get(move.to)!;
  const hit = attacks(piece, move.to, next.board.occupied);
  // Or taking a piece whose only defenders are pinned (they cannot take back).
  const pinnedBefore = new Set<Square>();
  for (const sq of pos.board[mover]) {
    if (SLIDERS.has(pos.board.getRole(sq)!))
      lineTactics(pos, sq).pinned.forEach((p) => pinnedBefore.add(p));
  }
  const defenders = pos.board.get(move.to) ? attackersOf(pos, move.to, opposite(mover)) : undefined;
  if (defenders && !defenders.isEmpty() && [...defenders].every((d) => pinnedBefore.has(d))) {
    tags.add('pin');
  }
  for (const sq of next.board[mover]) {
    if (sq === move.to || !SLIDERS.has(next.board.getRole(sq)!)) continue;
    if (lineTactics(next, sq).pinned.some((p) => hit.has(p))) {
      tags.add('pin');
      break;
    }
  }

  // A discovered attack: another of the mover's long-range pieces now hits a worthwhile target.
  for (const sq of next.board[mover]) {
    if (sq === move.to || !SLIDERS.has(next.board.getRole(sq)!)) continue;
    const before = new Set(valuableTargets(pos, sq));
    if (valuableTargets(next, sq).some((t) => !before.has(t) && t !== move.to)) {
      tags.add('discovered-attack');
      break;
    }
  }

  // A mate threat: not a check, but the mover would mate next move if it were their turn.
  if (!next.isCheck()) {
    const again = passTurn(next);
    if (again && mateInOne(again)) tags.add('mate-threat');
  }

  // A piece of the mover's (not a pawn) left undefended that was not before.
  const hangingBefore = new Set(hangingPieces(pos, mover));
  if (hangingPieces(next, mover).some((sq) => sq !== move.from && !hangingBefore.has(sq))) {
    tags.add('hanging-piece');
  } else if (isHanging(next, move.to) && next.board.getRole(move.to) !== 'pawn') {
    tags.add('hanging-piece'); // the moved piece itself lands where it can be taken
  }
  return [...tags];
}

/** Opening, middlegame or endgame, by the ply and the non-pawn material left (PHASE). */
export function phaseOf(pos: Position, ply: number): GamePhase {
  let pieces = 0;
  for (const sq of pos.board.occupied) {
    const role = pos.board.getRole(sq)!;
    if (role !== 'pawn' && role !== 'king') pieces += VALUE[role];
  }
  if (pieces <= PHASE.endgameMaxPieces) return 'endgame';
  if (ply <= PHASE.openingMaxPly && pieces >= PHASE.openingMinPieces) return 'opening';
  return 'middlegame';
}

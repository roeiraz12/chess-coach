/**
 * Board facts (spec 6.4, layer 1): material, attackers, undefended pieces, and the threats
 * that move generation finds without an engine: mate in one, taking an undefended piece, and
 * a fork in one move (lesson 27). Pure functions over chessops positions; no chess rules
 * written here, only counting on top of chessops' attacks and legal moves.
 */
import { attacks } from 'chessops/attacks';
import { Chess, type Position } from 'chessops/chess';
import { makeSquare, opposite, parseUci } from 'chessops/util';
import type { Color, Move, NormalMove, Role, Square } from 'chessops/types';

/** The usual piece values in pawns. The king has none: it is never traded. */
export const VALUE: Record<Role, number> = {
  pawn: 1,
  knight: 3,
  bishop: 3,
  rook: 5,
  queen: 9,
  king: 0,
};

/** One side's material in pawns. */
export function material(pos: Position, color: Color): number {
  let sum = 0;
  for (const sq of pos.board[color]) sum += VALUE[pos.board.getRole(sq)!];
  return sum;
}

/** The material balance from `color`'s side: own minus the opponent's. */
export const balance = (pos: Position, color: Color) =>
  material(pos, color) - material(pos, opposite(color));

/** The squares of `by`'s pieces that attack `square`, with the board as it is. */
export const attackersOf = (pos: Position, square: Square, by: Color) =>
  pos.kingAttackers(square, by, pos.board.occupied);

/**
 * A piece is undefended ("hanging") when the other side attacks it and its own side does not
 * defend it, or when a cheaper piece attacks it (taking it wins material whatever follows).
 */
export function isHanging(pos: Position, square: Square): boolean {
  const piece = pos.board.get(square);
  if (!piece || piece.role === 'king') return false;
  const enemy = opposite(piece.color);
  const attackers = attackersOf(pos, square, enemy);
  if (attackers.isEmpty()) return false;
  if (attackersOf(pos, square, piece.color).isEmpty()) return true;
  for (const a of attackers) {
    if (VALUE[pos.board.getRole(a)!] < VALUE[piece.role]) return true;
  }
  return false;
}

/** `color`'s undefended pieces (no king; pawns only when `withPawns`). */
export function hangingPieces(pos: Position, color: Color, withPawns = false): Square[] {
  const out: Square[] = [];
  for (const sq of pos.board[color]) {
    const role = pos.board.getRole(sq)!;
    if (role === 'king' || (role === 'pawn' && !withPawns)) continue;
    if (isHanging(pos, sq)) out.push(sq);
  }
  return out;
}

/**
 * The same board with the other side to move ("null move"): what would they play if it were
 * their turn? None when the side to move is in check (spec 6.4: no threat check then).
 */
export function passTurn(pos: Position): Position | undefined {
  if (pos.isCheck()) return undefined;
  const setup = pos.toSetup();
  const flipped = Chess.fromSetup({
    ...setup,
    turn: opposite(setup.turn),
    epSquare: undefined,
  });
  return flipped.isOk ? flipped.unwrap() : undefined;
}

/** Every legal move of the side to move (promotions as queen and knight only). */
export function legalMoves(pos: Position): NormalMove[] {
  const out: NormalMove[] = [];
  for (const [from, dests] of pos.allDests()) {
    const pawn = pos.board.getRole(from) === 'pawn';
    for (const to of dests) {
      const lastRank = to >> 3 === 0 || to >> 3 === 7;
      if (pawn && lastRank) {
        out.push({ from, to, promotion: 'queen' }, { from, to, promotion: 'knight' });
      } else out.push({ from, to });
    }
  }
  return out;
}

/** The position after `move` (a copy). */
export function after(pos: Position, move: Move): Position {
  const next = pos.clone();
  next.play(move);
  return next;
}

/** A move of the side to move that mates at once. */
export function mateInOne(pos: Position): NormalMove | undefined {
  return legalMoves(pos).find((m) => after(pos, m).isCheckmate());
}

/**
 * What a piece standing on `square` attacks that is worth attacking: the king, an undefended
 * piece, or a piece worth more than the attacker. Two or more of those is a fork.
 */
export function valuableTargets(pos: Position, square: Square): Square[] {
  const piece = pos.board.get(square);
  if (!piece) return [];
  const enemy = opposite(piece.color);
  const out: Square[] = [];
  for (const t of attacks(piece, square, pos.board.occupied).intersect(pos.board[enemy])) {
    const role = pos.board.getRole(t)!;
    if (role === 'king') out.push(t);
    else if (role !== 'pawn') {
      const defended = !attackersOf(pos, t, enemy).isEmpty();
      if (!defended || VALUE[role] > VALUE[piece.role]) out.push(t);
    }
  }
  return out;
}

export type CodeThreat =
  | { kind: 'mate-in-one'; move: NormalMove }
  | { kind: 'hanging-capture'; move: NormalMove; target: Square }
  | { kind: 'fork-in-one'; move: NormalMove; targets: Square[] };

/**
 * The opponent's threat if they could move now (spec 6.4, 11.2; lesson 27), found by move
 * generation: mate in one, taking an undefended non-pawn piece, or a fork in one move.
 * `pos` has the user to move; none when the user is in check.
 */
export function codeThreat(pos: Position): CodeThreat | undefined {
  const them = passTurn(pos);
  if (!them) return undefined;
  const mate = mateInOne(them);
  if (mate) return { kind: 'mate-in-one', move: mate };
  const us = pos.turn;
  const moves = legalMoves(them);
  let best: { move: NormalMove; target: Square; value: number } | undefined;
  for (const m of moves) {
    const target = them.board.get(m.to);
    if (!target || target.color !== us || target.role === 'pawn' || target.role === 'king')
      continue;
    if (!isHanging(them, m.to)) continue;
    const value = VALUE[target.role];
    if (!best || value > best.value) best = { move: m, target: m.to, value };
  }
  if (best) return { kind: 'hanging-capture', move: best.move, target: best.target };
  for (const m of moves) {
    const next = after(them, m);
    // A fork only counts if the forking piece is not simply lost on its square.
    if (isHanging(next, m.to)) continue;
    const targets = valuableTargets(next, m.to);
    if (targets.length >= 2) return { kind: 'fork-in-one', move: m, targets };
  }
  return undefined;
}

/** "e2e4" → a move, if it is legal here. */
export function moveOf(pos: Position, uci: string): NormalMove | undefined {
  const m = parseUci(uci);
  if (!m || !('from' in m) || !pos.isLegal(m)) return undefined;
  return m;
}

export const squareName = makeSquare;

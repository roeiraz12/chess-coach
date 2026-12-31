/**
 * Board facts (spec 6.4, layer 1): material, attackers, hanging pieces, and the threats
 * that move generation finds without an engine: mate in one, winning a piece by taking it, and
 * a fork in one move (lesson 27). Pure functions over chessops positions; no chess rules
 * written here, only counting on top of chessops' attacks and legal moves.
 */
import { attacks } from 'chessops/attacks';
import { Chess, type Position } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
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

/** What an attacker costs in an exchange: the king last, since it can only take a piece no one covers. */
const cost = (role: Role) => (role === 'king' ? Infinity : VALUE[role]);

/** The side whose check does not count: it is judged as if its turn had been passed (exchangeOn). */
type Passed = Color | undefined;

/** The cheapest piece of the side to move that can legally take on `square` (pins, the king). */
function cheapestCapture(pos: Position, square: Square, passed: Passed): Square | undefined {
  const attackers = attackersOf(pos, square, pos.turn);
  if (attackers.isEmpty()) return undefined;
  let ctx = pos.ctx();
  if (passed === pos.turn) ctx = { ...ctx, checkers: SquareSet.empty() };
  let best: Square | undefined;
  for (const sq of attackers) {
    const price = cost(pos.board.getRole(sq)!);
    if (best !== undefined && price >= cost(pos.board.getRole(best)!)) continue;
    if (pos.dests(sq, ctx).has(square)) best = sq;
  }
  return best;
}

/** Takes on `square` and lets both sides go on taking there: the net gain of the first capture. */
function captureGain(pos: Position, from: Square, square: Square, passed: Passed): number {
  const promotes = pos.board.getRole(from) === 'pawn' && (square < 8 || square >= 56);
  const taken = VALUE[pos.board.getRole(square)!] + (promotes ? VALUE.queen - VALUE.pawn : 0);
  const next = after(
    pos,
    promotes ? { from, to: square, promotion: 'queen' } : { from, to: square },
  );
  return taken - recaptureGain(next, square, passed);
}

/** What the side to move wins by taking on `square`; 0 when it cannot, or is better off not to. */
export function recaptureGain(pos: Position, square: Square, passed?: Passed): number {
  const from = cheapestCapture(pos, square, passed);
  return from === undefined ? 0 : Math.max(0, captureGain(pos, from, square, passed));
}

/** Why a piece can be won. */
export type ExposedBy =
  /** Nothing of its own side covers it. */
  | 'undefended'
  /** Covered, but a cheaper piece takes it. */
  | 'cheaper'
  /** Covered, but not enough: more attackers, or its defenders are pinned. */
  | 'outnumbered';

export interface Exposed {
  /** The piece that takes it: the cheapest one that legally can. */
  from: Square;
  /** What the other side wins in pawns, once both sides are done taking there. */
  gain: number;
  why: ExposedBy;
}

/** Winning less than this is not winning a piece (a pawn on the way of an even trade). */
const MIN_PIECE_GAIN = 2;

/**
 * Whether the other side wins this piece by taking it, now or if it were its turn: a legal
 * capture, played out on the square with the cheapest pieces first (a static exchange).
 * The playing out is chessops' own, so pins, the king and pieces lined up behind each other
 * come out right.
 */
export function exposed(pos: Position, square: Square): Exposed | undefined {
  const piece = pos.board.get(square);
  if (!piece || piece.role === 'king') return undefined;
  const enemy = opposite(piece.color);
  if (attackersOf(pos, square, enemy).isEmpty()) return undefined; // most pieces: cheap
  let p = pos;
  let passed: Passed;
  if (pos.turn !== enemy) {
    // The owner is to move: as if it passed. A check it is in now says nothing about whether it
    // could take back later, so that check is left out.
    if (pos.isCheck()) passed = piece.color;
    p = pos.clone();
    p.turn = enemy;
    p.epSquare = undefined;
  }
  const from = cheapestCapture(p, square, passed);
  if (from === undefined) return undefined;
  const gain = captureGain(p, from, square, passed);
  if (gain < Math.min(MIN_PIECE_GAIN, VALUE[piece.role])) return undefined;
  const covered = !attackersOf(pos, square, piece.color).isEmpty() || gain < VALUE[piece.role];
  const why = !covered
    ? 'undefended'
    : cost(pos.board.getRole(from)!) < VALUE[piece.role]
      ? 'cheaper'
      : 'outnumbered';
  return { from, gain, why };
}

/** A piece the other side can win by taking it ("hanging"). */
export const isHanging = (pos: Position, square: Square) => exposed(pos, square) !== undefined;

/** `color`'s hanging pieces (no king; pawns only when `withPawns`). */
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
 * generation: mate in one, winning a piece (not a pawn) by taking it, or a fork in one move.
 * `pos` has the user to move; none when the user is in check.
 */
export function codeThreat(pos: Position): CodeThreat | undefined {
  const them = passTurn(pos);
  if (!them) return undefined;
  const mate = mateInOne(them);
  if (mate) return { kind: 'mate-in-one', move: mate };
  const us = pos.turn;
  let best: { target: Square; from: Square; gain: number } | undefined;
  for (const target of hangingPieces(them, us)) {
    const { from, gain } = exposed(them, target)!;
    if (!best || gain > best.gain) best = { target, from, gain };
  }
  if (best) {
    const { from, target } = best;
    const promotes = them.board.getRole(from) === 'pawn' && (target < 8 || target >= 56);
    const move = { from, to: target, ...(promotes && { promotion: 'queen' as const }) };
    return { kind: 'hanging-capture', move, target };
  }
  for (const m of legalMoves(them)) {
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

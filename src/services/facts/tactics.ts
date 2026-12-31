/**
 * Tactical tags of a move (spec 6.4, layer 1): what the move does on the board, from the
 * position before it. Fork, pin, skewer, discovered attack, back-rank mate, mate threat, and a
 * piece of the mover's left hanging. Plus the game phase. Counting on top of chessops.
 */
import { attacks, between, ray } from 'chessops/attacks';
import type { Position } from 'chessops/chess';
import { opposite } from 'chessops/util';
import type { Color, NormalMove, Square } from 'chessops/types';
import type { GamePhase, TacticalTheme } from '../../model/types';
import { PHASE } from '../engine/config';
import {
  after,
  attackersOf,
  balance,
  exposed,
  hangingPieces,
  isHanging,
  mateInOne,
  passTurn,
  VALUE,
  valuableTargets,
  type Exposed,
} from './board';

const SLIDERS = new Set(['bishop', 'rook', 'queen']);

/** Two enemy pieces on one line from an attacker: the front one, and the one behind it. */
export interface LinePair {
  front: Square;
  back: Square;
}

/**
 * Pins and skewers by the piece on `square`: an enemy piece it attacks, with another behind it.
 * A pin counts when moving the front piece away would cost something: the king is behind it, or
 * a dearer piece the attacker would win (undefended, or worth more than the attacker).
 */
function lineTactics(pos: Position, square: Square): { pins: LinePair[]; skewers: LinePair[] } {
  const piece = pos.board.get(square);
  const found = { pins: [] as LinePair[], skewers: [] as LinePair[] };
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
        const loses =
          b === 'king' ||
          VALUE[b] > VALUE[piece.role] ||
          attackersOf(pos, back, enemy).without(front).isEmpty();
        if (loses) found.pins.push({ front, back });
      } else if (b !== 'pawn' && (f === 'king' || VALUE[f] > VALUE[b])) {
        found.skewers.push({ front, back });
      }
    }
  }
  return found;
}

/** A pawn held in front of something is not a pin worth naming; a piece is. */
const ofPieces = (pos: Position, pins: LinePair[]) =>
  pins.filter((p) => pos.board.getRole(p.front) !== 'pawn');

/** The pins a move makes with the piece it moves, unless that piece is simply lost there. */
function pinsMade(next: Position, square: Square): LinePair[] {
  const pins = ofPieces(next, lineTactics(next, square).pins);
  return pins.length > 0 && isHanging(next, square) ? [] : pins;
}

/** A pin already there that the move uses: the moved piece attacks the pinned piece too. */
function pinHit(next: Position, square: Square): LinePair | undefined {
  const piece = next.board.get(square)!;
  const hit = attacks(piece, square, next.board.occupied);
  const others = pinsBy(next, piece.color, square);
  return ofPieces(next, others).find((p) => hit.has(p.front));
}

/**
 * Or: the move goes where only pinned pieces (a pawn too) could take back. Not along the line of
 * the pin: a pinned piece still moves there.
 */
function pinnedDefender(pos: Position, square: Square): LinePair | undefined {
  const defenders = [...attackersOf(pos, square, opposite(pos.turn))];
  if (defenders.length === 0) return undefined;
  const pins = pinsBy(pos, pos.turn);
  const held = defenders.map((d) =>
    pins.find((p) => p.front === d && !ray(p.front, p.back).has(square)),
  );
  return held.every((p) => p !== undefined) ? held[0] : undefined;
}

/** All pins by the `color` side's long-range pieces, leaving out the one on `except`. */
function pinsBy(pos: Position, color: Color, except?: Square): LinePair[] {
  const pins: LinePair[] = [];
  for (const sq of pos.board[color]) {
    if (sq !== except && SLIDERS.has(pos.board.getRole(sq)!))
      pins.push(...lineTactics(pos, sq).pins);
  }
  return pins;
}

/**
 * The squares behind a tactic of a move, for a hint that names them (owner's ask: not only
 * "there is a pin here", but on which piece). `pos` is the position before the move.
 */
export type TacticFocus =
  | { kind: 'fork'; targets: Square[] }
  | { kind: 'pin'; made: boolean; front: Square; back: Square }
  | { kind: 'skewer'; front: Square; back: Square }
  | { kind: 'discovered-attack'; piece: Square; target: Square }
  | { kind: 'back-rank-mate' | 'mate-threat'; king: Square };

export function focusOf(
  pos: Position,
  move: NormalMove,
  tactic: TacticalTheme,
): TacticFocus | undefined {
  const mover = pos.turn;
  const enemy = opposite(mover);
  const next = after(pos, move);
  switch (tactic) {
    case 'fork': {
      const targets = valuableTargets(next, move.to);
      return targets.length >= 2 ? { kind: 'fork', targets: targets.slice(0, 2) } : undefined;
    }
    case 'pin': {
      const made = pinsMade(next, move.to)[0];
      if (made) return { kind: 'pin', made: true, ...made };
      const used = pinHit(next, move.to) ?? pinnedDefender(pos, move.to);
      return used ? { kind: 'pin', made: false, ...used } : undefined;
    }
    case 'skewer': {
      const pair = lineTactics(next, move.to).skewers[0];
      return pair ? { kind: 'skewer', ...pair } : undefined;
    }
    case 'discovered-attack': {
      for (const sq of next.board[mover]) {
        if (sq === move.to || !SLIDERS.has(next.board.getRole(sq)!)) continue;
        const before = new Set(valuableTargets(pos, sq));
        const target = valuableTargets(next, sq).find((t) => !before.has(t) && t !== move.to);
        if (target !== undefined) return { kind: 'discovered-attack', piece: sq, target };
      }
      return undefined;
    }
    case 'back-rank-mate':
    case 'mate-threat': {
      const king = pos.board.kingOf(enemy);
      return king === undefined ? undefined : { kind: tactic, king };
    }
    default:
      return undefined;
  }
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

  // Making a pin, or using one that is there. Lichess's "pin" puzzles are mostly the second.
  if (pinsMade(next, move.to).length > 0 || pinHit(next, move.to) || pinnedDefender(pos, move.to)) {
    tags.add('pin');
  }
  if (lineTactics(next, move.to).skewers.length > 0) tags.add('skewer');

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

  if (leftHanging(pos, move).length > 0) tags.add('hanging-piece');
  return [...tags];
}

/**
 * The mover's pieces (not pawns) that the move leaves to be won: the moved piece on its new
 * square, or another that was safe before. What the move itself took is counted against it, so
 * the second half of an even trade leaves nothing hanging. The biggest loss first.
 */
export function leftHanging(pos: Position, move: NormalMove): (Exposed & { square: Square })[] {
  const mover = pos.turn;
  const next = after(pos, move);
  const paid = balance(next, mover) - balance(pos, mover);
  const before = new Set(hangingPieces(pos, mover));
  return hangingPieces(next, mover)
    .filter((sq) => !before.has(sq))
    .map((square) => ({ square, ...exposed(next, square)! }))
    .filter((e) => e.gain > paid)
    .sort((a, b) => b.gain - a.gain);
}

const IDEAS: TacticalTheme[] = [
  'back-rank-mate',
  'fork',
  'pin',
  'skewer',
  'discovered-attack',
  'mate-threat',
];

/**
 * The one idea to name for a good move, in a hint or an explanation. Simply taking a piece that
 * is there to be taken comes before a tactic the move also happens to make; a piece that is
 * covered as well as attacked (its defender pinned, say) is won by the tactic, so that is named.
 */
export function ideaOf(pos: Position, move: NormalMove): TacticalTheme | 'capture' | undefined {
  const tags = tagsOfMove(pos, move);
  if (tags.includes('back-rank-mate')) return 'back-rank-mate';
  const taken = pos.board.get(move.to);
  const free = taken && taken.color !== pos.turn ? exposed(pos, move.to) : undefined;
  if (free && free.why !== 'outnumbered' && taken!.role !== 'pawn') return 'capture';
  return IDEAS.find((x) => tags.includes(x)) ?? (free ? 'capture' : undefined);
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

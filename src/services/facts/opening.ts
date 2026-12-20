/**
 * Opening principles (spec 6.4): flags on the user's moves that depend on the game so far,
 * not only on the position. Book moves are never flagged (known theory, e.g. 2...Qxd5 in the
 * Scandinavian). Thresholds in OPENING_PRINCIPLES.
 */
import { parseUci } from 'chessops/util';
import type { Color, NormalMove, Square } from 'chessops/types';
import type { OpeningPrincipleFlag } from '../../model/types';
import { positionOf } from '../game/position';
import { OPENING_PRINCIPLES } from '../engine/config';

const HOME_MINORS: Record<Color, Square[]> = {
  white: [1, 2, 5, 6], // b1 c1 f1 g1
  black: [57, 58, 61, 62], // b8 c8 f8 g8
};

/**
 * For every move of the user's (index = ply − 1): its opening-principle flags.
 * `fens[i]` is the position before move i + 1; `ucis[i]` that move.
 */
export function openingFlags(
  fens: string[],
  ucis: string[],
  user: Color | null,
  bookPlies: ReadonlySet<number> = new Set(),
): OpeningPrincipleFlag[][] {
  const out: OpeningPrincipleFlag[][] = ucis.map(() => []);
  if (!user) return out;
  // Where each piece started: square now → its square at the start (pieces are tracked as they move).
  const origin = new Map<Square, Square>();
  for (let sq = 0; sq < 64; sq++) origin.set(sq, sq);
  const moved = new Set<Square>(); // origins of the user's pieces that have moved
  let castled = false;
  let castledSide: 'king' | 'queen' | null = null;

  ucis.forEach((uci, i) => {
    const ply = i + 1;
    const pos = positionOf(fens[i]!);
    const move = parseUci(uci) as NormalMove | undefined;
    if (!pos || !move) return;
    const color = pos.turn;
    const role = pos.board.getRole(move.from);
    const from = origin.get(move.from) ?? move.from;
    const fullMove = Math.ceil(ply / 2);
    const isCastle = role === 'king' && Math.abs((move.to & 7) - (move.from & 7)) > 1;
    const flags = out[i]!;

    if (color === user && !bookPlies.has(ply)) {
      const minorsHome = HOME_MINORS[user].filter((sq) => {
        const p = pos.board.get(sq);
        return p && p.color === user && (p.role === 'knight' || p.role === 'bishop');
      }).length;
      const capture = pos.board.get(move.to) !== undefined;
      if (role === 'queen' && fullMove <= OPENING_PRINCIPLES.earlyQueenBy && minorsHome >= 2) {
        flags.push('early-queen');
      }
      if (
        role !== 'pawn' &&
        role !== 'king' &&
        !capture &&
        moved.has(from) &&
        fullMove <= OPENING_PRINCIPLES.samePieceBy &&
        minorsHome >= 1
      ) {
        flags.push('same-piece-twice');
      }
      if (!castled && !isCastle && fullMove === OPENING_PRINCIPLES.castleBy) {
        flags.push('no-castle-by-12');
      }
      if (role === 'pawn' && castledSide && !capture && fullMove <= OPENING_PRINCIPLES.shieldBy) {
        const file = move.from & 7;
        const shield = castledSide === 'king' ? [5, 6, 7] : [0, 1, 2];
        const homeRank = user === 'white' ? 1 : 6;
        if (shield.includes(file) && move.from >> 3 === homeRank) flags.push('king-pawn-moves');
      }
    }

    if (color === user) {
      moved.add(from);
      if (isCastle) {
        castled = true;
        castledSide = (move.to & 7) > (move.from & 7) ? 'king' : 'queen';
      }
    }
    origin.delete(move.from);
    origin.set(move.to, from);
    if (isCastle) {
      // The rook moves too: h-file to f, or a-file to d.
      const rank = move.from & ~7;
      const [rookFrom, rookTo] =
        (move.to & 7) > (move.from & 7) ? [rank + 7, rank + 5] : [rank, rank + 3];
      origin.set(rookTo, origin.get(rookFrom) ?? rookFrom);
      origin.delete(rookFrom);
    }
  });
  return out;
}

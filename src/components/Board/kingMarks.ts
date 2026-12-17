import { makeSquare } from 'chessops/util';
import { positionOf } from '../../services/game/position';
import type { StringKey } from '../../i18n/t';
import type { Color, GameResult } from '../../model/types';

/** A mark on a king's square at the end of a decided game. */
export type KingMark = 'winner' | 'mate' | 'resign' | 'draw';
export type KingMarks = { white?: KingMark; black?: KingMark };

/**
 * The marks for the final position of a game: a crown for the winner; for the loser "#" when
 * the position is checkmate (chessops says so), otherwise a flag (resignation or time);
 * "½" on both kings in a draw. Nothing while the result is open ('*').
 */
export function kingMarksOf(fen: string, result: GameResult): KingMarks | undefined {
  if (result === '1/2-1/2') return { white: 'draw', black: 'draw' };
  if (result !== '1-0' && result !== '0-1') return undefined;
  const winner: Color = result === '1-0' ? 'white' : 'black';
  const loser: Color = winner === 'white' ? 'black' : 'white';
  const mated = positionOf(fen)?.isCheckmate() ?? false;
  return { [winner]: 'winner', [loser]: mated ? 'mate' : 'resign' };
}

/** The square of each color's king in `fen` ("e1"), from chessops. */
export function kingSquares(fen: string): Partial<Record<Color, string>> {
  const pos = positionOf(fen);
  if (!pos) return {};
  const out: Partial<Record<Color, string>> = {};
  for (const color of ['white', 'black'] as const) {
    const sq = pos.board.kingOf(color);
    if (sq !== undefined) out[color] = makeSquare(sq);
  }
  return out;
}

export const KING_LABEL: Record<KingMark, StringKey> = {
  winner: 'kings.winner',
  mate: 'kings.mate',
  resign: 'kings.resign',
  draw: 'kings.draw',
};

// Our own drawings in a 100×100 box, our own colors (spec 6.2 and 19); no purple (lesson 4).
const COLOR: Record<KingMark, string> = {
  winner: '#c99a1e',
  mate: '#c4302b',
  resign: '#5f6b66',
  draw: '#7d8a82',
};

const SYMBOL: Record<KingMark, string> = {
  // A crown: three points on a band.
  winner:
    '<path fill="#fff" d="M22 70 L18 34 L36 50 L50 26 L64 50 L82 34 L78 70 Z"/>' +
    '<rect x="22" y="72" width="56" height="8" rx="2" fill="#fff"/>',
  mate:
    '<text x="50" y="53" direction="ltr" text-anchor="middle" dominant-baseline="central" ' +
    'fill="#fff" font-family="Arial, sans-serif" font-weight="700" font-size="58">#</text>',
  // A flag on a pole.
  resign:
    '<path fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" d="M32 22 V80"/>' +
    '<path fill="#fff" d="M36 24 Q50 18 60 26 Q70 34 78 28 V56 Q70 62 60 54 Q50 46 36 52 Z"/>',
  draw:
    '<text x="50" y="53" direction="ltr" text-anchor="middle" dominant-baseline="central" ' +
    'fill="#fff" font-family="Arial, sans-serif" font-weight="700" font-size="56">½</text>',
};

/** The mark as SVG markup in a 100×100 box, with its label as a <title>. */
export function kingMarkSvg(mark: KingMark, label: string): string {
  return (
    `<title>${label}</title>` +
    `<circle cx="50" cy="50" r="46" fill="${COLOR[mark]}" stroke="#fff" stroke-width="6"/>` +
    SYMBOL[mark]
  );
}

import type { MoveNotation } from '../../model/types';

const FIGURINES: Record<string, string> = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
const NAG_SYMBOLS: Record<number, string> = { 1: '!', 2: '?', 3: '!!', 4: '??', 5: '!?', 6: '?!' };

/** "Nf3" → "♘f3" in figurine notation (lesson 6). Files are lowercase, so only pieces change. */
export function displaySan(san: string, notation: MoveNotation): string {
  return notation === 'figurine' ? san.replace(/[KQRBN]/g, (p) => FIGURINES[p]!) : san;
}

/** PGN annotation glyphs ($1 … $6) as symbols; others are not shown. */
export function nagText(nags: number[]): string {
  return nags.map((n) => NAG_SYMBOLS[n] ?? '').join('');
}

/** Milliseconds on the clock as "1:05:09", "4:07" or "0:09". */
export function clockText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/**
 * The move number as shown: "12." for both sides (owner's ask: one dot, never "12...").
 * The tree keeps "12..." for a Black move, so code can still tell the sides apart.
 */
export const shownNumber = (moveNumber: string) => moveNumber.replace('...', '.');

/** "12. Nf3": a move as it is written in the list, number first. */
export const moveLabel = (node: { moveNumber: string; san: string }, notation: MoveNotation) =>
  `${shownNumber(node.moveNumber)} ${displaySan(node.san, notation)}`;

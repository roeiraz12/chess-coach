/**
 * A short key for a position in the openings book (ADR-0010): FNV-1a (32 bit) of the FEN without
 * the move counters, in base 36. Shared by the app and scripts/build-openings.ts, so both give
 * the same key. About 10,000 book positions: a false match by chance is about 1 in 400,000 per
 * position looked up, and only matters while the game is still in the opening.
 */
export function bookKey(fen: string): string {
  const key = fen.split(' ').slice(0, 4).join(' ');
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

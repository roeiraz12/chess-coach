/** The sounds of the board (ADR-0012). */
export type SoundKind = 'move' | 'capture' | 'check' | 'castle' | 'promote' | 'mate';

/**
 * The sound of a move, read from its SAN only: no chess rules here (chessops wrote the SAN).
 * One sound per move; the stronger news wins: mate, then check, promotion, castling, capture.
 */
export function soundKindOf(san: string): SoundKind {
  if (san.includes('#')) return 'mate';
  if (san.includes('+')) return 'check';
  if (san.includes('=')) return 'promote';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('x')) return 'capture';
  return 'move';
}

/**
 * A sound plays only when the board went exactly one move forward along the shown line:
 * the new node is a child of the node shown before. Jumps, going back and the first render
 * (`before` is null) are silent.
 */
export function isOneStepForward(
  before: string | null,
  now: { id: string; parentId: string | null; san: string },
): boolean {
  return before !== null && now.san !== '' && now.parentId === before;
}

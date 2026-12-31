/**
 * Where the user was in each game, so coming back to it (another tab, a reload) goes on from the
 * same move and does not show the summary again. The user's own variation is not kept
 * (lesson 10): the place is then the move it started from.
 * Per device, like the last game; the `chess-coach:` prefix lets "delete all data" find it.
 */
import type { AnalysisProfile } from '../../model/types';

const KEY = 'chess-coach:game-places';
/** Only the games opened last: the list must not grow with the library. */
export const MAX_PLACES = 30;

export interface GamePlace {
  id: string;
  /** A node of the game's tree. The reader checks that the tree still has it. */
  cursor: string;
  /** Levels whose summary the user closed. */
  summarySeen: AnalysisProfile[];
}

const isPlace = (p: unknown): p is GamePlace => {
  const x = p as Partial<GamePlace> | null;
  return typeof x?.id === 'string' && typeof x.cursor === 'string' && Array.isArray(x.summarySeen);
};

function load(): GamePlace[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isPlace) : [];
  } catch {
    return [];
  }
}

export const placeOf = (id: string): GamePlace | undefined => load().find((p) => p.id === id);

export function savePlace(place: GamePlace): void {
  const others = load().filter((p) => p.id !== place.id);
  try {
    localStorage.setItem(KEY, JSON.stringify([place, ...others].slice(0, MAX_PLACES)));
  } catch {
    // Private mode or storage full: the game just opens at its start next time.
  }
}

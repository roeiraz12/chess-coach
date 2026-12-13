/**
 * The last game opened on this device: the "Analysis" tab shows it.
 * Per device and not synced, like the analysis queue, so localStorage is enough.
 */
const KEY = 'chess-coach:last-game';

export function rememberLastGame(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Private mode or storage full: the tab just shows its empty state.
  }
}

export function lastGameId(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

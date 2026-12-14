/**
 * "Delete all data" (Settings): games, analyses, the queue, the profile and this app's
 * localStorage keys, on this device only.
 *
 * Other open windows of the app are told first (a localStorage key), and they reload: a window
 * that is analysing must not write an analysis back after the tables were emptied.
 */
import { db, type ChessCoachDb } from '../../db/db';

const PREFIX = 'chess-coach:';
export const RESET_KEY = `${PREFIX}reset`;

/** Empties every table and removes the app's keys. Does not reload: the caller does. */
export async function clearAllData(
  options: { database?: ChessCoachDb; beforeClear?: () => Promise<void> } = {},
): Promise<void> {
  const database = options.database ?? db;
  // Tell the other windows before anything else (the storage event fires only there).
  localStorage.setItem(RESET_KEY, String(Date.now()));
  await options.beforeClear?.();
  await database.transaction('rw', database.tables, async () => {
    await Promise.all(database.tables.map((table) => table.clear()));
  });
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX) || key.startsWith('lab.')) localStorage.removeItem(key);
  }
}

/** In every window: reload when another window deleted all data. Returns the unsubscribe. */
export function reloadOnReset(reload: () => void = () => location.reload()): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === RESET_KEY && e.newValue) reload();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/**
 * Ask the browser to keep our storage when the device runs low on space (spec 15.1).
 * Without it, the browser may delete the whole library on its own. Asked after every import and
 * transfer load until it is granted: by then the user has something worth keeping, and Chrome,
 * which decides without asking the user, says yes more readily to an installed or often-used site.
 */
export type PersistResult = 'granted' | 'denied' | 'unsupported';

export async function requestPersistentStorage(
  storage: Pick<StorageManager, 'persist' | 'persisted'> | undefined = navigator.storage,
): Promise<PersistResult> {
  if (!storage?.persist) return 'unsupported';
  try {
    if (await storage.persisted()) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}

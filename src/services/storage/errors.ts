/**
 * Did a save fail because the device is out of space? Dexie wraps the browser's
 * QuotaExceededError: in `inner` (an aborted transaction) or in `failures` (a bulk write).
 */
export function isStorageFull(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e instanceof Object && depth < 5; depth++) {
    const { name, inner, failures } = e as { name?: string; inner?: unknown; failures?: unknown[] };
    if (name === 'QuotaExceededError') return true;
    e = inner ?? failures?.[0];
  }
  return false;
}

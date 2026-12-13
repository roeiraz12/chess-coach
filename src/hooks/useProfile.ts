import { useLiveQuery } from 'dexie-react-hooks';
import { getProfile } from '../db/db';
import type { LocalProfile } from '../model/types';

/** The saved settings; undefined for a moment while IndexedDB is read. Updates on every change. */
export function useProfile(): LocalProfile | undefined {
  return useLiveQuery(() => getProfile(), []);
}

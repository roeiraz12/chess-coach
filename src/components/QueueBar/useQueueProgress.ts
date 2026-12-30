import { useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { queueCounts, queueStore } from '../../services/analysis/queue';

/** Progress of the background analysis: counts, percent, a spinner, and stop / resume. */
export function useQueueProgress() {
  const counts = useLiveQuery(() => queueCounts(), []);
  const { paused, trouble } = useSyncExternalStore(queueStore.subscribe, queueStore.get);
  const pct = counts?.total ? Math.floor((100 * counts.done) / counts.total) : 0;
  return { counts, paused, trouble, pct, active: !!counts && counts.pending > 0 };
}

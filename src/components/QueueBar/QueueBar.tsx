import { useEffect, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useLocation } from 'react-router';
import { queueCounts, queueRunner, queueStore } from '../../services/analysis/queue';
import { t } from '../../i18n/t';
import styles from './QueueBar.module.css';

const HEIGHT = '32px';

/**
 * A thin bar above the bottom navigation, on every screen, while the queue has work:
 * "analysing in the background · 12 of 74". The whole bar is the stop / resume button.
 * It sets --queue-height, so pages leave room for it.
 * Not on the game screen: the level row there shows the progress, and the board keeps its size.
 */
export function QueueBar() {
  const counts = useLiveQuery(() => queueCounts(), []);
  const { paused } = useSyncExternalStore(queueStore.subscribe, queueStore.get);
  const onGame = useLocation().pathname.startsWith('/game/');
  const visible = !!counts && counts.pending > 0 && !onGame;

  useEffect(() => {
    document.documentElement.style.setProperty('--queue-height', visible ? HEIGHT : '0px');
  }, [visible]);

  if (!visible) return null;
  const pct = counts.total ? (100 * counts.done) / counts.total : 0;
  return (
    <button
      type="button"
      className={styles.bar}
      onClick={() => (paused ? queueRunner().resume() : queueRunner().pause())}
    >
      <span className={styles.fill} style={{ inlineSize: `${pct}%` }} aria-hidden="true" />
      <span className={styles.text}>
        {t(paused ? 'queue.paused' : 'queue.running', {
          done: counts.done,
          total: counts.total,
        })}
      </span>
      <span className={styles.action}>{t(paused ? 'queue.resume' : 'queue.stop')}</span>
    </button>
  );
}

import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { queueRunner } from '../../services/analysis/queue';
import { useQueueProgress } from './useQueueProgress';
import { t } from '../../i18n/t';
import { Spinner } from './Spinner';
import styles from './QueueBar.module.css';

const HEIGHT = '44px';

/** One line: spinner, "analysing in the background · 12 of 74 · 16%", and a stop / resume button. */
export function QueueStatus({ className }: { className?: string }) {
  const { counts, paused, pct } = useQueueProgress();
  if (!counts) return null;
  return (
    <div className={`${styles.status} ${className ?? ''}`}>
      <span className={styles.fill} style={{ inlineSize: `${pct}%` }} aria-hidden="true" />
      <Spinner still={paused} />
      <span className={styles.text}>
        {t(paused ? 'queue.paused' : 'queue.running', {
          done: counts.done,
          total: counts.total,
          pct,
        })}
      </span>
      <button
        type="button"
        className={styles.action}
        onClick={() => (paused ? queueRunner().resume() : queueRunner().pause())}
      >
        {t(paused ? 'queue.resume' : 'queue.stop')}
      </button>
    </div>
  );
}

/**
 * A bar above the bottom navigation, on every screen, while the queue has work.
 * It sets --queue-height, so pages leave room for it.
 * Not on the game screen: the level row there shows the progress, and the board keeps its size.
 */
export function QueueBar() {
  const { active } = useQueueProgress();
  const onGame = useLocation().pathname.startsWith('/game/');
  const visible = active && !onGame;

  useEffect(() => {
    document.documentElement.style.setProperty('--queue-height', visible ? HEIGHT : '0px');
  }, [visible]);

  if (!visible) return null;
  return <QueueStatus className={styles.bar} />;
}

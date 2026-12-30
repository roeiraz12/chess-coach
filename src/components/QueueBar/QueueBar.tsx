import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { queueRunner } from '../../services/analysis/queue';
import { useQueueProgress } from './useQueueProgress';
import { t } from '../../i18n/t';
import { Spinner } from './Spinner';
import styles from './QueueBar.module.css';

/** The button (48px, a full touch target) and the bar's border. */
const HEIGHT = '49px';

/** One line: spinner, "analysing in the background · 12 of 74 · 16%", and a stop / resume button. */
export function QueueStatus({ className }: { className?: string }) {
  const { counts, paused, trouble, pct } = useQueueProgress();
  if (!counts) return null;
  // Stopped wins: after a stop nothing is tried, so there is no trouble to tell of.
  const still = paused || trouble;
  const text = paused ? 'queue.paused' : trouble ? 'queue.trouble' : 'queue.running';
  const action = paused ? 'queue.resume' : trouble ? 'queue.retry' : 'queue.stop';
  return (
    <div className={`${styles.status} ${className ?? ''}`}>
      <span className={styles.fill} style={{ inlineSize: `${pct}%` }} aria-hidden="true" />
      <Spinner still={still} />
      <span className={styles.text}>
        {t(text, {
          done: counts.done,
          total: counts.total,
          pct,
        })}
      </span>
      <button
        type="button"
        className={styles.action}
        onClick={() => (still ? queueRunner().resume() : queueRunner().pause())}
      >
        {t(action)}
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

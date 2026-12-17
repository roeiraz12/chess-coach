import { t } from '../../i18n/t';
import styles from './GraphEnds.module.css';

/**
 * "start" and "end" under a graph that runs left to right, like the board (owner's feedback:
 * mark which side the game starts on). Used by the eval graph and the time chart.
 */
export function GraphEnds() {
  return (
    <div className={styles.ends} dir="ltr" aria-hidden="true">
      <span>{t('graph.start')}</span>
      <span>{t('graph.end')}</span>
    </div>
  );
}

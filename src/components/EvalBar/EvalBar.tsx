import { t } from '../../i18n/t';
import styles from './EvalBar.module.css';

/**
 * Vertical evaluation bar beside the board. The white part grows with White's win%, from the
 * user's side of the board (white at the bottom when the user plays White). Grey while unknown.
 */
export function EvalBar({
  winPct,
  orientation,
}: {
  winPct: number | undefined;
  orientation: 'white' | 'black';
}) {
  const white = winPct ?? 50;
  return (
    <div
      className={`${styles.bar} ${winPct === undefined ? styles.unknown : ''}`}
      role="meter"
      aria-label={t('analysis.evalBar')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      data-orientation={orientation}
    >
      <div className={styles.white} style={{ blockSize: `${white}%` }} />
    </div>
  );
}

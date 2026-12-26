import type { Eval } from '../../model/types';
import { t } from '../../i18n/t';
import styles from './EvalBar.module.css';

/** The number on the bar, without a sign: the side it sits on says who is better. */
function barLabel(ev: Eval): string {
  if (ev.kind === 'mate') return ev.value === 0 ? '#' : `M${Math.abs(ev.value)}`;
  return (Math.abs(ev.value) / 100).toFixed(1);
}

/**
 * Vertical evaluation bar beside the board. The white part grows with White's win%, from the
 * user's side of the board (white at the bottom when the user plays White). Grey while unknown.
 * A line marks the middle (equal), and the eval is written at the end of the side that is
 * better (owner's ask: the thin bar did not read as an eval bar).
 */
export function EvalBar({
  winPct,
  orientation,
  ev,
}: {
  winPct: number | undefined;
  orientation: 'white' | 'black';
  ev?: Eval;
}) {
  const white = winPct ?? 50;
  const whiteAhead = white >= 50;
  return (
    <div
      className={`${styles.bar} ${winPct === undefined ? styles.unknown : ''}`}
      role="meter"
      aria-label={t('analysis.evalBar')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(white)}
      aria-valuetext={ev ? barLabel(ev) : undefined}
      data-orientation={orientation}
    >
      <div className={styles.white} style={{ blockSize: `${white}%` }} />
      <span className={styles.middle} aria-hidden="true" />
      {ev && winPct !== undefined && (
        <span
          className={styles.label}
          data-side={whiteAhead ? 'white' : 'black'}
          data-at={(whiteAhead ? 'white' : 'black') === orientation ? 'bottom' : 'top'}
          aria-hidden="true"
        >
          {barLabel(ev)}
        </span>
      )}
    </div>
  );
}

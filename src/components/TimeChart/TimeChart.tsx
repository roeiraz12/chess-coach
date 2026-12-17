import { useRef } from 'react';
import type { MoveAnalysis } from '../../model/types';
import { t } from '../../i18n/t';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { badgeOf } from '../GradeBadge/badges';
import styles from './TimeChart.module.css';

const ERRORS = new Set(['inaccuracy', 'mistake', 'blunder']);

/**
 * Time per move of the user's (spec 6.5, A3.2; owner's choice: bars). A bar's height is the time
 * the move took. Moves made in time pressure are amber; a mistake made in time pressure also
 * carries its badge. Time runs left to right, like the eval graph. Tap or drag to jump to a move.
 */
export function TimeChart({
  moves,
  onSelect,
}: {
  /** The user's moves that have a time, in game order. */
  moves: MoveAnalysis[];
  onSelect: (ply: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const max = Math.max(1, ...moves.map((m) => m.timeSpentMs ?? 0));
  const pressured = moves.filter(
    (m) => m.underTimePressure && m.classification && ERRORS.has(m.classification),
  ).length;

  function select(clientX: number) {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || moves.length === 0) return;
    const i = Math.floor(((clientX - rect.left) / rect.width) * moves.length);
    const move = moves[Math.min(moves.length - 1, Math.max(0, i))];
    if (move) onSelect(move.ply);
  }

  return (
    <div className={styles.wrap}>
      <div
        ref={box}
        className={styles.chart}
        dir="ltr"
        role="img"
        aria-label={t('time.chart')}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          select(e.clientX);
        }}
        onPointerMove={(e) => {
          if (dragging.current) select(e.clientX);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        {moves.map((m) => {
          const error = m.underTimePressure && m.classification && ERRORS.has(m.classification);
          const kind = error ? badgeOf(m) : undefined;
          return (
            <div key={m.ply} className={styles.slot} data-ply={m.ply}>
              {kind && <GradeBadge kind={kind} />}
              <div
                className={styles.bar}
                data-pressure={m.underTimePressure === true}
                style={{ blockSize: `${Math.max(2, (100 * (m.timeSpentMs ?? 0)) / max)}%` }}
              />
            </div>
          );
        })}
      </div>
      <p className={styles.legend}>
        <span className={styles.swatch} aria-hidden="true" />
        {t('time.legend')}
        {pressured === 1 && ` · ${t('time.error1')}`}
        {pressured > 1 && ` · ${t('time.errors', { count: pressured })}`}
      </p>
    </div>
  );
}

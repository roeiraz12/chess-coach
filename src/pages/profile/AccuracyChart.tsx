import { t } from '../../i18n/t';
import styles from './ProfileDetails.module.css';

const W = 300;
const H = 80;
const PAD = 8;

/**
 * The user's accuracy, game after game, oldest on the left like any chart (the page is RTL, the
 * time axis is not). Hand-written SVG: no chart library. The scale fits the values shown.
 */
export function AccuracyChart({ values }: { values: number[] }) {
  const lo = Math.max(0, Math.floor(Math.min(...values) / 10) * 10 - 5);
  const hi = Math.min(100, Math.ceil(Math.max(...values) / 10) * 10 + 5);
  const x = (i: number) => PAD + (i / (values.length - 1)) * (W - 2 * PAD);
  const y = (v: number) => PAD + ((hi - v) / (hi - lo || 1)) * (H - 2 * PAD);
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const average = values.reduce((a, b) => a + b, 0) / values.length;
  const label = t('profile.accuracyChart', {
    n: values.length,
    avg: Math.round(average),
    last: Math.round(values.at(-1)!),
  });
  return (
    <figure className={styles.chart}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>
        <line x1={PAD} x2={W - PAD} y1={y(average)} y2={y(average)} className={styles.avg} />
        <polyline points={points} className={styles.line} />
        {values.length <= 30 &&
          values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} className={styles.dot} />)}
      </svg>
      <figcaption className={styles.muted}>{label}</figcaption>
    </figure>
  );
}

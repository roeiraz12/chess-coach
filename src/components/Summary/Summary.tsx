import { useState } from 'react';
import type { Color, GameAnalysis } from '../../model/types';
import { t } from '../../i18n/t';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL } from '../GradeBadge/badges';
import { sideSummary, SUMMARY_KINDS } from './sides';
import styles from './Summary.module.css';

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');

/**
 * The game's summary (A3): accuracy and how many moves of each grade. The user's side first,
 * the opponent's one tap away. A tap outside the card, or on "close", closes it.
 * Without a known user color, the sides are named White and Black.
 */
export function Summary({
  analysis,
  userColor,
  startColor,
  onClose,
}: {
  analysis: GameAnalysis;
  userColor: Color | null;
  startColor: Color;
  onClose: () => void;
}) {
  const first = userColor ?? 'white';
  const [side, setSide] = useState<Color>(first);
  const summary = sideSummary(analysis, side, startColor);
  const name = (c: Color) =>
    userColor ? t(c === userColor ? 'summary.me' : 'summary.opponent') : t(`summary.${c}`);

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div
        className={styles.card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="summary-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="summary-title" className={styles.title}>
          {t('summary.title')}
        </h2>
        <div className={styles.sides} role="group">
          {[first, other(first)].map((c) => (
            <button
              key={c}
              type="button"
              className={styles.side}
              aria-pressed={c === side}
              onClick={() => setSide(c)}
            >
              {name(c)}
            </button>
          ))}
        </div>
        <p className={styles.accuracy}>
          <span className={styles.accuracyValue}>
            {summary.accuracy === undefined ? '–' : summary.accuracy.toFixed(1)}
          </span>
          <span>{t('summary.accuracy')}</span>
        </p>
        <ul className={styles.grid} aria-label={name(side)}>
          {SUMMARY_KINDS.map((kind) => (
            <li key={kind} className={styles.cell} data-zero={summary.counts[kind] === 0}>
              <GradeBadge kind={kind} />
              <span className={styles.count}>{summary.counts[kind]}</span>
              <span className={styles.name}>{t(BADGE_LABEL[kind])}</span>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.close} onClick={onClose}>
          {t('summary.close')}
        </button>
      </div>
    </div>
  );
}

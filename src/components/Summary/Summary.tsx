import type { Color, GameAnalysis } from '../../model/types';
import { t } from '../../i18n/t';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL } from '../GradeBadge/badges';
import { keyRows, sideSummary } from './sides';
import styles from './Summary.module.css';

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const accuracyText = (a: number | undefined) => (a === undefined ? '–' : a.toFixed(1));

/**
 * The game's summary (A3), as a scoreboard: the user against the opponent, side by side.
 * Accuracy, best moves, and a missed win or a blunder only when there was one (owner's choice).
 * A tap outside the card, or on "close", closes it. Without a known user color: White, Black.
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
  const me = userColor ?? 'white';
  const mine = sideSummary(analysis, me, startColor);
  const theirs = sideSummary(analysis, other(me), startColor);
  const name = (c: Color) =>
    userColor
      ? t(c === userColor ? 'gameSummary.me' : 'gameSummary.opponent')
      : t(`gameSummary.${c}`);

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
          {t('gameSummary.title')}
        </h2>
        <table className={styles.board}>
          <thead>
            <tr>
              <th scope="col">{name(me)}</th>
              <td />
              <th scope="col">{name(other(me))}</th>
            </tr>
          </thead>
          <tbody>
            <tr className={styles.accuracy}>
              <td>{accuracyText(mine.accuracy)}</td>
              <th scope="row">{t('gameSummary.accuracy')}</th>
              <td>{accuracyText(theirs.accuracy)}</td>
            </tr>
            {keyRows(mine, theirs).map((row) => (
              <tr key={row.kind}>
                <td>{row.mine}</td>
                <th scope="row">
                  <GradeBadge kind={row.kind} />
                  <span className={styles.kind}>{t(BADGE_LABEL[row.kind])}</span>
                </th>
                <td>{row.theirs}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" className={styles.close} onClick={onClose}>
          {t('gameSummary.close')}
        </button>
      </div>
    </div>
  );
}

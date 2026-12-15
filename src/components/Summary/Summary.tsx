import type { Color, GameAnalysis } from '../../model/types';
import { t } from '../../i18n/t';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL } from '../GradeBadge/badges';
import { keyRows, otherRows, sideSummary, type SummaryRow } from './sides';
import { useLockPageScroll } from '../useLockPageScroll';
import styles from './Summary.module.css';

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const accuracyText = (a: number | undefined) => (a === undefined ? '–' : a.toFixed(1));

/**
 * The game's summary (A3), as a scoreboard: the user against the opponent, side by side.
 * First what matters: accuracy, best moves, and an only move, a missed win or a blunder when
 * there was one. Under them, by scrolling, every other grade either side played (owner's choice).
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
  useLockPageScroll();
  const me = userColor ?? 'white';
  const mine = sideSummary(analysis, me, startColor);
  const theirs = sideSummary(analysis, other(me), startColor);
  const more = otherRows(mine, theirs);
  const gradeRow = (row: SummaryRow) => (
    <tr key={row.kind}>
      <td>{row.mine}</td>
      <th scope="row">
        <GradeBadge kind={row.kind} />
        <span className={styles.kind}>{t(BADGE_LABEL[row.kind])}</span>
      </th>
      <td>{row.theirs}</td>
    </tr>
  );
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
            {keyRows(mine, theirs).map(gradeRow)}
          </tbody>
          {more.length > 0 && (
            <tbody className={styles.more}>
              <tr>
                <th scope="colgroup" colSpan={3}>
                  {t('gameSummary.allGrades')}
                </th>
              </tr>
              {more.map(gradeRow)}
            </tbody>
          )}
        </table>
        <button type="button" className={styles.close} onClick={onClose}>
          {t('gameSummary.close')}
        </button>
      </div>
    </div>
  );
}

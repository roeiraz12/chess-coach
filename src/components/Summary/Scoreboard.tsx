import type { Color, GameAnalysis } from '../../model/types';
import { t } from '../../i18n/t';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL } from '../GradeBadge/badges';
import { keyRows, otherRows, sideSummary, type SummaryRow } from './sides';
import styles from './Scoreboard.module.css';

const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const accuracyText = (a: number | undefined) => (a === undefined ? '–' : a.toFixed(1));

/**
 * The user against the opponent, side by side (A3): accuracy, best moves, and an only move,
 * a missed win or a blunder when there was one; under them every other grade either side
 * played (owner's choice). In the summary window and in the "summary" tab.
 * Without a known user color the sides are White and Black.
 */
export function Scoreboard({
  analysis,
  userColor,
  startColor,
}: {
  analysis: GameAnalysis;
  userColor: Color | null;
  startColor: Color;
}) {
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
  );
}

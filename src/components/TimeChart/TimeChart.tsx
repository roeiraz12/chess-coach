import { useRef, useState } from 'react';
import type { MoveAnalysis } from '../../model/types';
import { clockText } from '../../services/pgn/notation';
import { t } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL, badgeOf } from '../GradeBadge/badges';
import { GraphEnds } from '../GraphEnds/GraphEnds';
import styles from './TimeChart.module.css';

const ERRORS = new Set(['inaccuracy', 'mistake', 'blunder']);

/**
 * Time per move of the user's (spec 6.5, A3.2; owner's choice: bars). A bar's height is the time
 * the move took. Moves made in time pressure are amber; a mistake made in time pressure also
 * carries its badge. Time runs left to right, like the eval graph.
 *
 * A rushed mistake (⚡) and a long think that still went wrong (⏳) are red (TIME_MARKS).
 * The ⓘ by the title explains the colors and how they are computed.
 *
 * A tap selects a bar (owner's feedback: jumping at once gave no sign the tap was taken): it is
 * highlighted, and a line under the chart says the move, its time and its grade, with "to the
 * move". A second tap on the selected bar goes there too. Drag to move the selection.
 */
const MARK_ICON = { rushed: '⚡', long: '⏳' } as const;

export function TimeChart({
  titleId,
  moves,
  labelOf,
  onJump,
}: {
  /** The id of the chart's title, for the section around it. */
  titleId: string;
  /** The user's moves that have a time, in game order. */
  moves: MoveAnalysis[];
  /** "12... Nf3" for a ply. */
  labelOf: (ply: number) => string;
  onJump: (ply: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [help, setHelp] = useState(false);
  const rushed = moves.filter((m) => m.timeMark === 'rushed').length;
  const long = moves.filter((m) => m.timeMark === 'long').length;
  const max = Math.max(1, ...moves.map((m) => m.timeSpentMs ?? 0));
  const pressured = moves.filter(
    (m) => m.underTimePressure && m.classification && ERRORS.has(m.classification),
  ).length;
  const chosen = moves.find((m) => m.ply === selected);
  const chosenKind = badgeOf(chosen);

  function plyAt(clientX: number): number | undefined {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || moves.length === 0) return undefined;
    const i = Math.floor(((clientX - rect.left) / rect.width) * moves.length);
    return moves[Math.min(moves.length - 1, Math.max(0, i))]?.ply;
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.head}>
        <h3 id={titleId} className={styles.title}>
          {t('summaryTab.time')}
        </h3>
        <button
          type="button"
          className={styles.info}
          aria-expanded={help}
          aria-controls={`${titleId}-help`}
          aria-label={t('time.help')}
          onClick={() => setHelp((h) => !h)}
        >
          i
        </button>
      </div>
      {help && (
        <div id={`${titleId}-help`} className={styles.help}>
          <p>{t('time.helpHeight')}</p>
          <p>
            <span className={styles.swatch} data-kind="normal" aria-hidden="true" />
            {t('time.helpNormal')}
          </p>
          <p>
            <span className={styles.swatch} data-kind="pressure" aria-hidden="true" />
            {t('time.helpPressure')}
          </p>
          <p>
            <span className={styles.swatch} data-kind="mark" aria-hidden="true" />
            {t('time.helpRushed')}
          </p>
          <p>
            <span className={styles.swatch} data-kind="mark" aria-hidden="true" />
            {t('time.helpLong')}
          </p>
          <p>{t('time.helpTap')}</p>
        </div>
      )}
      <div
        ref={box}
        className={styles.chart}
        dir="ltr"
        role="img"
        aria-label={t('time.chart')}
        onPointerDown={(e) => {
          const ply = plyAt(e.clientX);
          if (ply === undefined) return;
          if (ply === selected) {
            onJump(ply);
            return;
          }
          dragging.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setSelected(ply);
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          const ply = plyAt(e.clientX);
          if (ply !== undefined) setSelected(ply);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        {moves.map((m) => {
          const error = m.underTimePressure && m.classification && ERRORS.has(m.classification);
          const kind = error ? badgeOf(m) : undefined;
          return (
            <div
              key={m.ply}
              className={styles.slot}
              data-ply={m.ply}
              aria-current={m.ply === selected}
            >
              {kind && <GradeBadge kind={kind} />}
              {!kind && m.timeMark && <span className={styles.icon}>{MARK_ICON[m.timeMark]}</span>}
              <div
                className={styles.bar}
                data-pressure={m.underTimePressure === true}
                data-mark={m.timeMark}
                style={{ blockSize: `${Math.max(2, (100 * (m.timeSpentMs ?? 0)) / max)}%` }}
              />
            </div>
          );
        })}
      </div>
      <GraphEnds />
      {chosen ? (
        <div className={styles.chosen} role="status">
          <span className={styles.chosenText}>
            <ChessToken>{labelOf(chosen.ply)}</ChessToken>
            {' · '}
            <ChessToken>{clockText(chosen.timeSpentMs ?? 0)}</ChessToken>
            {chosenKind && (
              <>
                {' · '}
                <GradeBadge kind={chosenKind} />
                {t(BADGE_LABEL[chosenKind])}
              </>
            )}
            {chosen.timeMark &&
              ` · ${MARK_ICON[chosen.timeMark]} ${t(`time.mark.${chosen.timeMark}`)}`}
          </span>
          <button type="button" className={styles.go} onClick={() => onJump(chosen.ply)}>
            {t('time.toMove')}
          </button>
        </div>
      ) : (
        <p className={styles.legend}>
          <span className={styles.swatch} aria-hidden="true" />
          {t('time.legend')}
          {pressured === 1 && ` · ${t('time.error1')}`}
          {pressured > 1 && ` · ${t('time.errors', { count: pressured })}`}
          {rushed > 0 && ` · ${MARK_ICON.rushed} ${rushed}`}
          {long > 0 && ` · ${MARK_ICON.long} ${long}`}
          {' · '}
          {t('time.tapHint')}
        </p>
      )}
    </div>
  );
}

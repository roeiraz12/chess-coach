import { t } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL, type BadgeKind } from '../GradeBadge/badges';
import controls from '../controls.module.css';
import styles from './BetterCard.module.css';

export interface BetterMove {
  /** The user's mistake: its grade, the move and the eval after it. */
  grade: BadgeKind;
  played: string;
  playedEval: string;
  /** The engine's move in the same position, and the eval with it. */
  best: string;
  bestEval: string;
}

/**
 * "What was better?" on the user's own mistake (A3, owner's feedback: one tap must not play
 * a whole line at once, or nothing is learned).
 *
 * - offer: standing on the mistake. Says what it was, and offers the better move.
 * - show: back at the position before the mistake. Compares the two moves (the board shows
 *   the played move grey and the better one blue), and plays the engine's line one move per
 *   tap: "next move (k of n)".
 */
export function BetterCard(
  props: BetterMove &
    (
      | { mode: 'offer'; onShow: () => void }
      | { mode: 'show'; shown: number; total: number; onNext: () => void; onBack: () => void }
    ),
) {
  const playedLine = (
    <span className={styles.line}>
      <GradeBadge kind={props.grade} />
      {t(BADGE_LABEL[props.grade])} · {t('better.played')}{' '}
      <ChessToken>{`${props.played} (${props.playedEval})`}</ChessToken>
    </span>
  );

  if (props.mode === 'offer') {
    return (
      <section className={styles.card} aria-label={t('better.title')}>
        {playedLine}
        <button type="button" className={controls.primary} onClick={props.onShow}>
          {t('better.show')}
        </button>
      </section>
    );
  }

  const atEnd = props.shown >= props.total;
  return (
    <section className={styles.card} aria-label={t('better.title')}>
      <span className={`${styles.line} ${styles.best}`}>
        <GradeBadge kind="best" />
        {t('better.best')} <ChessToken>{`${props.best} (${props.bestEval})`}</ChessToken>
      </span>
      {playedLine}
      <div className={controls.row}>
        <button type="button" className={controls.primary} disabled={atEnd} onClick={props.onNext}>
          {atEnd
            ? t('better.end')
            : t('better.next', { done: props.shown + 1, total: props.total })}
        </button>
        <button type="button" className={controls.secondary} onClick={props.onBack}>
          {t('better.back')}
        </button>
      </div>
    </section>
  );
}

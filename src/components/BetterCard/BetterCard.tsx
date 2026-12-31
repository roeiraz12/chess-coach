import type { ReactNode } from 'react';
import type { Line } from '../../services/explain/explain';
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
  playedEval?: string;
  /** The engine's move in the same position, and the eval with it (when it is known). */
  best: string;
  bestEval?: string;
}

const withEval = (move: string, ev: string | undefined) => (ev ? `${move} (${ev})` : move);

const HINT_LABEL = ['better.hint1', 'better.hint2', 'better.hint3'] as const;

/** A line of text with chess tokens left to right (lesson 3). */
function Sentence({ line }: { line: Line }) {
  return (
    <>
      {line.map((part, i) =>
        typeof part === 'string' ? (
          <span key={i}>{part}</span>
        ) : (
          <ChessToken key={i}>{part.token}</ChessToken>
        ),
      )}
    </>
  );
}

/**
 * "Find a better move" on the user's own mistake (spec 4.3, A4.2), in the position before it.
 * The mistake stays visible (lesson 4: a red arrow on the board); the answer is hidden until a
 * try finds it or the user asks for it (🔑).
 *
 * - offer (the game's analysis): what the mistake was; another move may be played on the board
 *   right there and is graded live (owner's ask: no separate training mode there).
 * - trying: what to do, the hints taken so far, and the last try's word; hint / 🔑.
 * - done: found (with or without hints) or shown; the better move against the played one,
 *   the engine's line one move per tap, try again; at the line's end, back to the analysis.
 * The way out at any time is the training bar above the board (GamePage).
 */
export function BetterCard(
  props: BetterMove &
    (
      | {
          mode: 'offer';
          /** The user's own move played instead of the mistake, and how it went. */
          tried?: { move: string; verdict: 'correct' | 'wrong' | 'checking' };
        }
      | {
          mode: 'trying';
          hints: Line[];
          message?: 'played' | 'wrong' | 'checking' | 'failed';
          onHint: () => void;
          onReveal: () => void;
        }
      | {
          mode: 'done';
          result: 'solved' | 'hinted' | 'revealed';
          shown: number;
          total: number;
          onNext: () => void;
          onRetry: () => void;
          onBack: () => void;
          /** The line-end button's text: back to the analysis, or the next exercise (A4.3). */
          backLabel?: string;
          /** One more button at the row's end, e.g. "to the game" in the daily review. */
          extra?: ReactNode;
        }
    ),
) {
  // In the exercise no grade word ("missed win"...): it is not always right (owner's ask).
  const playedLine = (
    <span className={styles.line}>
      {props.mode === 'offer' && (
        <>
          <GradeBadge kind={props.grade} />
          {t(BADGE_LABEL[props.grade])} ·{' '}
        </>
      )}
      {t('better.played')} <ChessToken>{withEval(props.played, props.playedEval)}</ChessToken>
    </span>
  );

  if (props.mode === 'offer') {
    return (
      <section className={styles.card} aria-label={t('better.title')}>
        {/* A good try replaces the mistake's line (owner's ask); a bad one leaves it. */}
        {props.tried?.verdict === 'correct' ? (
          <p className={`${styles.line} ${styles.result}`} data-result="solved" role="status">
            {t('better.result.solved')} <ChessToken>{props.tried.move}</ChessToken>
          </p>
        ) : (
          playedLine
        )}
        {props.tried?.verdict === 'wrong' || props.tried?.verdict === 'checking' ? (
          <p
            className={`${styles.line} ${styles.message}`}
            data-kind={props.tried.verdict}
            role="status"
          >
            {t(props.tried.verdict === 'wrong' ? 'better.tryAgain' : 'better.message.checking')}
          </p>
        ) : (
          props.tried === undefined && <p className={styles.tryHere}>{t('better.tryHere')}</p>
        )}
      </section>
    );
  }

  if (props.mode === 'trying') {
    return (
      <section className={styles.card} aria-label={t('better.title')}>
        {/* The last try's word takes the prompt's place: one line, nothing jumps (owner's ask). */}
        <p
          className={`${styles.line} ${styles.best} ${styles.message}`}
          data-kind={props.message}
          role="status"
        >
          {props.message ? t(`better.message.${props.message}`) : t('better.prompt')}
        </p>
        {playedLine}
        {props.hints.map((hint, i) => (
          <p key={i} className={styles.hint}>
            <span className={styles.hintIcon} aria-hidden="true">
              💡
            </span>
            {/* One flex item: the row's gap must not split the sentence's parts. */}
            <span>
              <Sentence line={hint} />
            </span>
          </p>
        ))}
        <div className={controls.row}>
          <button
            type="button"
            className={controls.secondary}
            disabled={props.hints.length >= 3}
            onClick={props.onHint}
          >
            {t(HINT_LABEL[Math.min(props.hints.length, 2)]!)}
          </button>
          <button type="button" className={controls.secondary} onClick={props.onReveal}>
            {t('better.reveal')}
          </button>
        </div>
      </section>
    );
  }

  const atEnd = props.shown >= props.total;
  return (
    <section className={styles.card} aria-label={t('better.title')}>
      <span className={styles.result} data-result={props.result} role="status">
        {t(`better.result.${props.result}`)}
      </span>
      <span className={`${styles.line} ${styles.best}`}>
        <GradeBadge kind="best" />
        {t('better.best')} <ChessToken>{withEval(props.best, props.bestEval)}</ChessToken>
      </span>
      {playedLine}
      <div className={controls.row}>
        {atEnd ? (
          <button type="button" className={controls.primary} onClick={props.onBack}>
            {props.backLabel ?? t('better.back')}
          </button>
        ) : (
          <button type="button" className={controls.primary} onClick={props.onNext}>
            {t('better.next', { done: props.shown + 1, total: props.total })}
          </button>
        )}
        <button type="button" className={controls.secondary} onClick={props.onRetry}>
          {t('better.retry')}
        </button>
        {props.extra}
      </div>
    </section>
  );
}

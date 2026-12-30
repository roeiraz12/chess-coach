import type { AnalysisProfile } from '../../model/types';
import { LEVEL_ORDER } from '../../services/engine/config';
import type { RunState } from '../../pages/game/useGameAnalysis';
import { t, type StringKey } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import styles from './LevelRow.module.css';

/**
 * The analysis level row under the board (lesson 15), right to left (owner's feedback, A3.1):
 * deeper ▲ · level and eval (or progress) · simpler ▼. An arrow is off at the end of the scale.
 * The middle is a button: it stops a running analysis and resumes a stopped one. Once the game
 * is analysed it shows the eval and opens the game's summary again (A3).
 */
export function LevelRow({
  level,
  onLevel,
  evalLabel,
  run,
  onStop,
  onResume,
  onSummary,
}: {
  /** undefined for a moment, until the settings are read. */
  level: AnalysisProfile | undefined;
  onLevel: (level: AnalysisProfile) => void;
  evalLabel: string | undefined;
  run: RunState;
  onStop: () => void;
  onResume: () => void;
  onSummary?: () => void;
}) {
  const i = level ? LEVEL_ORDER.indexOf(level) : undefined;
  const simpler = i === undefined ? undefined : LEVEL_ORDER[i - 1];
  const deeper = i === undefined ? undefined : LEVEL_ORDER[i + 1];
  const progress = run.kind === 'running' ? run.progress : null;

  let status: React.ReactNode;
  let action: (() => void) | undefined;
  if (run.kind === 'running') {
    status = progress
      ? t('analysis.progress', { done: progress.done, total: progress.total })
      : t('analysis.starting');
    action = onStop;
  } else if (run.kind === 'stopped') {
    status = t('analysis.resume');
    action = onResume;
  } else if (run.kind === 'failed') {
    status = t('analysis.retry');
    action = onResume;
  } else if (run.kind === 'unsupported') {
    status = t('analysis.unsupported');
  } else if (onSummary) {
    status = (
      <>
        {evalLabel && <ChessToken>{evalLabel}</ChessToken>}
        {evalLabel && ' · '}
        {t('analysis.summary')}
      </>
    );
    action = onSummary;
  } else {
    status = evalLabel ? <ChessToken>{evalLabel}</ChessToken> : '';
  }

  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.arrow}
        disabled={!deeper || run.kind === 'unsupported'}
        onClick={() => deeper && onLevel(deeper)}
      >
        <span aria-hidden="true">▲</span>
        <span className={styles.label}>{t('analysis.deeper')}</span>
      </button>
      <button type="button" className={styles.middle} disabled={!action} onClick={action}>
        <span className={styles.level}>
          {/* A space keeps the row's height until the level is known. */}
          {level ? t('level.label', { level: t(`level.${level}` as StringKey) }) : '\u00a0'}
          {run.kind === 'running' && evalLabel && (
            <>
              {' · '}
              <ChessToken>{evalLabel}</ChessToken>
            </>
          )}
        </span>
        <span className={styles.status}>{status}</span>
        {progress && (
          <span className={styles.track} aria-hidden="true">
            <span
              className={styles.fill}
              style={{ inlineSize: `${(100 * progress.done) / progress.total}%` }}
            />
          </span>
        )}
      </button>
      <button
        type="button"
        className={styles.arrow}
        disabled={!simpler || run.kind === 'unsupported'}
        onClick={() => simpler && onLevel(simpler)}
      >
        <span aria-hidden="true">▼</span>
        <span className={styles.label}>{t('analysis.simpler')}</span>
      </button>
    </div>
  );
}

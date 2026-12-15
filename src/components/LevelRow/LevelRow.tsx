import type { AnalysisProfile } from '../../model/types';
import { LEVEL_ORDER } from '../../services/engine/config';
import type { RunState } from '../../pages/game/useGameAnalysis';
import { t, type StringKey } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import styles from './LevelRow.module.css';

/**
 * The analysis level row under the board (lesson 15):
 * ▼ simpler · level and eval (or progress) · deeper ▲. An arrow is off at the end of the scale.
 * The middle is a button: it stops a running analysis and resumes a stopped one. Once the game
 * is analysed, it opens the engine lines in the move list's place, and back (A2.3).
 */
export function LevelRow({
  level,
  onLevel,
  evalLabel,
  run,
  onStop,
  onResume,
  lines,
}: {
  level: AnalysisProfile;
  onLevel: (level: AnalysisProfile) => void;
  evalLabel: string | undefined;
  run: RunState;
  onStop: () => void;
  onResume: () => void;
  lines?: { open: boolean; onToggle: () => void };
}) {
  const i = LEVEL_ORDER.indexOf(level);
  const simpler = LEVEL_ORDER[i - 1];
  const deeper = LEVEL_ORDER[i + 1];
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
  } else if (lines) {
    status = (
      <>
        {evalLabel && <ChessToken>{evalLabel}</ChessToken>}
        {evalLabel && ' · '}
        {lines.open ? `${t('analysis.hideLines')} ▴` : `${t('analysis.lines')} ▾`}
      </>
    );
    action = lines.onToggle;
  } else {
    status = evalLabel ? <ChessToken>{evalLabel}</ChessToken> : '';
  }

  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.arrow}
        disabled={!simpler || run.kind === 'unsupported'}
        onClick={() => simpler && onLevel(simpler)}
      >
        <span aria-hidden="true">▼</span>
        <span className={styles.label}>{t('analysis.simpler')}</span>
      </button>
      <button
        type="button"
        className={styles.middle}
        disabled={!action}
        onClick={action}
        aria-expanded={run.kind === 'done' && lines ? lines.open : undefined}
      >
        <span className={styles.level}>
          {t(`level.${level}` as StringKey)}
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
        disabled={!deeper || run.kind === 'unsupported'}
        onClick={() => deeper && onLevel(deeper)}
      >
        <span aria-hidden="true">▲</span>
        <span className={styles.label}>{t('analysis.deeper')}</span>
      </button>
    </div>
  );
}

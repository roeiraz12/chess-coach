import type { Color, GameAnalysis } from '../../model/types';
import { useBackClose } from '../../hooks/useBackClose';
import { t } from '../../i18n/t';
import { useLockPageScroll } from '../useLockPageScroll';
import { Scoreboard } from './Scoreboard';
import styles from './Summary.module.css';

/**
 * The summary window (A3.1): pops up when the chosen level is done in front of the user.
 * The scoreboard, "close", and "full summary", which opens the "summary" tab (A3.2).
 * A tap outside the card closes it too, and so does the phone's Back button.
 */
export function Summary({
  analysis,
  userColor,
  startColor,
  onClose,
  onFull,
}: {
  analysis: GameAnalysis;
  userColor: Color | null;
  startColor: Color;
  onClose: () => void;
  onFull: () => void;
}) {
  useLockPageScroll();
  useBackClose(true, onClose);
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
        <Scoreboard analysis={analysis} userColor={userColor} startColor={startColor} />
        <div className={styles.buttons}>
          <button type="button" className={styles.close} onClick={onClose}>
            {t('gameSummary.close')}
          </button>
          <button type="button" className={styles.full} onClick={onFull}>
            {t('gameSummary.full')}
          </button>
        </div>
      </div>
    </div>
  );
}

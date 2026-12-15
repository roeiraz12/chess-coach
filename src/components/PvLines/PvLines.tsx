import type { EngineLine, MoveNotation } from '../../model/types';
import { evalText } from '../../services/analysis/format';
import { playLine } from '../../services/game/position';
import { displaySan } from '../../services/pgn/notation';
import type { TreeNode } from '../../services/pgn/tree';
import { t } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import styles from './PvLines.module.css';

/** How many moves of a line are written out; the rest are seen on the board. */
const SHOWN_MOVES = 8;

/** "12. e4 e5 13. ♘f3" or "12... e5 13. ♘f3": a number before White's moves and the first one. */
function lineText(from: TreeNode, ucis: string[], chess960: boolean, notation: MoveNotation) {
  return playLine(from, ucis.slice(0, SHOWN_MOVES), chess960, 'pv')
    .map((n, i) => {
      const san = displaySan(n.san, notation);
      return i === 0 || !n.moveNumber.endsWith('...') ? `${n.moveNumber} ${san}` : san;
    })
    .join(' ');
}

/**
 * Engine lines (A2.3), hidden until asked for. Each line is a button: it is played on the board
 * as a temporary variation, from its first move.
 */
export function PvLines({
  lines,
  from,
  chess960,
  notation,
  onPlay,
}: {
  lines: EngineLine[];
  from: TreeNode;
  chess960: boolean;
  notation: MoveNotation;
  onPlay: (ucis: string[]) => void;
}) {
  if (lines.length === 0) return <p className={styles.empty}>{t('analysis.noLines')}</p>;
  return (
    <ol className={styles.lines} aria-label={t('analysis.lines')}>
      {lines.map((line, i) => (
        <li key={i}>
          <button type="button" className={styles.line} onClick={() => onPlay(line.uciMoves)}>
            <span className={styles.eval}>
              <ChessToken>{evalText(line.eval)}</ChessToken>
            </span>
            <span className={styles.moves}>
              <ChessToken>{lineText(from, line.uciMoves, chess960, notation)}</ChessToken>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

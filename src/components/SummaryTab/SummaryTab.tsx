import type { Game, GameAnalysis, MoveNotation } from '../../model/types';
import type { TreeNode } from '../../services/pgn/tree';
import { moveLabel } from '../../services/pgn/notation';
import { turnOf } from '../../services/game/position';
import { t } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import { Scoreboard } from '../Summary/Scoreboard';
import styles from './SummaryTab.module.css';

/**
 * The "summary" tab beside "moves" (spec 6.5, A3.2): the scoreboard, the opening, and (next)
 * key moments, good moments and the time chart. It takes the move list's place.
 */
export function SummaryTab({
  analysis,
  game,
  line,
  notation,
}: {
  analysis: GameAnalysis;
  game: Game;
  line: TreeNode[];
  notation: MoveNotation;
}) {
  const exit = game.bookExitPly === undefined ? undefined : line[game.bookExitPly];
  return (
    <div className={styles.tab}>
      <Scoreboard
        analysis={analysis}
        userColor={game.userColor}
        startColor={turnOf(line[0]!.fen)}
      />
      {game.openingName && (
        <section className={styles.section} aria-labelledby="summary-opening">
          <h3 id="summary-opening" className={styles.heading}>
            {t('summaryTab.opening')}
          </h3>
          <p className={styles.text}>
            {game.openingName}
            {game.eco && (
              <>
                {' · '}
                <ChessToken>{game.eco}</ChessToken>
              </>
            )}
          </p>
          {exit && (
            <p className={styles.muted}>
              {t('summaryTab.bookExit')} <ChessToken>{moveLabel(exit, notation)}</ChessToken>
            </p>
          )}
        </section>
      )}
    </div>
  );
}

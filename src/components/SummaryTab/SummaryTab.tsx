import type { Game, GameAnalysis, MoveNotation } from '../../model/types';
import type { TreeNode } from '../../services/pgn/tree';
import { moveLabel } from '../../services/pgn/notation';
import { turnOf } from '../../services/game/position';
import { dropOf } from '../../services/analysis/moments';
import { t, type StringKey } from '../../i18n/t';
import { ChessToken } from '../ChessToken';
import { GradeBadge } from '../GradeBadge/GradeBadge';
import { BADGE_LABEL, badgeOf } from '../GradeBadge/badges';
import { Scoreboard } from '../Summary/Scoreboard';
import { TimeChart } from '../TimeChart/TimeChart';
import styles from './SummaryTab.module.css';

/**
 * The "summary" tab beside "moves" (spec 6.5, A3.2): the scoreboard, the user's key moments
 * and good moments, the opening, and the time chart. It takes the move list's place.
 * A moment is a button: it jumps to the position before that move.
 */
export function SummaryTab({
  analysis,
  game,
  line,
  notation,
  onJump,
}: {
  analysis: GameAnalysis;
  game: Game;
  line: TreeNode[];
  notation: MoveNotation;
  onJump: (ply: number) => void;
}) {
  const exit = game.bookExitPly === undefined ? undefined : line[game.bookExitPly];
  // The user's moves with a clock time; none in daily games or without %clk. Whose move it
  // was comes from the game's color now (it can be set after the analysis).
  const timed = analysis.moves.filter(
    (m) => m.timeSpentMs !== undefined && turnOf(line[m.ply - 1]!.fen) === game.userColor,
  );

  // A table (owner's choice): the move at the right, its grade in the middle, and for key
  // moments how much win% it cost at the left. Every row is a button.
  const moments = (id: string, title: StringKey, plies: number[], withDrop: boolean) =>
    plies.length > 0 && (
      <section className={styles.section} aria-labelledby={id}>
        <h3 id={id} className={styles.heading}>
          {t(title)}
        </h3>
        <div className={styles.moments} data-drop={withDrop}>
          <div className={styles.momentsHead} aria-hidden="true">
            <span>{t('summaryTab.move')}</span>
            <span>{t('summaryTab.grade')}</span>
            {withDrop && <span>{t('summaryTab.winChange')}</span>}
          </div>
          {plies.map((ply) => {
            const move = analysis.moves[ply - 1];
            const node = line[ply];
            const kind = badgeOf(move);
            if (!move || !node) return null;
            const drop = dropOf(move, turnOf(line[ply - 1]!.fen));
            return (
              <button key={ply} type="button" className={styles.moment} onClick={() => onJump(ply)}>
                <span className={styles.move}>
                  <ChessToken>{moveLabel(node, notation)}</ChessToken>
                </span>
                <span className={styles.grade}>
                  {kind && <GradeBadge kind={kind} />}
                  {kind && t(BADGE_LABEL[kind])}
                </span>
                {withDrop && (
                  <span className={styles.drop}>
                    <ChessToken>{`−${Math.round(drop)}%`}</ChessToken>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );

  return (
    <div className={styles.tab}>
      <Scoreboard
        analysis={analysis}
        userColor={game.userColor}
        startColor={turnOf(line[0]!.fen)}
      />
      {moments('summary-key', 'summaryTab.keyMoments', analysis.keyMomentPlies, true)}
      {moments('summary-good', 'summaryTab.goodMoments', analysis.goodMomentPlies, false)}
      {timed.length > 0 && (
        <section className={styles.section} aria-labelledby="summary-time">
          <h3 id="summary-time" className={styles.heading}>
            {t('summaryTab.time')}
          </h3>
          <TimeChart
            moves={timed}
            labelOf={(ply) => moveLabel(line[ply]!, notation)}
            onJump={onJump}
          />
        </section>
      )}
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

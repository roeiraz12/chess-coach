import { useEffect, useMemo, useReducer, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { Board } from '../../components/Board/Board';
import { ChessToken } from '../../components/ChessToken';
import { MoveList } from '../../components/MoveList/MoveList';
import { badgeOf } from '../../components/GradeBadge/badges';
import { Summary } from '../../components/Summary/Summary';
import { SummaryTab } from '../../components/SummaryTab/SummaryTab';
import { BetterCard, type BetterMove } from '../../components/BetterCard/BetterCard';
import { ExplanationCard } from '../../components/ExplanationCard/ExplanationCard';
import { explain } from '../../services/explain/explain';
import { NavRow, type NavCommand } from '../../components/NavRow/NavRow';
import { EvalBar } from '../../components/EvalBar/EvalBar';
import { LevelRow } from '../../components/LevelRow/LevelRow';
import { EvalGraph } from '../../components/EvalGraph/EvalGraph';
import { gradeMove, isMistakeOrWorse } from '../../services/analysis/grade';
import { evalText } from '../../services/analysis/format';
import {
  currentNode,
  initialNav,
  nodeOf,
  navReducer,
  nextNode,
  pathToCursor,
} from '../../services/game/gameNav';
import { destsOf, isCheck, playLine, turnOf } from '../../services/game/position';
import { rememberLastGame } from '../../services/game/lastGame';
import { outcomeOf } from '../../services/library/library';
import { clockText, displaySan } from '../../services/pgn/notation';
import { parseGames } from '../../services/pgn/parse';
import { mainline, type GameTree, type TreeNode } from '../../services/pgn/tree';
import { t, type StringKey } from '../../i18n/t';
import type { AnalysisProfile, Color, Game, PositionEval } from '../../model/types';
import { LEVEL_NODES } from '../../services/engine/config';
import { useGameAnalysis } from './useGameAnalysis';
import { useLiveEval } from './useLiveEval';
import { useExercise } from './useExercise';
import { hintsFor } from '../../services/training/hints';
import { saveTraining } from '../../services/training/store';
import { makeSquare } from 'chessops/util';
import { useMoveSound } from '../../hooks/useMoveSound';
import { kingMarksOf } from '../../components/Board/kingMarks';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './GamePage.module.css';

/** What the explanation card shows after an exercise. */
const TRAINING_FIELDS = new Set(['why', 'idea', 'principle', 'question']);

/** How much of the engine's line "what was better?" shows: 3 moves a side (A3). */
const BETTER_PLIES = 6;

/** The game screen (spec 6.1): board, navigation and the engine analysis. */
export function GamePage() {
  const { id = '' } = useParams();
  // null = looked and not found; undefined = still reading.
  const game = useLiveQuery(async () => (await db.games.get(id)) ?? null, [id]);

  if (game === undefined) return <p className={pageStyles.muted}>{t('common.loading')}</p>;
  if (game === null || game.deletedAt) return <Missing text="game.notFound" />;
  // key: a different game starts with a fresh position and no free variation.
  return <GameView key={game.id} game={game} />;
}

function Missing({ text }: { text: StringKey }) {
  return (
    <section>
      <h1 className={pageStyles.title}>{t(text)}</h1>
      <Link to="/library" className={controls.primary}>
        {t('game.toLibrary')}
      </Link>
    </section>
  );
}

function GameView({ game }: { game: Game }) {
  const tree = useMemo<GameTree | null>(() => {
    const [parsed] = parseGames(game.pgnOriginal);
    return parsed?.ok ? parsed.tree : null;
  }, [game.pgnOriginal]);

  useEffect(() => {
    rememberLastGame(game.id);
    // The daily review takes new mistakes from games the user opened (A4.3).
    void db.games.update(game.id, { openedAt: new Date().toISOString() });
  }, [game.id]);

  if (!tree) return <Missing text="game.cannotRead" />;
  return <GameBoard game={game} tree={tree} />;
}

const moverOf = (n: TreeNode): Color => (n.moveNumber.endsWith('...') ? 'black' : 'white');

/** The clock of `color` after the last move they made up to here (from [%clk]). */
function clockAt(path: TreeNode[], color: Color): number | undefined {
  for (let i = path.length - 1; i > 0; i--) {
    const n = path[i]!;
    if (moverOf(n) === color && n.clockMs !== undefined) return n.clockMs;
  }
  return undefined;
}

function GameBoard({ game, tree }: { game: Game; tree: GameTree }) {
  const profile = useProfile();
  const notation = profile?.settings.moveNotation ?? 'figurine';
  const [nav, dispatch] = useReducer(navReducer, null, () =>
    initialNav(tree, game.variant === 'chess960'),
  );
  // The user is always at the bottom (lessons 1–2); "flip" is a temporary turn.
  const [orientation, setOrientation] = useState<Color>(game.userColor ?? 'white');
  // null = the level from the settings (it is read from IndexedDB a moment after opening).
  const [chosenLevel, setLevel] = useState<AnalysisProfile | null>(null);
  const level = chosenLevel ?? profile?.settings.analysisProfile ?? 'balanced';
  const analysis = useGameAnalysis(game, level);
  // The summary pops up the first time the chosen level is done in front of the user: on opening
  // an analysed game, or when the analysis finishes. Closing it is remembered per level.
  const [summaryClosedFor, setSummaryClosedFor] = useState<AnalysisProfile | null>(null);
  const summaryOpen = analysis.complete !== undefined && summaryClosedFor !== level;
  // "moves" or "summary" under the board (A3.2): tabs by tap only (owner's choice), and only
  // once the chosen level is done.
  const [tab, setTab] = useState<'moves' | 'summary'>('moves');
  const showSummaryTab = tab === 'summary' && analysis.complete !== undefined;
  // Plies of the main line by node id: the analysis covers the main line only.
  const line = mainline(tree);
  const mainPly = new Map(line.map((n, i) => [n.id, i]));
  const winPcts = line.map((_, i) => analysis.positionAt(i)?.winPct);
  const anyEval = winPcts.some((w) => w !== undefined);

  const node = currentNode(nav);
  // Sounds on one step forward, and king marks at the end of a decided game (ADR-0012).
  useMoveSound(node, profile?.settings.sounds ?? true);
  const atEnd = nav.cursor === line[line.length - 1]!.id;
  const kings = atEnd ? kingMarksOf(node.fen, game.result) : undefined;
  const next = nextNode(nav);
  const inFree = nav.free?.nodes.some((n) => n.id === nav.cursor) ?? false;
  const path = pathToCursor(nav);
  const { fen } = node;
  const { chess960 } = nav;
  const turn = turnOf(fen);
  // Memoized by the React Compiler (same fen → same Map), so the board is not reset every render.
  const dests = destsOf(fen, chess960);
  // Grey arrow for the next move of the game; none in the user's own variation (lesson 10).
  const nextMove = next && !inFree ? next.uci : undefined;
  const ply = mainPly.get(nav.cursor);
  // "Find a better move" (A4.2): the exercise on the position before the user's mistake.
  const exercise = useExercise({
    nav,
    dispatch,
    before: (fromId) => {
      const p = mainPly.get(fromId);
      return p === undefined ? undefined : analysis.positionAt(p);
    },
    playedUci: (mistakeId) => tree.nodes[mistakeId]?.uci ?? '',
    onResult: (mistakeId, result, hints, tries) => {
      const p = mainPly.get(mistakeId)!;
      const best = analysis.positionAt(p - 1)?.bestUci;
      void saveTraining({
        game,
        mistakePly: p,
        line,
        result,
        hints,
        tries,
        solutionUci: best ? [best] : [],
        tags: analysis.moveAt(p)?.tags ?? [],
      });
    },
  });
  // Off the main line (a variation, the user's own moves, the engine's line) the engine
  // analyses the position on the board live (owner's request, A3.2).
  const liveAt = useLiveEval(
    // Not while a try waits for its verdict: the engine is judging it then.
    ply === undefined && analysis.run.kind !== 'unsupported' && !exercise.checking
      ? fen
      : undefined,
    LEVEL_NODES[level],
  );
  const evalOf = (n: TreeNode): PositionEval | undefined => {
    const p = mainPly.get(n.id);
    return p === undefined ? liveAt(n.fen) : analysis.positionAt(p);
  };
  const here = evalOf(node);
  const bestMove = here?.bestUci ?? undefined;
  const gradeAt = (p: number | undefined) =>
    p === undefined || p === 0 ? undefined : badgeOf(analysis.moveAt(p));
  // A move off the main line, graded live from the evals before and after it.
  const liveGrade = (n: TreeNode) => {
    const parent = n.parentId ? nodeOf(nav, n.parentId) : undefined;
    const before = parent && evalOf(parent);
    const after = evalOf(n);
    if (!parent || !before || !after) return undefined;
    const mover = turnOf(parent.fen);
    return badgeOf(gradeMove({ mover, before, after, playedUci: n.uci, isBook: false }));
  };
  const badgeFor = (id: string) => {
    const p = mainPly.get(id);
    if (p !== undefined) return gradeAt(p);
    const n = nodeOf(nav, id);
    return n ? liveGrade(n) : undefined;
  };
  // "What was better?" (A3): only on the user's own mistakes, from the position before them.
  // Whose move it was comes from the game now, not from the saved analysis: the user's color
  // can be set after the game was analysed.
  const mistakeAt = (p: number | undefined): (BetterMove & { ucis: string[] }) | undefined => {
    if (p === undefined || p === 0) return undefined;
    const move = analysis.moveAt(p);
    const before = line[p - 1]!;
    const kind = badgeOf(move);
    if (!move?.classification || !isMistakeOrWorse(move.classification) || !kind) return undefined;
    if (game.userColor !== turnOf(before.fen)) return undefined;
    // The engine's own move graded a mistake (evals from separate searches disagree): the card
    // would compare the move with itself. The grade stays, Lichess-style (owner's decision).
    if (move.playedUci === move.bestUci) return undefined;
    const ucis = move.bestLineUci.slice(0, BETTER_PLIES);
    const best = playLine(before, ucis.slice(0, 1), chess960, 'best')[0];
    if (!best) return undefined;
    return {
      grade: kind,
      played: displaySan(line[p]!.san, notation),
      playedEval: evalText(move.evalAfter),
      best: displaySan(best.san, notation),
      bestEval: evalText(move.evalBefore),
      ucis,
    };
  };
  const ex = exercise.state;
  // Training mode (owner's request): while the exercise is on, the page looks different, the
  // analysis controls step aside and the exercise sits right under the board.
  const exMistake = ex ? mistakeAt(mainPly.get(ex.mistakeId)) : undefined;
  const training = ex !== null && exMistake !== undefined;
  useKeyboard(dispatch, !training);
  const exHints = (() => {
    if (!ex) return undefined;
    const p = mainPly.get(ex.mistakeId)!;
    const position = analysis.positionAt(p - 1);
    return position ? hintsFor(line[p - 1]!.fen, position) : undefined;
  })();
  // The explanation card (A4.1), only once the exercise is done: after a try found the move or
  // the user asked for it (spec 6.3: never before).
  const explanation = (() => {
    const p = ex?.phase === 'done' ? mainPly.get(ex.mistakeId) : undefined;
    if (p === undefined) return undefined;
    const evalBefore = analysis.positionAt(p - 1);
    const evalAfter = analysis.positionAt(p);
    const move = analysis.moveAt(p);
    if (!evalBefore || !evalAfter || !move) return undefined;
    // The card under the exercise already shows the moves and their evals: from "why" down only
    // (owner's feedback).
    return explain({
      before: line[p - 1]!,
      played: line[p]!,
      evalBefore,
      evalAfter,
      move,
      notation,
      chess960,
    }).filter((f) => TRAINING_FIELDS.has(f.field));
  })();
  // Offered before the mistake (owner's feedback): standing where the user is about to go wrong.
  const offered = !ex && !nav.free && ply !== undefined ? mistakeAt(ply + 1) : undefined;
  // The mistake is a red arrow and the better move stays hidden until the exercise is done
  // (lesson 4: the mistake visible, the answer hidden; lesson 12).
  const hideBest = offered !== undefined || ex?.phase === 'trying';
  const hintSquares =
    ex?.phase === 'trying' && exHints
      ? [
          ...(ex.hints >= 2 ? [makeSquare(exHints.piece.square)] : []),
          ...(ex.hints >= 3 ? [makeSquare(exHints.target.square)] : []),
        ]
      : undefined;

  function onCommand(cmd: NavCommand) {
    if (cmd === 'flip') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
    else dispatch({ type: cmd });
  }

  const top: Color = orientation === 'white' ? 'black' : 'white';
  return (
    <section className={styles.page} data-training={training || undefined}>
      {training && (
        <div className={styles.trainingBar}>
          <span className={styles.trainingTitle}>🎯 {t('better.mode')}</span>
          <button type="button" className={styles.trainingExit} onClick={exercise.back}>
            ✕ {t('better.exit')}
          </button>
        </div>
      )}
      <PlayerRow game={game} color={top} clock={clockAt(path, top)} />
      <div className={styles.boardBox} dir="ltr">
        <EvalBar winPct={here?.winPct} orientation={orientation} />
        <Board
          fen={fen}
          orientation={orientation}
          turnColor={turn}
          check={isCheck(fen)}
          dests={dests}
          lastMove={node.uci || undefined}
          nextMove={nextMove}
          nextMoveBad={hideBest}
          bestMove={hideBest ? undefined : bestMove}
          frame={
            ex?.flash
              ? 'wrong'
              : ex?.phase === 'done' && ex.result !== 'revealed'
                ? 'correct'
                : undefined
          }
          marks={hintSquares}
          badge={badgeFor(nav.cursor)}
          kings={kings}
          onMove={(from, to) => {
            // While a try is on the board (being judged, or about to be taken back), no more moves.
            if (ex?.phase === 'trying') {
              if (exercise.trying) void exercise.tryMove(node, from, to, chess960);
            } else dispatch({ type: 'move', from, to });
          }}
        />
      </div>
      <PlayerRow game={game} color={orientation} clock={clockAt(path, orientation)} withResult />
      {ex && exMistake ? (
        <>
          {ex.phase === 'trying' ? (
            <BetterCard
              {...exMistake}
              mode="trying"
              hints={
                exHints
                  ? [exHints.idea, exHints.piece.line, exHints.target.line].slice(0, ex.hints)
                  : []
              }
              message={ex.message}
              onHint={exercise.hint}
              onReveal={exercise.reveal}
            />
          ) : (
            <BetterCard
              {...exMistake}
              mode="done"
              result={ex.result!}
              shown={ex.shown}
              total={ex.continuation.length}
              onNext={exercise.next}
              onRetry={exercise.retry}
              onBack={exercise.back}
            />
          )}
          {ex.phase === 'done' && explanation && explanation.length > 0 && (
            <ExplanationCard fields={explanation} />
          )}
        </>
      ) : (
        <>
          <LevelRow
            level={level}
            onLevel={setLevel}
            evalLabel={here ? evalText(here.eval) : undefined}
            run={analysis.run}
            onStop={analysis.stop}
            onResume={analysis.resume}
            onSummary={() => setSummaryClosedFor(null)}
          />
          <NavRow
            onCommand={onCommand}
            disabled={{
              first: nav.cursor === tree.rootId,
              prev: nav.cursor === tree.rootId,
              next: !next,
              last: !next,
            }}
          />
          {/* One slot under the buttons: "find a better move", or the way back from a variation. */}
          {offered ? (
            <BetterCard
              {...offered}
              mode="offer"
              onFind={() => {
                exercise.start(line[ply! + 1]!.id, line[ply!]!.id);
                // The board and the exercise under it fill the screen from its top.
                window.scrollTo({ top: 0 });
              }}
            />
          ) : (
            nav.free && (
              <button
                type="button"
                className={controls.secondary}
                onClick={() => dispatch({ type: 'backToMain' })}
              >
                {t('game.backToMain')}
              </button>
            )
          )}
          {analysis.complete && (
            <div className={styles.tabs} role="tablist" aria-label={t('game.tabs')}>
              {(['moves', 'summary'] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  className={styles.tab}
                  aria-selected={tab === name}
                  onClick={() => setTab(name)}
                >
                  {t(`game.tab.${name}`)}
                </button>
              ))}
            </div>
          )}
          {showSummaryTab ? (
            <SummaryTab
              analysis={analysis.complete!}
              game={game}
              line={line}
              notation={notation}
              onJump={(p) => {
                // To the position before the moment, in the move list: before a mistake of the
                // user's, "find a better move" waits there.
                dispatch({ type: 'goto', id: line[p - 1]!.id });
                setTab('moves');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <MoveList
              tree={tree}
              free={nav.free}
              cursor={nav.cursor}
              notation={notation}
              onSelect={(id) => dispatch({ type: 'goto', id })}
              badgeOf={(id) => gradeAt(mainPly.get(id))}
            />
          )}
          {/* Under the moves (A2.3); only once the engine has said something. */}
          {anyEval && (
            <figure className={styles.graphBox}>
              <figcaption className={styles.graphCaption}>{t('game.graphCaption')}</figcaption>
              <EvalGraph
                winPcts={winPcts}
                ply={ply}
                orientation={orientation}
                marks={analysis.complete?.keyMomentPlies.flatMap((p) => {
                  const kind = badgeOf(analysis.moveAt(p));
                  return kind ? [{ ply: p, kind }] : [];
                })}
                onSelect={(p) => {
                  const target = line[p];
                  if (target) dispatch({ type: 'goto', id: target.id });
                }}
              />
            </figure>
          )}
        </>
      )}
      {summaryOpen && !training && (
        <Summary
          analysis={analysis.complete!}
          userColor={game.userColor}
          startColor={turnOf(line[0]!.fen)}
          onClose={() => setSummaryClosedFor(level)}
          onFull={() => {
            setSummaryClosedFor(level);
            setTab('summary');
          }}
        />
      )}
    </section>
  );
}

function PlayerRow({
  game,
  color,
  clock,
  withResult,
}: {
  game: Game;
  color: Color;
  clock?: number;
  withResult?: boolean;
}) {
  const name = color === 'white' ? game.white : game.black;
  const elo = color === 'white' ? game.whiteElo : game.blackElo;
  const outcome = outcomeOf(game);
  return (
    <div className={styles.player}>
      <span className={`${styles.dot} ${styles[color]}`} aria-hidden="true" />
      <bdi className={styles.name}>{name || '?'}</bdi>
      {elo !== undefined && <span className={styles.elo}>({elo})</span>}
      <span className={styles.spacer} />
      {withResult &&
        (outcome ? (
          <span className={styles.result}>{t(`library.${outcome}` as StringKey)}</span>
        ) : (
          game.result !== '*' && (
            <span className={styles.result}>
              <ChessToken>{game.result}</ChessToken>
            </span>
          )
        ))}
      {clock !== undefined && (
        <span className={styles.clock}>
          <ChessToken>{clockText(clock)}</ChessToken>
        </span>
      )}
    </div>
  );
}

/**
 * → next, ← previous, Home / End (like the mockup). Not while typing in a field, and not while
 * training (the exercise leads the board then).
 */
function useKeyboard(
  dispatch: (a: { type: 'first' | 'prev' | 'next' | 'last' }) => void,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled) return;
    const keys: Record<string, 'first' | 'prev' | 'next' | 'last'> = {
      ArrowRight: 'next',
      ArrowLeft: 'prev',
      Home: 'first',
      End: 'last',
    };
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable]')) return;
      const type = keys[e.key];
      if (!type || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      dispatch({ type });
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dispatch, enabled]);
}

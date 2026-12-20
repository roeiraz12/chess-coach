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
import { useMoveSound } from '../../hooks/useMoveSound';
import { kingMarksOf } from '../../components/Board/kingMarks';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './GamePage.module.css';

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

  useEffect(() => rememberLastGame(game.id), [game.id]);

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

  useKeyboard(dispatch);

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
  // Off the main line (a variation, the user's own moves, the engine's line) the engine
  // analyses the position on the board live (owner's request, A3.2).
  const liveAt = useLiveEval(
    ply === undefined && analysis.run.kind !== 'unsupported' ? fen : undefined,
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
  // Showing the better line: from the position before the mistake, `shown` engine moves so far.
  const [betterLine, setBetterLine] = useState<{ mistakeId: string; shown: number } | null>(null);
  const betterFrom = betterLine ? line[mainPly.get(betterLine.mistakeId)! - 1] : undefined;
  const showing =
    betterLine && betterFrom
      ? (nav.cursor === betterFrom.id && !nav.free) ||
        (nav.free?.engine === true && nav.free.fromId === betterFrom.id && inFree)
      : false;
  const shownMistake = showing ? mistakeAt(mainPly.get(betterLine!.mistakeId)) : undefined;
  // The explanation card (A4.1) once the better move is shown.
  const explanation = (() => {
    const p = showing ? mainPly.get(betterLine!.mistakeId) : undefined;
    if (p === undefined) return undefined;
    const evalBefore = analysis.positionAt(p - 1);
    const evalAfter = analysis.positionAt(p);
    const move = analysis.moveAt(p);
    if (!evalBefore || !evalAfter || !move) return undefined;
    return explain({
      before: line[p - 1]!,
      played: line[p]!,
      evalBefore,
      evalAfter,
      move,
      notation,
      chess960,
    });
  })();
  // Offered before the mistake (owner's feedback): standing where the user is about to go wrong.
  const offered = !showing && !nav.free && ply !== undefined ? mistakeAt(ply + 1) : undefined;
  // Before the tap the mistake is a red arrow and the better move stays hidden (lesson 12:
  // do not give the answer away); after it, both arrows, until the line is played.
  const atMistakeStart = showing && betterLine?.shown === 0 && !nav.free;

  function showBetter(mistakeId: string, shown: number, ucis: string[]) {
    const fromId = line[mainPly.get(mistakeId)! - 1]!.id;
    setBetterLine({ mistakeId, shown });
    if (shown === 0) dispatch({ type: 'goto', id: fromId });
    else {
      dispatch({ type: 'line', ucis: ucis.slice(0, shown), fromId });
      dispatch({ type: 'last' });
    }
  }

  function backFromBetter(mistakeId: string) {
    setBetterLine(null);
    dispatch({ type: 'backToMain' });
    dispatch({ type: 'goto', id: mistakeId });
  }

  function onCommand(cmd: NavCommand) {
    if (cmd === 'flip') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
    else dispatch({ type: cmd });
  }

  const top: Color = orientation === 'white' ? 'black' : 'white';
  return (
    <section className={styles.page}>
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
          nextMoveBad={offered !== undefined || atMistakeStart}
          bestMove={offered ? undefined : bestMove}
          badge={badgeFor(nav.cursor)}
          kings={kings}
          onMove={(from, to) => dispatch({ type: 'move', from, to })}
        />
      </div>
      <PlayerRow game={game} color={orientation} clock={clockAt(path, orientation)} withResult />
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
      {/* One slot under the buttons: "what was better?", or the way back from a variation. */}
      {shownMistake && betterLine ? (
        <BetterCard
          {...shownMistake}
          mode="show"
          shown={betterLine.shown}
          total={shownMistake.ucis.length}
          onNext={() => showBetter(betterLine.mistakeId, betterLine.shown + 1, shownMistake.ucis)}
          onBack={() => backFromBetter(betterLine.mistakeId)}
        />
      ) : null}
      {shownMistake && explanation && explanation.length > 0 && (
        <ExplanationCard fields={explanation} />
      )}
      {shownMistake && betterLine ? null : offered ? (
        <BetterCard
          {...offered}
          mode="offer"
          onShow={() => showBetter(line[ply! + 1]!.id, 0, [])}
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
            // user's, "what was better?" waits there.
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
      {summaryOpen && (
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

/** → next, ← previous, Home / End (like the mockup). Not while typing in a field. */
function useKeyboard(dispatch: (a: { type: 'first' | 'prev' | 'next' | 'last' }) => void) {
  useEffect(() => {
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
  }, [dispatch]);
}

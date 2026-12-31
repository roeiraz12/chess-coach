import { useEffect, useMemo, useReducer, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { Board } from '../../components/Board/Board';
import { ChessToken } from '../../components/ChessToken';
import { Captured } from '../../components/Captured/Captured';
import { MoveList } from '../../components/MoveList/MoveList';
import { badgeOf, type BadgeKind } from '../../components/GradeBadge/badges';
import { Summary } from '../../components/Summary/Summary';
import { SummaryTab } from '../../components/SummaryTab/SummaryTab';
import { BetterCard } from '../../components/BetterCard/BetterCard';
import { betterMoveOf } from './mistake';
import { NavRow, type NavCommand } from '../../components/NavRow/NavRow';
import { EvalBar } from '../../components/EvalBar/EvalBar';
import { LevelRow } from '../../components/LevelRow/LevelRow';
import { EvalGraph } from '../../components/EvalGraph/EvalGraph';
import { gradeMove } from '../../services/analysis/grade';
import { evalText } from '../../services/analysis/format';
import {
  currentNode,
  initialNav,
  nodeOf,
  navReducer,
  nextNode,
  pathToCursor,
} from '../../services/game/gameNav';
import { destsOf, isCheck, turnOf } from '../../services/game/position';
import { rememberLastGame } from '../../services/game/lastGame';
import { placeOf, savePlace } from '../../services/game/places';
import { setUserColor } from '../../services/import/importGames';
import { outcomeOf } from '../../services/library/library';
import { clockText, moveLabel } from '../../services/pgn/notation';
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

/** A try counts as solved when it is not an inaccuracy or worse. */
const GOOD_TRY = new Set<BadgeKind>(['book', 'best', 'only-move', 'excellent', 'good']);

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
  const line = useMemo(() => mainline(tree), [tree]);
  // Where to open: the position an exercise asked for ("to the game": ?ply=), or where the user
  // was last time in this game.
  const [params, setParams] = useSearchParams();
  const [start] = useState(() => {
    const asked = params.get('ply');
    const node = asked === null ? undefined : line[Number(asked)];
    const place = placeOf(game.id);
    return {
      cursor: node?.id ?? place?.cursor,
      summarySeen: place?.summarySeen ?? [],
      fromExercise: node !== undefined,
    };
  });
  const [nav, dispatch] = useReducer(navReducer, null, () =>
    initialNav(tree, game.variant === 'chess960', start.cursor),
  );
  // Used once: after a reload the remembered place counts.
  const asked = params.has('ply');
  useEffect(() => {
    if (asked) setParams({}, { replace: true });
  }, [asked, setParams]);
  // The user is always at the bottom (lessons 1–2); "flip" is a temporary turn.
  const [flipped, setFlipped] = useState(false);
  const own: Color = game.userColor ?? 'white';
  const orientation: Color = flipped ? (own === 'white' ? 'black' : 'white') : own;
  // null = the level from the settings, undefined until it is read from IndexedDB: a guess here
  // would start an analysis at a level the user did not choose.
  const [chosenLevel, setChosenLevel] = useState<AnalysisProfile | null>(null);
  const level = chosenLevel ?? profile?.settings.analysisProfile;
  const analysis = useGameAnalysis(game, level);
  // The summary pops up the first time the chosen level is done in front of the user: on opening
  // an analysed game, or when the analysis finishes. Closing it is remembered per level, also
  // for the next visits. `summaryForced`: the user asked for it again, or came from an exercise,
  // to a position and not to a summary.
  const [summarySeen, setSummarySeen] = useState(start.summarySeen);
  const [summaryForced, setSummaryForced] = useState<'open' | 'closed' | null>(
    start.fromExercise ? 'closed' : null,
  );
  const seen = level !== undefined && summarySeen.includes(level);
  const summaryOpen =
    analysis.complete !== undefined && (summaryForced ? summaryForced === 'open' : !seen);
  function closeSummary() {
    if (level && !seen) setSummarySeen([...summarySeen, level]);
    setSummaryForced(null);
  }
  function setLevel(next: AnalysisProfile) {
    setChosenLevel(next);
    setSummaryForced(null);
  }
  // "moves" or "summary" under the board (A3.2): tabs by tap only (owner's choice), and only
  // once the chosen level is done.
  const [tab, setTab] = useState<'moves' | 'summary'>('moves');
  const showSummaryTab = tab === 'summary' && analysis.complete !== undefined;
  // Plies of the main line by node id: the analysis covers the main line only.
  const mainPly = useMemo(() => new Map(line.map((n, i) => [n.id, i])), [line]);
  const winPcts = line.map((_, i) => analysis.positionAt(i)?.winPct);
  const anyEval = winPcts.some((w) => w !== undefined);

  const node = currentNode(nav);
  // Sounds on one step forward, and king marks at the end of a decided game (ADR-0012).
  useMoveSound(node, profile?.settings.sounds ?? true);
  const atEnd = nav.cursor === line[line.length - 1]!.id;
  const kings = atEnd ? kingMarksOf(node.fen, game.result) : undefined;
  const next = nextNode(nav);
  const inFree = nav.free?.nodes.some((n) => n.id === nav.cursor) ?? false;
  // Kept on every step. The user's own variation is not kept: then the move it started from.
  const place = inFree ? nav.free!.fromId : nav.cursor;
  // Coming from an exercise counts as having seen the summary, or a reload would pop it up.
  const skipped = summaryForced === 'closed' && analysis.complete && !seen ? level : undefined;
  useEffect(() => {
    const levels = skipped ? [...summarySeen, skipped] : summarySeen;
    savePlace({ id: game.id, cursor: place, summarySeen: levels });
  }, [game.id, place, summarySeen, skipped]);
  const path = pathToCursor(nav);
  const { fen } = node;
  const { chess960 } = nav;
  const turn = turnOf(fen);
  // Same position → same Map: a new one on every render would make the board set itself up again.
  const dests = useMemo(() => destsOf(fen, chess960), [fen, chess960]);
  const check = useMemo(() => isCheck(fen), [fen]);
  // Grey arrow for the next move of the game; none in the user's own variation (lesson 10).
  const nextMove = next && !inFree ? next.uci : undefined;
  const ply = mainPly.get(nav.cursor);
  // Off the main line (a variation, the user's own moves, the engine's line) the engine
  // analyses the position on the board live (owner's request, A3.2).
  const liveAt = useLiveEval(
    ply === undefined && level && analysis.run.kind !== 'unsupported' ? fen : undefined,
    LEVEL_NODES[level ?? 'balanced'],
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
  const mistakeAt = (p: number) =>
    betterMoveOf({
      line,
      ply: p,
      move: analysis.moveAt(p),
      userColor: game.userColor,
      notation,
      chess960,
    });
  useKeyboard(dispatch);
  // Before the user's mistake (owner's ask): the mistake stays as a line and a red arrow, and the
  // user may play another move right there on the board; it is graded live, like any move off
  // the game. While on that move, the mistake's line stays with the way back.
  // Where the user stands decides, not whether they have a variation: it stays in the list while
  // they go on in the game, where other mistakes must keep their answer hidden.
  const freeFrom = inFree && !nav.free!.engine ? mainPly.get(nav.free!.fromId) : undefined;
  const from = ply ?? freeFrom;
  const offered = from === undefined ? undefined : mistakeAt(from + 1);
  // The user's own try instead of the mistake: graded live, with the exercise's frame (owner's
  // ask: green for a good move, red for a bad one), and the card says how it went.
  const tryNode = offered && freeFrom !== undefined ? nav.free!.nodes[0] : undefined;
  const tryBadge = tryNode ? liveGrade(tryNode) : undefined;
  const tried = tryNode && {
    move: (() => {
      const after = evalOf(tryNode);
      const san = moveLabel(tryNode, notation);
      return after ? `${san} (${evalText(after.eval)})` : san;
    })(),
    verdict: !tryBadge
      ? ('checking' as const)
      : GOOD_TRY.has(tryBadge)
        ? ('correct' as const)
        : ('wrong' as const),
  };
  const frame =
    tried && nav.cursor === tryNode!.id && tried.verdict !== 'checking' ? tried.verdict : undefined;
  // The better move stays hidden while the user looks for one (lesson 4; lesson 12).
  const hideBest = offered !== undefined && ply !== undefined;
  // The next move's grade on its arrow too (owner's ask), not only after it is played.
  const nextBadge = nextMove && ply !== undefined ? gradeAt(ply + 1) : undefined;

  function onCommand(cmd: NavCommand) {
    if (cmd === 'flip') setFlipped((f) => !f);
    else dispatch({ type: cmd });
  }

  const top: Color = orientation === 'white' ? 'black' : 'white';
  return (
    <section className={styles.page}>
      <PlayerRow game={game} color={top} clock={clockAt(path, top)} fen={fen} />
      <div className={styles.boardBox} dir="ltr">
        <EvalBar winPct={here?.winPct} ev={here?.eval} orientation={orientation} />
        <Board
          fen={fen}
          orientation={orientation}
          turnColor={turn}
          check={check}
          dests={dests}
          lastMove={node.uci || undefined}
          nextMove={nextMove}
          nextMoveBad={hideBest}
          bestMove={hideBest ? undefined : bestMove}
          badge={badgeFor(nav.cursor)}
          nextBadge={nextBadge}
          frame={frame}
          kings={kings}
          onMove={(from, to) => dispatch({ type: 'move', from, to })}
        />
      </div>
      <PlayerRow
        game={game}
        color={orientation}
        clock={clockAt(path, orientation)}
        fen={fen}
        withResult
      />
      <LevelRow
        level={level}
        onLevel={setLevel}
        evalLabel={here ? evalText(here.eval) : undefined}
        run={analysis.run}
        onStop={analysis.stop}
        onResume={analysis.resume}
        onSummary={() => setSummaryForced('open')}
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
      {game.userColor === null && game.variant === 'standard' && !game.tags.includes('bot') && (
        <AskColor
          game={game}
          onPick={(color) => {
            setFlipped(false); // the user goes to the bottom
            void setUserColor(game.id, color);
          }}
        />
      )}
      {/* Under the buttons: the user's mistake, and the way back from a variation. */}
      {offered && <BetterCard {...offered} mode="offer" tried={tried} />}
      {inFree && (
        <button
          type="button"
          className={controls.secondary}
          onClick={() => dispatch({ type: 'backToMain' })}
        >
          {t('game.backToMain')}
        </button>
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
          userColor={game.userColor}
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
          onClose={closeSummary}
          onFull={() => {
            closeSummary();
            setTab('summary');
          }}
        />
      )}
    </section>
  );
}

/**
 * A game imported without the user's name: nobody knows which side was theirs, and without it
 * there are no exercises and no key moments. The players' names answer it (owner's choice).
 */
function AskColor({ game, onPick }: { game: Game; onPick: (color: Color) => void }) {
  return (
    <section className={styles.askColor} aria-labelledby="ask-color">
      <span id="ask-color">{t('game.askColor')}</span>
      <div className={controls.row}>
        {(['white', 'black'] as const).map((color) => (
          <button
            key={color}
            type="button"
            className={`${controls.secondary} ${styles.colorButton}`}
            onClick={() => onPick(color)}
          >
            <span
              className={`${styles.dot} ${styles[color]}`}
              role="img"
              aria-label={t(`moves.${color}`)}
            />
            <bdi className={styles.name}>
              {(color === 'white' ? game.white : game.black) || '?'}
            </bdi>
          </button>
        ))}
      </div>
    </section>
  );
}

function PlayerRow({
  game,
  color,
  clock,
  withResult,
  fen,
}: {
  game: Game;
  color: Color;
  clock?: number;
  /** The position on the board: the pieces this player took so far. */
  fen: string;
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
      <Captured fen={fen} color={color} />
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

import { useEffect, useMemo, useReducer, useState } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useProfile } from '../../hooks/useProfile';
import { Board } from '../../components/Board/Board';
import { BetterCard } from '../../components/BetterCard/BetterCard';
import { ExplanationCard } from '../../components/ExplanationCard/ExplanationCard';
import { useMoveSound } from '../../hooks/useMoveSound';
import { t } from '../../i18n/t';
import type {
  Game,
  GameAnalysis,
  ReviewResult,
  TrainingItem,
  TrainingSession,
} from '../../model/types';
import { LEVEL_ORDER } from '../../services/engine/config';
import { currentNode, initialNav, navReducer, nextNode } from '../../services/game/gameNav';
import { destsOf, isCheck, turnOf } from '../../services/game/position';
import { parseGames } from '../../services/pgn/parse';
import { mainline, type GameTree } from '../../services/pgn/tree';
import {
  advance,
  DEFAULT_DAILY_LIMIT,
  saveSession,
  skipItem,
  startSession,
  withResult,
} from '../../services/training/daily';
import { hintsFor } from '../../services/training/hints';
import { REVIEW_RESULT, saveTraining } from '../../services/training/store';
import { makeSquare } from 'chessops/util';
import { useExercise } from '../game/useExercise';
import { betterMoveOf, exerciseExplanation } from '../game/mistake';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './TrainPage.module.css';

/**
 * Today's exercises as one session (spec 4.4, A4.3, lessons 24–25): "exercise N", one at a
 * time, with skip / next in the header and the same exercise as the game screen (A4.2).
 * The bottom navigation is the way to the main menu; the session waits on the home page.
 */
export function TrainPage() {
  const profile = useProfile();
  const limit = profile?.settings.dailyLimit ?? DEFAULT_DAILY_LIMIT;
  // undefined = still building; null = nothing for today.
  const [session, setSession] = useState<TrainingSession | null | undefined>(undefined);

  useEffect(() => {
    if (!profile) return;
    let live = true;
    void startSession(limit).then((s) => live && setSession(s));
    return () => {
      live = false;
    };
    // Once, when the settings are read: a new limit applies to the next session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile === undefined]);

  function update(next: TrainingSession) {
    saveSession(next);
    setSession(next);
  }

  if (session === undefined) return <p className={pageStyles.muted}>{t('common.loading')}</p>;
  if (session === null)
    return (
      <section className={styles.page}>
        <h1 className={pageStyles.title}>{t('train.title')}</h1>
        <p>{t('train.none')}</p>
        <p className={pageStyles.muted}>{t('home.dailyEmpty')}</p>
        <Link to="/" className={`${controls.primary} ${styles.end}`}>
          {t('train.home')}
        </Link>
      </section>
    );
  if (session.finishedAt) return <SessionSummary session={session} />;

  const itemId = session.itemIds[session.currentIndex]!;
  const last = session.currentIndex === session.itemIds.length - 1;
  return (
    <SessionExercise
      key={itemId}
      itemId={itemId}
      number={session.currentIndex + 1}
      total={session.itemIds.length}
      last={last}
      answered={session.results[itemId] !== undefined}
      onResult={(result) => update(withResult(session, itemId, result))}
      onNext={() => update(advance(session))}
      onSkip={() => {
        void skipItem(itemId);
        update(advance(withResult(session, itemId, 'skipped')));
      }}
    />
  );
}

interface ExerciseProps {
  itemId: string;
  number: number;
  total: number;
  last: boolean;
  answered: boolean;
  onResult: (result: ReviewResult) => void;
  onNext: () => void;
  onSkip: () => void;
}

/** Reads the item, its game and the game's analysis; the board waits until they are there. */
function SessionExercise(props: ExerciseProps) {
  // One query for all three, so the board never sees an item with another game's analysis.
  const data = useLiveQuery(async () => {
    const item = (await db.trainingItems.get(props.itemId)) ?? null;
    const game = item?.sourceGameId ? ((await db.games.get(item.sourceGameId)) ?? null) : null;
    const analyses = game ? await db.analyses.where('gameId').equals(game.id).toArray() : [];
    return { item, game, analyses };
  }, [props.itemId]);
  const item = data?.item;
  const game = data?.game;
  const analyses = data?.analyses;
  const tree = useMemo<GameTree | null>(() => {
    if (!game) return null;
    const [parsed] = parseGames(game.pgnOriginal);
    return parsed?.ok ? parsed.tree : null;
  }, [game]);
  // The deepest finished analysis that has this mistake.
  const analysis = analyses
    ?.filter((a) => a.status === 'complete' && a.moves[(item?.sourcePly ?? 0) - 1])
    .sort((a, b) => LEVEL_ORDER.indexOf(b.profile) - LEVEL_ORDER.indexOf(a.profile))[0];

  const header = (skipLabel: string, onClick: () => void) => (
    <div className={styles.header}>
      <h1 className={styles.title}>{t('train.exercise', { n: props.number })}</h1>
      <span className={styles.progress}>
        {t('train.progress', { n: props.number, total: props.total })}
      </span>
      <button type="button" className={styles.headerButton} onClick={onClick}>
        {skipLabel}
      </button>
    </div>
  );

  if (!data) return <p className={pageStyles.muted}>{t('common.loading')}</p>;
  if (!item || !game || !tree || !analysis || item.sourcePly === undefined)
    return (
      <section className={styles.page} data-training>
        {header(t('train.skip'), props.onSkip)}
        <p>{t('train.missing')}</p>
      </section>
    );
  return (
    <ExerciseBoard
      {...props}
      item={item as TrainingItem & { sourcePly: number }}
      game={game}
      tree={tree}
      analysis={analysis}
      header={header}
    />
  );
}

function ExerciseBoard({
  item,
  game,
  tree,
  analysis,
  header,
  last,
  answered,
  onResult,
  onNext,
  onSkip,
}: ExerciseProps & {
  item: TrainingItem & { sourcePly: number };
  game: Game;
  tree: GameTree;
  analysis: GameAnalysis;
  header: (label: string, onClick: () => void) => React.ReactNode;
}) {
  const profile = useProfile();
  const notation = profile?.settings.moveNotation ?? 'figurine';
  const chess960 = game.variant === 'chess960';
  const line = mainline(tree);
  const ply = item.sourcePly;
  const [nav, dispatch] = useReducer(navReducer, null, () => initialNav(tree, chess960));
  const positionAt = (p: number) => analysis.positions[p];
  const move = analysis.moves[ply - 1];
  const exercise = useExercise({
    nav,
    dispatch,
    before: () => positionAt(ply - 1),
    playedUci: (mistakeId) => tree.nodes[mistakeId]?.uci ?? '',
    onResult: (_, result, hints, tries) => {
      void saveTraining({
        game,
        mistakePly: ply,
        line,
        result,
        hints,
        tries,
        solutionUci: item.solutionUci,
        tags: item.tags,
      });
      onResult(REVIEW_RESULT[result]);
    },
  });
  // Straight into the exercise, on the position before the mistake.
  useEffect(() => {
    exercise.start(line[ply]!.id, line[ply - 1]!.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const node = currentNode(nav);
  useMoveSound(node, profile?.settings.sounds ?? true);
  const ex = exercise.state;
  const better = betterMoveOf({
    line,
    ply,
    move,
    userColor: game.userColor,
    notation,
    chess960,
  });
  const hints = hintsFor(line[ply - 1]!.fen, positionAt(ply - 1)!);
  const trying = ex?.phase === 'trying';
  const next = nextNode(nav);
  const inFree = nav.free?.nodes.some((n) => n.id === nav.cursor) ?? false;
  const explanation =
    ex?.phase === 'done'
      ? exerciseExplanation({
          line,
          ply,
          move,
          evalBefore: positionAt(ply - 1),
          evalAfter: positionAt(ply),
          notation,
          chess960,
        })
      : undefined;
  // Before an answer "skip" (back tomorrow); after it "next" (lesson 25).
  const headerButton = answered
    ? header(last ? t('train.finish') : t('train.next'), onNext)
    : header(t('train.skip'), onSkip);

  return (
    <section className={styles.page} data-training>
      {headerButton}
      <div className={styles.boardBox} dir="ltr">
        <Board
          fen={node.fen}
          orientation={game.userColor ?? turnOf(line[ply - 1]!.fen)}
          turnColor={turnOf(node.fen)}
          check={isCheck(node.fen)}
          dests={destsOf(node.fen, chess960)}
          lastMove={node.uci || undefined}
          // The mistake as a red arrow while trying (lesson 4); the answer stays hidden.
          nextMove={trying && next && !inFree ? next.uci : undefined}
          nextMoveBad={trying}
          frame={
            ex?.flash
              ? 'wrong'
              : ex?.phase === 'done' && ex.result !== 'revealed'
                ? 'correct'
                : undefined
          }
          marks={
            trying && ex && hints
              ? [
                  ...(ex.hints >= 2 ? [makeSquare(hints.piece.square)] : []),
                  ...(ex.hints >= 3 ? [makeSquare(hints.target.square)] : []),
                ]
              : undefined
          }
          focus={trying && ex && hints && ex.hints >= 1 ? hints.focus.map(makeSquare) : undefined}
          onMove={(from, to) => {
            if (trying) {
              if (exercise.trying) void exercise.tryMove(node, from, to, chess960);
            } else dispatch({ type: 'move', from, to });
          }}
        />
      </div>
      {ex && better ? (
        ex.phase === 'trying' ? (
          <BetterCard
            {...better}
            mode="trying"
            hints={
              hints ? [hints.idea, hints.piece.line, hints.target.line].slice(0, ex.hints) : []
            }
            message={ex.message}
            onHint={exercise.hint}
            onReveal={exercise.reveal}
          />
        ) : (
          <BetterCard
            {...better}
            mode="done"
            result={ex.result!}
            shown={ex.shown}
            total={ex.continuation.length}
            onNext={exercise.next}
            onRetry={exercise.retry}
            onBack={onNext}
            backLabel={last ? t('train.finish') : t('train.nextExercise')}
            extra={
              <Link to={`/game/${game.id}`} className={controls.secondary}>
                {t('train.toGame')}
              </Link>
            }
          />
        )
      ) : null}
      {explanation && explanation.length > 0 && <ExplanationCard fields={explanation} />}
    </section>
  );
}

const SUMMARY_ORDER: ReviewResult[] = ['correct', 'hint', 'wrong', 'skipped'];

/** The end of the session: how it went, and that the exercises come back (lesson 24). */
function SessionSummary({ session }: { session: TrainingSession }) {
  const counts = SUMMARY_ORDER.map(
    (r) => [r, Object.values(session.results).filter((x) => x === r).length] as const,
  ).filter(([, n]) => n > 0);
  return (
    <section className={styles.page} data-training>
      <h1 className={pageStyles.title}>{t('train.done')}</h1>
      <ul className={styles.summary}>
        {counts.map(([r, n]) => (
          <li key={r}>
            <span>{t(`train.result.${r}`)}</span>
            <span className={styles.count}>{n}</span>
          </li>
        ))}
      </ul>
      <p className={pageStyles.muted}>{t('train.comeBack')}</p>
      <Link to="/" className={`${controls.primary} ${styles.end}`}>
        {t('train.home')}
      </Link>
    </section>
  );
}

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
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
  MoveNotation,
  ReviewResult,
  TrainingItem,
  TrainingSession,
} from '../../model/types';
import { currentNode, initialNav, navReducer, nextNode } from '../../services/game/gameNav';
import { destsOf, isCheck, turnOf } from '../../services/game/position';
import { parseGames } from '../../services/pgn/parse';
import { mainline, type GameTree, type TreeNode } from '../../services/pgn/tree';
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
import { loadPractice, savePractice } from '../../services/profile/practice';
import { makeSquare } from 'chessops/util';
import { useExercise } from '../game/useExercise';
import { exerciseExplanation, mistakeExercise, type MistakeExercise } from '../game/mistake';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './TrainPage.module.css';

/** "Skip" sits where the last exercise's button was: a double tap must not skip two. */
const SKIP_GUARD_MS = 600;

/**
 * Today's exercises as one session (spec 4.4, A4.3, lessons 24–25): "exercise N", one at a
 * time, with skip / next in the header and the same exercise as the game screen (A4.2).
 * The bottom navigation is the way to the main menu; the session waits on the home page.
 * `practice`: the same screen for "practice this" from the profile (A6), its own session.
 */
export function TrainPage({ practice = false }: { practice?: boolean }) {
  const profile = useProfile();
  const limit = profile?.settings.dailyLimit ?? DEFAULT_DAILY_LIMIT;
  // undefined = still building; null = nothing for today.
  const [session, setSession] = useState<TrainingSession | null | undefined>(() =>
    practice ? loadPractice() : undefined,
  );

  const movedOn = useRef(-Infinity);

  useEffect(() => {
    if (!profile) return;
    let live = true;
    if (practice) return;
    void startSession(limit).then((s) => live && setSession(s));
    return () => {
      live = false;
    };
    // Once, when the settings are read: a new limit applies to the next session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile === undefined]);

  function update(next: TrainingSession) {
    if (practice) savePractice(next);
    else saveSession(next);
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
  if (session.finishedAt) return <SessionSummary session={session} practice={practice} />;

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
      onNext={() => {
        movedOn.current = performance.now();
        update(advance(session));
      }}
      onSkip={() => {
        if (performance.now() - movedOn.current < SKIP_GUARD_MS) return;
        movedOn.current = performance.now();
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
  const notation = useProfile()?.settings.moveNotation ?? 'figurine';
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
  const pgn = game?.pgnOriginal;
  const tree = useMemo<GameTree | null>(() => {
    if (!pgn) return null;
    const [parsed] = parseGames(pgn);
    return parsed?.ok ? parsed.tree : null;
  }, [pgn]);
  const line = useMemo(() => tree && mainline(tree), [tree]);
  const ply = item?.sourcePly;
  const mistake = useMemo(
    () =>
      item && line && analyses && ply !== undefined
        ? mistakeExercise({
            item: { solutionUci: item.solutionUci, sourcePly: ply },
            line,
            analyses,
            notation,
            chess960: game?.variant === 'chess960',
          })
        : undefined,
    [item, line, analyses, ply, notation, game?.variant],
  );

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
  if (!item || !game || !tree || !line || !mistake || ply === undefined)
    return (
      <section className={styles.page} data-training>
        {header(t('train.skip'), props.onSkip)}
        <p>{t('train.missing')}</p>
      </section>
    );
  return (
    <ExerciseBoard
      {...props}
      item={item}
      ply={ply}
      game={game}
      tree={tree}
      line={line}
      mistake={mistake}
      notation={notation}
      header={header}
    />
  );
}

function ExerciseBoard({
  item,
  ply,
  game,
  tree,
  line,
  mistake,
  notation,
  header,
  last,
  answered,
  onResult,
  onNext,
  onSkip,
}: ExerciseProps & {
  item: TrainingItem;
  /** The mistake's ply on the main line. */
  ply: number;
  game: Game;
  tree: GameTree;
  line: TreeNode[];
  mistake: MistakeExercise;
  notation: MoveNotation;
  header: (label: string, onClick: () => void) => React.ReactNode;
}) {
  const profile = useProfile();
  const chess960 = game.variant === 'chess960';
  const fromFen = line[ply - 1]!.fen;
  const { before, better, graded } = mistake;
  const [nav, dispatch] = useReducer(navReducer, null, () => initialNav(tree, chess960));
  const exercise = useExercise({
    nav,
    dispatch,
    before: () => before,
    playedUci: (mistakeId) => tree.nodes[mistakeId]?.uci ?? '',
    onResult: (_, result, hints, tries) => {
      // Only the first result counts (owner's choice, ADR-0015): "try again", and coming back to
      // an exercise that has a result, are practice.
      if (answered) return;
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
  const hints = useMemo(() => hintsFor(fromFen, before), [fromFen, before]);
  // Same position → same Map: a new one on every render would make the board set itself up again.
  const dests = useMemo(() => destsOf(node.fen, chess960), [node.fen, chess960]);
  const trying = ex?.phase === 'trying';
  const next = nextNode(nav);
  const inFree = nav.free?.nodes.some((n) => n.id === nav.cursor) ?? false;
  const done = ex?.phase === 'done';
  const explanation = useMemo(
    () =>
      done && graded
        ? exerciseExplanation({
            line,
            ply,
            move: graded.move,
            evalBefore: before,
            evalAfter: graded.after,
            notation,
            chess960,
          })
        : undefined,
    [done, graded, line, ply, before, notation, chess960],
  );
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
          orientation={turnOf(fromFen)}
          turnColor={turnOf(node.fen)}
          check={isCheck(node.fen)}
          dests={dests}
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
      {ex ? (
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
              <Link to={`/game/${game.id}?ply=${ply - 1}`} className={controls.secondary}>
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
function SessionSummary({ session, practice }: { session: TrainingSession; practice: boolean }) {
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
      <Link to={practice ? '/profile' : '/'} className={`${controls.primary} ${styles.end}`}>
        {practice ? t('train.toProfile') : t('train.home')}
      </Link>
    </section>
  );
}

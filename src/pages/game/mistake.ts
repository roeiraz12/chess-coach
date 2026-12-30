/**
 * The user's mistake as the exercise shows it, shared by the game screen and the daily review
 * (A4.2–A4.3): what was played, what was better, and the explanation after the exercise.
 */
import type { BetterMove } from '../../components/BetterCard/BetterCard';
import { badgeOf } from '../../components/GradeBadge/badges';
import { isMistakeOrWorse } from '../../services/analysis/grade';
import { evalText } from '../../services/analysis/format';
import { LEVEL_ORDER } from '../../services/engine/config';
import { explain, type ExplanationField } from '../../services/explain/explain';
import { playLine, turnOf } from '../../services/game/position';
import { winPct } from '../../services/engine/uci';
import { displaySan } from '../../services/pgn/notation';
import type { TreeNode } from '../../services/pgn/tree';
import type {
  Color,
  GameAnalysis,
  MoveAnalysis,
  MoveNotation,
  PositionEval,
  TrainingItem,
} from '../../model/types';

/** How much of the engine's line "what was better?" keeps: 3 moves a side (A3). */
const BETTER_PLIES = 6;

/** What the explanation card shows after an exercise: the card above has the moves and evals. */
const AFTER_EXERCISE = new Set<ExplanationField['field']>(['why', 'idea', 'principle', 'question']);

interface MistakeInput {
  line: TreeNode[];
  /** The mistake's ply on the main line. */
  ply: number;
  move: MoveAnalysis | undefined;
  userColor: Color | null;
  notation: MoveNotation;
  chess960: boolean;
}

/** The user's own mistake at `ply`, or undefined if it is not one. */
export function betterMoveOf({
  line,
  ply,
  move,
  userColor,
  notation,
  chess960,
}: MistakeInput): (BetterMove & { ucis: string[] }) | undefined {
  if (ply <= 0) return undefined;
  const before = line[ply - 1];
  const played = line[ply];
  const kind = badgeOf(move);
  if (!before || !played || !move?.classification || !kind) return undefined;
  if (!isMistakeOrWorse(move.classification) || userColor !== turnOf(before.fen)) return undefined;
  // The engine's own move graded a mistake (evals from separate searches disagree): the card
  // would compare the move with itself. The grade stays, Lichess-style (owner's decision).
  if (move.playedUci === move.bestUci) return undefined;
  const ucis = move.bestLineUci.slice(0, BETTER_PLIES);
  const best = playLine(before, ucis.slice(0, 1), chess960, 'best')[0];
  if (!best) return undefined;
  return {
    grade: kind,
    played: displaySan(played.san, notation),
    playedEval: evalText(move.evalAfter),
    best: displaySan(best.san, notation),
    bestEval: evalText(move.evalBefore),
    ucis,
  };
}

/** What the daily review needs to run one saved mistake as an exercise. */
export interface MistakeExercise {
  better: BetterMove;
  /** The position before the mistake: its best move is the exercise's solution. */
  before: PositionEval;
  /** For the explanation: only when an analysis still grades the move a mistake. */
  graded?: { move: MoveAnalysis; after: PositionEval | undefined };
}

/**
 * The exercise of a saved mistake: from the deepest finished analysis that calls the move a
 * mistake. Levels disagree sometimes, and a deeper one that came later may not; the exercise
 * still stands, so then the deepest analysis gives the evals, and the item's saved solution
 * stands in when that analysis likes the played move best. Undefined: nothing to practise with.
 */
export function mistakeExercise({
  item,
  line,
  analyses,
  notation,
  chess960,
}: {
  item: Pick<TrainingItem, 'solutionUci'> & { sourcePly: number };
  line: TreeNode[];
  analyses: GameAnalysis[];
  notation: MoveNotation;
  chess960: boolean;
}): MistakeExercise | undefined {
  const ply = item.sourcePly;
  const from = line[ply - 1];
  const played = line[ply];
  if (!from || !played) return undefined;
  const deepestFirst = analyses
    .filter((a) => a.status === 'complete' && a.positions[ply - 1])
    .sort((a, b) => LEVEL_ORDER.indexOf(b.profile) - LEVEL_ORDER.indexOf(a.profile));
  for (const a of deepestFirst) {
    const move = a.moves[ply - 1];
    const userColor = turnOf(from.fen);
    const better = betterMoveOf({ line, ply, move, userColor, notation, chess960 });
    if (better && move)
      return { better, before: a.positions[ply - 1]!, graded: { move, after: a.positions[ply] } };
  }

  const position = deepestFirst[0]?.positions[ply - 1];
  const solution = [position?.bestUci, ...item.solutionUci].find(
    (uci) => uci && uci !== played.uci,
  );
  const best = solution && playLine(from, [solution], chess960, 'best')[0];
  if (!position || !best) return undefined;
  const own = solution === position.bestUci;
  const saved = position.lines?.find((l) => l.uciMoves[0] === solution);
  const before: PositionEval = own
    ? position
    : {
        ...position,
        bestUci: solution,
        lineUci: saved?.uciMoves ?? [solution],
        ...(saved ? { eval: saved.eval, winPct: winPct(saved.eval) } : {}),
      };
  const after = deepestFirst[0]!.positions[ply];
  return {
    better: {
      grade: 'mistake',
      played: displaySan(played.san, notation),
      playedEval: after && evalText(after.eval),
      best: displaySan(best.san, notation),
      bestEval: own || saved ? evalText(before.eval) : undefined,
    },
    before,
  };
}

/** The explanation after the exercise: from "why" down only (owner's feedback). */
export function exerciseExplanation(
  i: Omit<MistakeInput, 'userColor'> & {
    evalBefore: PositionEval | undefined;
    evalAfter: PositionEval | undefined;
  },
): ExplanationField[] | undefined {
  const before = i.line[i.ply - 1];
  const played = i.line[i.ply];
  if (!before || !played || !i.evalBefore || !i.evalAfter || !i.move) return undefined;
  return explain({
    before,
    played,
    evalBefore: i.evalBefore,
    evalAfter: i.evalAfter,
    move: i.move,
    notation: i.notation,
    chess960: i.chess960,
  }).filter((f) => AFTER_EXERCISE.has(f.field));
}

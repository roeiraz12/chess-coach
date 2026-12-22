/**
 * The user's mistake as the exercise shows it, shared by the game screen and the daily review
 * (A4.2–A4.3): what was played, what was better, and the explanation after the exercise.
 */
import type { BetterMove } from '../../components/BetterCard/BetterCard';
import { badgeOf } from '../../components/GradeBadge/badges';
import { isMistakeOrWorse } from '../../services/analysis/grade';
import { evalText } from '../../services/analysis/format';
import { explain, type ExplanationField } from '../../services/explain/explain';
import { playLine, turnOf } from '../../services/game/position';
import { displaySan } from '../../services/pgn/notation';
import type { TreeNode } from '../../services/pgn/tree';
import type { Color, MoveAnalysis, MoveNotation, PositionEval } from '../../model/types';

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

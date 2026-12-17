/**
 * Move grades and Lichess-style Accuracy (spec 6.2, 7; ADR-0009).
 *
 * Everything is on one scale, the mover's win% (0–100), so a grade and the accuracy never
 * disagree. Pure functions of saved evaluations: no engine, so a new version of the rules can
 * grade old analyses again.
 *
 * Accuracy follows the method Lichess describes (win% → accuracy per move → a game score that
 * averages a volatility-weighted mean and a harmonic mean). Written from that description and the
 * published constants, not from Lichess code. Checked against Lichess's own numbers in
 * grade.test.ts (golden games).
 */
import type { Classification, Color, EngineLine, PositionEval, Uci } from '../../model/types';
import { winPct } from '../engine/uci';

/** Drop in the mover's win% (points, 0–100). Lichess: 0.1 / 0.2 / 0.3 on its −1…1 scale. */
export const GRADE = {
  inaccuracy: 5,
  mistake: 10,
  blunder: 15,
  /** Below the inaccuracy line: nearly as good as the engine's move (which alone is "best"). */
  excellent: 2.5,
  /** Missed win (a mark, not a grade): the mover was winning, at least this, and is not any more. */
  winning: 80,
  winningAfter: 60,
  /**
   * Mate rules, in centipawns from the mover's side (Lichess's published behaviour): allowing a
   * forced mate is a blunder, or less when the mover was lost already; letting a forced mate go
   * is a blunder, or less when the mover is still winning big.
   */
  mateCpInaccuracy: 1000,
  mateCpMistake: 700,
} as const;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The mover's win%, from White's. */
export const forMover = (whiteWinPct: number, mover: Color) =>
  mover === 'white' ? whiteWinPct : 100 - whiteWinPct;

/** Accuracy of one move, 0–100, from the mover's win% before and after. */
export function moveAccuracy(before: number, after: number): number {
  if (after >= before) return 100;
  const raw =
    103.1668100711649 * Math.exp(-0.04354415386753951 * (before - after)) - 3.166924740191411;
  return clamp(raw + 1, 0, 100); // +1: the analysis is not perfect
}

function stdDev(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}

/**
 * Accuracy of each side for a game: `whiteWinPcts` holds White's win% for every position,
 * the start included (index = ply). Each move counts by how much the position around it swings:
 * calm moments weigh little, sharp ones a lot.
 */
export function gameAccuracy(
  whiteWinPcts: number[],
  startColor: Color = 'white',
): { white?: number; black?: number } {
  const n = whiteWinPcts.length;
  if (n < 2) return {};
  const size = clamp(Math.floor((n - 1) / 10), 2, 8);
  const first = whiteWinPcts.slice(0, size);
  const windows: number[][] = Array.from({ length: Math.max(0, size - 2) }, () => first);
  if (n <= size) windows.push(whiteWinPcts);
  else for (let i = 0; i + size <= n; i++) windows.push(whiteWinPcts.slice(i, i + size));
  const weights = windows.map((w) => clamp(stdDev(w), 0.5, 12));

  const per: Record<Color, { acc: number; weight: number }[]> = { white: [], black: [] };
  for (let i = 0; i + 1 < n && i < weights.length; i++) {
    const mover: Color = (i % 2 === 0) === (startColor === 'white') ? 'white' : 'black';
    const acc = moveAccuracy(
      forMover(whiteWinPcts[i]!, mover),
      forMover(whiteWinPcts[i + 1]!, mover),
    );
    per[mover].push({ acc, weight: weights[i]! });
  }

  const score = (moves: { acc: number; weight: number }[]) => {
    if (moves.length === 0) return undefined;
    const weighted =
      moves.reduce((a, m) => a + m.acc * m.weight, 0) / moves.reduce((a, m) => a + m.weight, 0);
    const harmonic = moves.length / moves.reduce((a, m) => a + 1 / m.acc, 0); // a 0 makes it 0
    return (weighted + harmonic) / 2;
  };
  return { white: score(per.white), black: score(per.black) };
}

export interface GradeInput {
  mover: Color;
  before: PositionEval;
  after: PositionEval;
  playedUci: Uci;
  isBook: boolean;
}

export interface Grade {
  classification: Classification;
  /** The only good move here (pass-2 lines show every other one loses a mistake's worth). */
  isOnlyMove: boolean;
  /** A won position let go (owner's decision: a mark on top of the grade, like an only move). */
  isMissedWin: boolean;
  /** How much the move cost the mover, in win% points (never below 0). */
  drop: number;
}

/** The mover's win% if the mover plays the line (White's eval → the mover's win%). */
const lineWinPct = (line: EngineLine, mover: Color) => forMover(winPct(line.eval), mover);

/**
 * The only move: the move played is the engine's best, and every other line from pass 2 is at
 * least a mistake worse. Needs pass-2 lines; a position with one legal move does not count
 * (nothing to find).
 */
function onlyMove(input: GradeInput): boolean {
  const lines = input.before.lines;
  if (!lines || lines.length < 2 || input.before.bestUci !== input.playedUci) return false;
  const [best, ...others] = lines.map((l) => lineWinPct(l, input.mover));
  return others.every((w) => best! - w >= GRADE.mistake);
}

export function gradeMove(input: GradeInput): Grade {
  const before = forMover(input.before.winPct, input.mover);
  const after = forMover(input.after.winPct, input.mover);
  const drop = Math.max(0, before - after);
  const isOnlyMove = onlyMove(input);
  const isMissedWin =
    !input.isBook &&
    before >= GRADE.winning &&
    after <= GRADE.winningAfter &&
    drop >= GRADE.mistake;
  const grade = (classification: Classification): Grade => ({
    classification,
    isOnlyMove,
    isMissedWin,
    drop,
  });
  // No error: how close to the best move it was. ★ only for the engine's own move, the one its
  // arrow shows (owner's feedback: a different move with ★ next to the arrow confused).
  const fine = () => {
    if (input.playedUci === input.before.bestUci) return grade('best');
    if (drop < GRADE.excellent) return grade('excellent');
    return grade('good');
  };

  if (input.isBook) return grade('book');

  // With a forced mate on either side, Lichess judges by the mate rules only (owner's decision:
  // grade like Lichess, so that only depth and the net make a difference).
  const mateBefore = mateFor(input.before, input.mover);
  const mateAfter = mateFor(input.after, input.mover);
  if (mateBefore || mateAfter) {
    if (!mateBefore && mateAfter === 'loss') {
      // Allowed a forced mate: less bad when the mover was lost already.
      const cp = moverCp(input.before, input.mover);
      if (cp <= -GRADE.mateCpInaccuracy) return grade('inaccuracy');
      if (cp <= -GRADE.mateCpMistake) return grade('mistake');
      return grade('blunder');
    }
    if (mateBefore === 'win' && mateAfter !== 'win') {
      // Let a forced mate go: less bad when still winning big.
      if (mateAfter === 'loss') return grade('blunder');
      const cp = moverCp(input.after, input.mover);
      if (cp >= GRADE.mateCpInaccuracy) return grade('inaccuracy');
      if (cp >= GRADE.mateCpMistake) return grade('mistake');
      return grade('blunder');
    }
    return fine(); // a mate kept, delayed, or still coming against the mover: no error
  }

  if (drop >= GRADE.blunder) return grade('blunder');
  if (drop >= GRADE.mistake) return grade('mistake');
  if (drop >= GRADE.inaccuracy) return grade('inaccuracy');
  return fine();
}

/** A forced mate in the position, from the mover's side; a mate on the board counts too. */
function mateFor(p: PositionEval, mover: Color): 'win' | 'loss' | null {
  if (p.eval.kind !== 'mate') return null;
  const whiteMates = p.eval.value === 0 ? p.winPct > 50 : p.eval.value > 0;
  return whiteMates === (mover === 'white') ? 'win' : 'loss';
}

/** The eval in centipawns from the mover's side (a mate counts as ±1000 here, never used). */
function moverCp(p: PositionEval, mover: Color): number {
  const cp = p.eval.kind === 'cp' ? p.eval.value : Math.sign(p.eval.value) * 1000;
  return mover === 'white' ? cp : -cp;
}

/** A grade that counts as a mistake for "what was better?" (a missed win is one of these too). */
export const isMistakeOrWorse = (c: Classification | undefined) =>
  c === 'mistake' || c === 'blunder';

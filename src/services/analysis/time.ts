/**
 * Time per move from the PGN clocks (%clk), and time pressure (spec 6.5, A3.2).
 * Pure: the clocks are on the game tree, the time control on the game.
 */
import type { TreeNode } from '../pgn/tree';
import { TIME_MARKS, TIME_PRESSURE } from '../engine/config';

export interface TimeControl {
  baseMs: number;
  incrementMs: number;
}

/** "600" or "180+2" (seconds). Daily games ("1/259200") and unknown ones have no clock to read. */
export function parseTimeControl(tc: string | undefined): TimeControl | null {
  const m = tc ? /^(\d+)(?:\+(\d+))?$/.exec(tc) : null;
  if (!m) return null;
  return { baseMs: Number(m[1]) * 1000, incrementMs: Number(m[2] ?? 0) * 1000 };
}

export interface MoveTime {
  /** How long the mover thought: the clock before, plus the increment, minus the clock after. */
  spentMs: number;
  /** The mover's clock before the move was under the time-pressure line. */
  underPressure: boolean;
}

/** The clock under which a player is in time pressure for this time control. */
export const pressureLineMs = (tc: TimeControl) =>
  Math.max(tc.baseMs * TIME_PRESSURE.fraction, TIME_PRESSURE.minMs);

/**
 * For every move of the main line (index = ply − 1): its time, or null when a clock is missing.
 * `line[0]` is the start. Each side's first move starts from the base time.
 */
export function moveTimes(line: TreeNode[], tc: TimeControl | null): (MoveTime | null)[] {
  if (!tc) return line.slice(1).map(() => null);
  const pressure = pressureLineMs(tc);
  return line.slice(1).map((node, i) => {
    const ply = i + 1;
    const after = node.clockMs;
    const before = ply <= 2 ? tc.baseMs : line[ply - 2]!.clockMs;
    if (after === undefined || before === undefined) return null;
    return {
      spentMs: Math.max(0, before + tc.incrementMs - after),
      underPressure: before < pressure,
    };
  });
}

/** A move worth marking on the time chart (TIME_MARKS). */
export type TimeMark = 'rushed' | 'long';

export interface MarkInput {
  ply: number;
  isUserMove: boolean;
  isBook: boolean;
  timeSpentMs?: number;
  underTimePressure: boolean | null;
  /** What the move cost its mover, in win% points. */
  drop: number;
  /** The mover had only one legal move: nothing to think about. */
  forced: boolean;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

/**
 * The user's rushed mistakes and long thinks that still went wrong (owner's choice, A3.2).
 * Time pressure has its own color and is left out here, like book moves and forced moves.
 */
export function timeMarks(moves: MarkInput[], tc: TimeControl | null): Map<number, TimeMark> {
  const mine = moves.filter((m) => m.isUserMove && m.timeSpentMs !== undefined);
  const normal = mine.filter((m) => !m.isBook && m.underTimePressure === false);
  const usual =
    normal.length >= TIME_MARKS.minMovesForMedian || !tc
      ? median(normal.map((m) => m.timeSpentMs!).concat(normal.length ? [] : [10_000]))
      : tc.baseMs / 60;
  const rushedLine = Math.max(usual * TIME_MARKS.rushedFraction, TIME_MARKS.rushedMinMs);
  const longLine = Math.max(usual * TIME_MARKS.longFraction, TIME_MARKS.longMinMs);

  const marks: { ply: number; mark: TimeMark; drop: number }[] = [];
  for (const m of normal) {
    if (m.forced || m.drop < TIME_MARKS.minDrop) continue;
    const spent = m.timeSpentMs!;
    const early = m.ply <= TIME_MARKS.earlyPlies;
    if (spent <= rushedLine && (!early || m.drop >= TIME_MARKS.earlyMinDrop)) {
      marks.push({ ply: m.ply, mark: 'rushed', drop: m.drop });
    } else if (spent >= longLine) {
      marks.push({ ply: m.ply, mark: 'long', drop: m.drop });
    }
  }
  marks.sort((a, b) => b.drop - a.drop || a.ply - b.ply);
  return new Map(marks.slice(0, TIME_MARKS.maxMarks).map((m) => [m.ply, m.mark]));
}

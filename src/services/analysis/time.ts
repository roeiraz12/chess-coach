/**
 * Time per move from the PGN clocks (%clk), and time pressure (spec 6.5, A3.2).
 * Pure: the clocks are on the game tree, the time control on the game.
 */
import type { TreeNode } from '../pgn/tree';
import { TIME_PRESSURE } from '../engine/config';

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

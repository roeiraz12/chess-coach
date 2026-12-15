import type { Color, GameAnalysis } from '../../model/types';
import { badgeOf, type BadgeKind } from '../GradeBadge/badges';

/** The order of the summary's grid: good grades first, then the mistakes (lesson 11). */
export const SUMMARY_KINDS: BadgeKind[] = [
  'book',
  'best',
  'only-move',
  'excellent',
  'good',
  'inaccuracy',
  'mistake',
  'blunder',
  'missed-win',
];

export interface SideSummary {
  accuracy?: number;
  counts: Record<BadgeKind, number>;
}

/**
 * How many moves of each grade one side played, and its accuracy.
 * `startColor` moves at ply 1 (White, unless the game starts from a set-up position).
 */
export function sideSummary(analysis: GameAnalysis, side: Color, startColor: Color): SideSummary {
  const counts = Object.fromEntries(SUMMARY_KINDS.map((k) => [k, 0])) as Record<BadgeKind, number>;
  for (const move of analysis.moves) {
    const mover = move.ply % 2 === 1 ? startColor : startColor === 'white' ? 'black' : 'white';
    const kind = mover === side ? badgeOf(move) : undefined;
    if (kind) counts[kind]++;
  }
  return {
    accuracy: side === 'white' ? analysis.accuracyWhite : analysis.accuracyBlack,
    counts,
  };
}

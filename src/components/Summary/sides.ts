import type { Color, GameAnalysis } from '../../model/types';
import { badgeOf, type BadgeKind } from '../GradeBadge/badges';

/** How many moves of each grade one side played, and its accuracy. */
export interface SideSummary {
  accuracy?: number;
  counts: Record<BadgeKind, number>;
}

const KINDS: BadgeKind[] = [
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

/** `startColor` moves at ply 1 (White, unless the game starts from a set-up position). */
export function sideSummary(analysis: GameAnalysis, side: Color, startColor: Color): SideSummary {
  const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<BadgeKind, number>;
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

/** One line of the summary: a grade and how many moves of it each side played. */
export interface SummaryRow {
  kind: BadgeKind;
  mine: number;
  theirs: number;
}

/**
 * Only what matters (owner's choice): best moves always (an only move is a best move too),
 * a missed win and a blunder only when one of the sides had one.
 */
export function keyRows(mine: SideSummary, theirs: SideSummary): SummaryRow[] {
  const best = (s: SideSummary) => s.counts.best + s.counts['only-move'];
  const rows: SummaryRow[] = [{ kind: 'best', mine: best(mine), theirs: best(theirs) }];
  for (const kind of ['missed-win', 'blunder'] as const) {
    if (mine.counts[kind] + theirs.counts[kind] > 0) {
      rows.push({ kind, mine: mine.counts[kind], theirs: theirs.counts[kind] });
    }
  }
  return rows;
}

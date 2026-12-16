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
    if (mover !== side || !move.classification) continue;
    // Grades as Lichess counts them; an only move has its own row instead of best's, and a
    // missed win is counted on top of its mistake or blunder.
    if (badgeOf(move) === 'only-move') counts['only-move']++;
    else counts[move.classification]++;
    if (move.isMissedWin) counts['missed-win']++;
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
 * Only what matters (owner's choice): best moves always; an only move, a missed win and a
 * blunder only when one of the sides had one. An only move has its own row, apart from best.
 */
export function keyRows(mine: SideSummary, theirs: SideSummary): SummaryRow[] {
  const rows: SummaryRow[] = [{ kind: 'best', mine: mine.counts.best, theirs: theirs.counts.best }];
  for (const kind of ['only-move', 'missed-win', 'blunder'] as const) {
    if (mine.counts[kind] + theirs.counts[kind] > 0) {
      rows.push({ kind, mine: mine.counts[kind], theirs: theirs.counts[kind] });
    }
  }
  return rows;
}

/**
 * Every other grade either side played (owner's choice): under the key rows, seen by scrolling.
 * A grade that is 0 for both sides is left out.
 */
export function otherRows(mine: SideSummary, theirs: SideSummary): SummaryRow[] {
  const shown = new Set(keyRows(mine, theirs).map((r) => r.kind));
  return KINDS.filter(
    (kind) => !shown.has(kind) && mine.counts[kind] + theirs.counts[kind] > 0,
  ).map((kind) => ({ kind, mine: mine.counts[kind], theirs: theirs.counts[kind] }));
}

import type { Classification, MoveAnalysis } from '../../model/types';
import type { StringKey } from '../../i18n/t';

/** A grade as a badge: the seven classifications, plus the marks "only move" and "missed win". */
export type BadgeKind = Classification | 'only-move' | 'missed-win';

/**
 * The badge a graded move shows. The marks say more than the grade under them: a missed win's
 * ✕ replaces its ?/?? (it is still counted as a mistake or blunder), and an only move's "!"
 * replaces the ★ (an only move is the engine's best with no good alternative).
 */
export function badgeOf(
  move: Pick<MoveAnalysis, 'classification' | 'isOnlyMove' | 'isMissedWin'> | undefined,
) {
  if (!move?.classification) return undefined;
  if (move.isMissedWin) return 'missed-win';
  if (move.isOnlyMove && move.classification === 'best') return 'only-move';
  return move.classification;
}

/**
 * Our own drawings and colors (lesson 11; spec 6.2 and 19: nothing taken from Chess.com).
 * Bad moves get the warm scale amber → orange → red; no purple (lesson 4).
 */
const COLOR: Record<BadgeKind, string> = {
  book: '#8a6d4b',
  best: '#2f5d50',
  'only-move': '#1f6f8b',
  excellent: '#3f8a6e',
  good: '#7d8a82',
  inaccuracy: '#d39b12',
  mistake: '#e0711a',
  blunder: '#c4302b',
  'missed-win': '#7a2a1a',
};

export const BADGE_LABEL: Record<BadgeKind, StringKey> = {
  book: 'grade.book',
  best: 'grade.best',
  'only-move': 'grade.onlyMove',
  excellent: 'grade.excellent',
  good: 'grade.good',
  inaccuracy: 'grade.inaccuracy',
  mistake: 'grade.mistake',
  blunder: 'grade.blunder',
  'missed-win': 'grade.missedWin',
};

/** A five-pointed star around (50, 52). */
const STAR = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 === 0 ? 34 : 14;
  const a = (Math.PI / 5) * i - Math.PI / 2;
  return `${(50 + r * Math.cos(a)).toFixed(1)},${(52 + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

// direction="ltr": inside the RTL page "?!" would be drawn as "!?" (lesson 3).
const text = (s: string, size: number) =>
  `<text x="50" y="53" direction="ltr" text-anchor="middle" dominant-baseline="central" fill="#fff" ` +
  `font-family="Arial, sans-serif" font-weight="700" font-size="${size}">${s}</text>`;

const SYMBOL: Record<BadgeKind, string> = {
  book: '<path fill="#fff" d="M18 30 Q34 22 48 31 V75 Q34 67 18 74 Z M52 31 Q66 22 82 30 V74 Q66 67 52 75 Z"/>',
  best: `<polygon fill="#fff" points="${STAR}"/>`,
  'only-move': text('!', 64),
  excellent:
    '<path fill="#fff" d="M22 46 H34 V78 H22 Z M38 46 L50 24 Q55 17 61 21 Q66 25 62 38 H76 Q84 40 82 49 L78 71 Q76 78 69 78 H38 Z"/>',
  good: '<path fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" d="M28 52 L44 68 L73 35"/>',
  inaccuracy: text('?!', 50),
  mistake: text('?', 64),
  blunder: text('??', 50),
  'missed-win':
    '<path fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" d="M33 33 L67 67 M67 33 L33 67"/>',
};

/** The badge as SVG markup in a 100×100 box: shared by the move list and the board. */
export function badgeSvg(kind: BadgeKind): string {
  return (
    `<circle cx="50" cy="50" r="46" fill="${COLOR[kind]}" stroke="#fff" stroke-width="6"/>` +
    SYMBOL[kind]
  );
}

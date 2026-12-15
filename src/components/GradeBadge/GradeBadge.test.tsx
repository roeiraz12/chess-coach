import { render, screen } from '@testing-library/react';
import { parseGames } from '../../services/pgn/parse';
import { mainline } from '../../services/pgn/tree';
import { MoveList } from '../MoveList/MoveList';
import { badgeOf, badgeSvg, type BadgeKind } from './badges';

describe('grade badges', () => {
  it('turns a graded move into a badge; an only move shows "!" instead of ★', () => {
    expect(badgeOf(undefined)).toBeUndefined();
    expect(badgeOf({ classification: undefined, isOnlyMove: false })).toBeUndefined();
    expect(badgeOf({ classification: 'mistake', isOnlyMove: false })).toBe('mistake');
    expect(badgeOf({ classification: 'best', isOnlyMove: true })).toBe('only-move');
    expect(badgeOf({ classification: 'blunder', isOnlyMove: true })).toBe('blunder');
  });

  it('draws every kind in its own color, never purple', () => {
    const kinds: BadgeKind[] = [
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
    const fills = kinds.map((k) => /fill="(#[0-9a-f]{6})"/.exec(badgeSvg(k))![1]!);
    expect(new Set(fills).size).toBe(kinds.length);
    for (const hex of fills) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(r! > g! && b! > g!).toBe(false); // purple = red and blue over green
    }
  });

  it('shows the badge after each graded move in the move list, named in Hebrew', () => {
    const parsed = parseGames('1. e4 e5 2. Qh5 Nc6 *')[0]!;
    if (!parsed.ok) throw new Error('parse');
    const [, e4, e5, qh5] = mainline(parsed.tree);
    const grades: Record<string, BadgeKind> = {
      [e4!.id]: 'book',
      [e5!.id]: 'book',
      [qh5!.id]: 'inaccuracy',
    };
    render(
      <MoveList
        tree={parsed.tree}
        free={null}
        cursor={parsed.tree.rootId}
        notation="san"
        onSelect={() => {}}
        badgeOf={(id) => grades[id]}
      />,
    );
    expect(screen.getAllByRole('img', { name: 'מסע ספר' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Qh5.*אי-דיוק/ })).toBeInTheDocument();
    expect(screen.getAllByRole('img')).toHaveLength(3); // Nc6 has no grade yet
  });
});

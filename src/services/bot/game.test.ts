import { endOf, newGame, nodesOf, takeback, withMove, type BotGame } from './game';

const game = (moves: string[], userColor: 'white' | 'black' = 'white'): BotGame => ({
  ...newGame({ level: 3, color: userColor, safety: true }, new Date('2026-12-24T10:00:00Z')),
  moves,
});

describe('a game against the bot', () => {
  it('plays legal moves only, promotion included', () => {
    expect(withMove(game([]), 'e2e4')?.moves).toEqual(['e2e4']);
    expect(withMove(game([]), 'e2e5')).toBeNull();
    const promo = { ...game([]), startFen: '8/P6k/8/8/8/8/8/K7 w - - 0 1' };
    expect(withMove(promo, 'a7a8')?.moves).toEqual(['a7a8q']);
  });

  it('"back" undoes the bot\'s answer and the user\'s move', () => {
    expect(takeback(game(['e2e4', 'e7e5'])).moves).toEqual([]);
    expect(takeback(game(['e2e4', 'e7e5', 'g1f3'])).moves).toEqual(['e2e4', 'e7e5']);
    // The user is Black: back to Black's turn after White's first move.
    expect(takeback(game(['e2e4', 'e7e5', 'g1f3', 'b8c6'], 'black')).moves).toEqual([
      'e2e4',
      'e7e5',
      'g1f3',
    ]);
    // Nothing to undo yet.
    expect(takeback(game([])).moves).toEqual([]);
    expect(takeback(game(['e2e4'], 'black')).moves).toEqual(['e2e4']);
  });

  it('knows mate, stalemate and repetition', () => {
    const mate = nodesOf(game(['f2f3', 'e7e5', 'g2g4', 'd8h4']));
    expect(endOf(mate)).toEqual({ result: '0-1', reason: 'mate', winner: 'black' });
    const stalemate = nodesOf({ startFen: 'k7/2Q5/8/8/8/8/8/7K b - - 0 1', moves: [] });
    expect(endOf(stalemate)?.reason).toBe('stalemate');
    const rep = nodesOf(game(['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']));
    expect(endOf(rep)?.reason).toBe('repetition');
    expect(endOf(nodesOf(game(['e2e4'])))).toBeUndefined();
  });

  it('"random" picks a color at the start', () => {
    expect(
      newGame({ level: 1, color: 'random', safety: false }, new Date(), () => 0.9).userColor,
    ).toBe('black');
  });
});

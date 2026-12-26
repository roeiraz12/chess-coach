import {
  clockLeft,
  endOf,
  newGame,
  nodesOf,
  resume,
  takeback,
  timeEnd,
  withFlag,
  withMove,
  type BotGame,
} from './game';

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

  it('"back" undoes one move, and the bot waits', () => {
    expect(takeback(game(['e2e4', 'e7e5']))).toMatchObject({ moves: ['e2e4'], paused: true });
    expect(takeback(game(['e2e4'])).moves).toEqual([]);
    // Nothing to undo yet.
    expect(takeback(game([]))).toMatchObject({ moves: [] });
    expect(takeback(game([])).paused).toBeUndefined();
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

  it('on the clock: the side to move loses time, a move keeps what is left', () => {
    let g = newGame({ level: 3, color: 'white', safety: true, minutes: 5 }, new Date(0));
    expect(g.clock).toEqual({ initialMs: 300_000, left: [], since: 0 });
    expect(clockLeft(g, 'white', 10_000)).toBe(290_000);
    expect(clockLeft(g, 'black', 10_000)).toBe(300_000);
    g = withMove(g, 'e2e4', 10_000)!;
    g = withMove(g, 'e7e5', 12_000)!;
    expect(g.clock?.left).toEqual([290_000, 298_000]);
    expect(clockLeft(g, 'white', 15_000)).toBe(287_000);
    // Back: the bot's move is undone; the bot waits and its clock stands.
    g = takeback(g, 20_000);
    expect(g.clock?.left).toEqual([290_000]);
    expect(clockLeft(g, 'black', 50_000)).toBe(300_000);
    g = resume(g, 50_000);
    expect(clockLeft(g, 'black', 51_000)).toBe(299_000);
  });

  it('a side out of time loses', () => {
    const g = newGame({ level: 3, color: 'white', safety: true, minutes: 5 }, new Date(0));
    expect(withFlag(g, 299_999)).toBeUndefined();
    const flagged = withFlag(g, 300_000)!;
    expect(timeEnd(flagged)).toEqual({ result: '0-1', reason: 'time', winner: 'black' });
    expect(clockLeft(flagged, 'white', 400_000)).toBe(0);
    expect(timeEnd(newGame({ level: 3, color: 'white', safety: true }))).toBeUndefined();
  });
});

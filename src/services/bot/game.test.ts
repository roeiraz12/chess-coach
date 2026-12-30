import {
  clockLeft,
  comeBack,
  endOf,
  gameEnd,
  isOpenGame,
  loadBotGame,
  newGame,
  nodesOf,
  resign,
  resume,
  saveBotGame,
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

describe('the end of a game against the bot', () => {
  const timed = (moves: string[], left: number[], since: number): BotGame => ({
    ...game(moves),
    clock: { initialMs: 300_000, left, since },
  });

  it('giving up loses, for either color, and nothing can be played after it', () => {
    expect(gameEnd(resign(game(['e2e4'])))).toEqual({
      result: '0-1',
      reason: 'resign',
      winner: 'black',
    });
    expect(gameEnd(resign(game(['e2e4'], 'black')))?.result).toBe('1-0');
    expect(withMove(resign(game(['e2e4'])), 'e7e5')).toBeNull();
  });

  it('"back" opens the game again: no flag, no saved copy, time to play', () => {
    const flagged = withFlag(timed(['e2e4', 'e7e5'], [290_000, 280_000], 0), 300_000)!;
    const back = takeback({ ...flagged, savedGameId: 'old' }, 400_000);
    expect(back).toMatchObject({ moves: ['e2e4'], paused: true, clock: { left: [290_000] } });
    expect(back.savedGameId).toBeUndefined();
    expect(gameEnd(back)).toBeUndefined();
    // Out of time before the first move: the time comes back.
    const start = takeback(withFlag(timed([], [], 0), 300_000)!, 400_000);
    expect(clockLeft(start, 'white', 401_000)).toBe(299_000);
  });

  it('"back" after giving up takes back only that', () => {
    const back = takeback({ ...resign(game(['e2e4', 'e7e5'])), savedGameId: 'old' });
    expect(back.moves).toEqual(['e2e4', 'e7e5']);
    expect(back.savedGameId).toBeUndefined();
    expect(gameEnd(back)).toBeUndefined();
  });

  it('a move after the time ran out does not count', () => {
    const late = withMove(timed(['e2e4', 'e7e5'], [1_000, 280_000], 0), 'g1f3', 2_000)!;
    expect(late.moves).toEqual(['e2e4', 'e7e5']);
    expect(gameEnd(late)?.reason).toBe('time');
  });

  it("coming back: the bot's clock starts its move again, the user's kept running", () => {
    expect(clockLeft(comeBack(timed(['e2e4'], [290_000], 0), 900_000), 'black', 901_000)).toBe(
      299_000,
    );
    const mine = timed(['e2e4', 'e7e5'], [290_000, 280_000], 0);
    expect(comeBack(mine, 900_000)).toBe(mine);
  });

  it('knows whether a stored game can go on', () => {
    expect(isOpenGame(game(['e2e4']))).toBe(true);
    expect(isOpenGame(game(['f2f3', 'e7e5', 'g2g4', 'd8h4']))).toBe(false);
    expect(isOpenGame(resign(game(['e2e4'])))).toBe(false);
    // The user's time ran out while the page was closed; the bot's stood.
    expect(isOpenGame(timed(['e2e4', 'e7e5'], [290_000, 280_000], 0))).toBe(false);
    expect(isOpenGame(timed(['e2e4'], [290_000], 0))).toBe(true);
  });
});

describe('the game on the device', () => {
  const KEY = 'chess-coach:bot-game';
  afterEach(() => localStorage.clear());

  it('comes back as it was', () => {
    const g = { ...newGame({ level: 9, color: 'black', safety: false, minutes: 5 }) };
    saveBotGame(g);
    expect(loadBotGame()).toEqual(g);
  });

  it.each([
    ['not JSON', '{'],
    ['no game', '{}'],
    ['not an object', '7'],
    ['no moves', JSON.stringify({ ...game([]), moves: undefined })],
    ['a level that does not exist', JSON.stringify({ ...game([]), level: 12 })],
    ['a broken position', JSON.stringify({ ...game([]), startFen: 'x' })],
    ['a move that is not legal', JSON.stringify(game(['e2e4', 'e2e4']))],
    ['a broken clock', JSON.stringify({ ...game([]), clock: { initialMs: 1 } })],
  ])('is ignored when it is damaged: %s', (_name, raw) => {
    localStorage.setItem(KEY, raw);
    expect(loadBotGame()).toBeNull();
  });
});

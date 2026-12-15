import type { Game } from '../../model/types';
import {
  activeFilterCount,
  filterGames,
  NO_LIBRARY_FILTERS,
  type LibrarySort,
  opponentOf,
  outcomeOf,
  pgnFileName,
} from './library';

function game(id: string, extra: Partial<Game>): Game {
  return {
    id,
    pgnOriginal: '',
    pgnHash: id,
    source: 'file',
    platform: 'chess.com',
    white: 'me',
    black: 'rival',
    userColor: 'white',
    result: '1-0',
    date: '2026-11-10T10:00:00.000Z',
    speed: 'rapid',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    ownerId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...extra,
  };
}

const games = [
  game('a', {}),
  game('b', {
    white: 'Alice',
    black: 'me',
    userColor: 'black',
    result: '1-0',
    speed: 'blitz',
    date: '2026-10-05T10:00:00.000Z',
  }),
  game('c', { result: '1/2-1/2', date: '2026-11-20T10:00:00.000Z' }),
  game('d', { userColor: null, white: 'x', black: 'y', date: null }),
];

describe('library', () => {
  it('knows the outcome and the opponent from my side', () => {
    expect(outcomeOf(games[0]!)).toBe('win');
    expect(outcomeOf(games[1]!)).toBe('loss');
    expect(outcomeOf(games[2]!)).toBe('draw');
    expect(outcomeOf(games[3]!)).toBeNull();
    expect(opponentOf(games[1]!)).toBe('Alice');
    expect(opponentOf(games[3]!)).toBeNull();
  });

  it('sorts newest first, undated last', () => {
    expect(filterGames(games, NO_LIBRARY_FILTERS).map((g) => g.id)).toEqual(['c', 'a', 'b', 'd']);
  });

  it("sorts by the user's accuracy, high or low first; games without one last", () => {
    const scored = [
      { ...games[0]!, accuracy: { white: 70, black: 90 } }, // user is White: 70
      { ...games[1]!, accuracy: { white: 95, black: 85 } }, // user is Black: 85
      games[2]!, // not analysed
      { ...games[3]!, accuracy: { white: 99, black: 99 } }, // color unknown: no user accuracy
    ];
    const ids = (sort: LibrarySort) =>
      filterGames(scored, { ...NO_LIBRARY_FILTERS, sort }).map((g) => g.id);
    expect(ids('accuracy-down')).toEqual(['b', 'a', 'c', 'd']);
    expect(ids('accuracy-up')).toEqual(['a', 'b', 'c', 'd']);
    expect(ids('date')).toEqual(['c', 'a', 'b', 'd']);
    expect(activeFilterCount({ ...NO_LIBRARY_FILTERS, sort: 'accuracy-up' })).toBe(1);
  });

  it('filters by opponent, color, outcome, speed and month', () => {
    const f = NO_LIBRARY_FILTERS;
    const ids = (x: Partial<typeof f>) => filterGames(games, { ...f, ...x }).map((g) => g.id);
    expect(ids({ query: 'ali' })).toEqual(['b']);
    expect(ids({ query: 'Y' })).toEqual(['d']);
    expect(ids({ color: 'black' })).toEqual(['b']);
    expect(ids({ outcome: 'draw' })).toEqual(['c']);
    expect(ids({ speeds: ['blitz'] })).toEqual(['b']);
    expect(ids({ from: '2026-11' })).toEqual(['c', 'a']);
    expect(ids({ to: '2026-10' })).toEqual(['b']);
    expect(activeFilterCount({ ...f, color: 'white', from: '2026-01' })).toBe(2);
  });

  it('makes a safe file name', () => {
    expect(pgnFileName({ white: 'a b', black: 'c/d', date: '2026-11-10T10:00:00.000Z' })).toBe(
      'a_b-c_d-2026-11-10.pgn',
    );
  });
});

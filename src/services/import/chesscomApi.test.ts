import { describe, expect, it } from 'vitest';
import { ChesscomError, fetchLatestGames } from './chesscomApi';

const pgn = (id: string) => `[Event "${id}"]\n\n1. e4 e5 *`;
const game = (id: string, end: number, tc = '600', rules = 'chess') => ({
  pgn: pgn(id),
  url: `https://www.chess.com/game/live/${id}`,
  end_time: end,
  time_control: tc,
  rules,
});

const MONTHS: Record<string, { games: ReturnType<typeof game>[] }> = {
  '2026/11': { games: [game('nov-a', 100), game('nov-b', 200)] },
  '2026/12': {
    games: [
      game('dec-blitz', 300, '180+2'),
      game('dec-960', 400, '600', 'chess960'),
      game('dec-rapid', 500),
    ],
  },
};

/** A pretend api.chess.com. Records the URLs asked for. */
function fakeFetch(asked: string[], status = 200): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (status !== 200) return new Response('', { status });
    if (url.endsWith('/games/archives')) {
      const base = 'https://api.chess.com/pub/player/me/games/';
      return Response.json({ archives: [`${base}2026/10`, `${base}2026/11`, `${base}2026/12`] });
    }
    const month = url.slice(-7);
    return Response.json(MONTHS[month] ?? { games: [] });
  }) as typeof fetch;
}

const ids = (text: string) => [...text.matchAll(/\[Event "([^"]+)"\]/g)].map((m) => m[1]);

describe('fetchLatestGames', () => {
  it('takes the newest games first and stops when it has enough', async () => {
    const asked: string[] = [];
    const text = await fetchLatestGames(' Me ', {
      count: 3,
      speeds: [],
      skipVariants: true,
      fetchImpl: fakeFetch(asked),
    });
    expect(ids(text)).toEqual(['dec-rapid', 'dec-blitz', 'nov-b']);
    expect(asked[0]).toBe('https://api.chess.com/pub/player/me/games/archives');
    expect(asked.some((u) => u.endsWith('2026/10'))).toBe(false); // enough after November
  });

  it('keeps only the chosen time controls and reports progress', async () => {
    const progress: number[] = [];
    const text = await fetchLatestGames('me', {
      count: 10,
      speeds: ['rapid'],
      skipVariants: true,
      onProgress: (found) => progress.push(found),
      fetchImpl: fakeFetch([]),
    });
    expect(ids(text)).toEqual(['dec-rapid', 'nov-b', 'nov-a']);
    expect(progress).toEqual([1, 3, 3]);
  });

  it('can include variants', async () => {
    const text = await fetchLatestGames('me', {
      count: 2,
      speeds: [],
      skipVariants: false,
      fetchImpl: fakeFetch([]),
    });
    expect(ids(text)).toEqual(['dec-rapid', 'dec-960']);
  });

  it('skips games already in the library and does not count them', async () => {
    const text = await fetchLatestGames('me', {
      count: 2,
      speeds: [],
      skipVariants: true,
      known: new Set(['https://www.chess.com/game/live/dec-rapid']),
      fetchImpl: fakeFetch([]),
    });
    expect(ids(text)).toEqual(['dec-blitz', 'nov-b']);
    const all = new Set(Object.values(MONTHS).flatMap((m) => m.games.map((g) => g.url)));
    await expect(
      fetchLatestGames('me', {
        count: 2,
        speeds: [],
        skipVariants: false,
        known: all,
        fetchImpl: fakeFetch([]),
      }),
    ).rejects.toEqual(new ChesscomError('all-known'));
  });

  it('says when the user does not exist', async () => {
    await expect(
      fetchLatestGames('nobody', {
        count: 10,
        speeds: [],
        skipVariants: true,
        fetchImpl: fakeFetch([], 404),
      }),
    ).rejects.toEqual(new ChesscomError('not-found'));
  });

  it('says when nothing matched', async () => {
    await expect(
      fetchLatestGames('me', {
        count: 10,
        speeds: ['bullet'],
        skipVariants: true,
        fetchImpl: fakeFetch([]),
      }),
    ).rejects.toEqual(new ChesscomError('no-games'));
  });

  it('asks again when one month fails, and gives up only when it keeps failing', async () => {
    const good = fakeFetch([]);
    let failures = 1;
    const flaky = (async (input: RequestInfo | URL) =>
      String(input).endsWith('2026/11') && failures-- > 0
        ? new Response('', { status: 503 })
        : good(input)) as typeof fetch;
    const options = { count: 10, speeds: [], skipVariants: true, retryMs: [0, 0] };
    const text = await fetchLatestGames('me', { ...options, fetchImpl: flaky });
    expect(ids(text)).toEqual(['dec-rapid', 'dec-blitz', 'nov-b', 'nov-a']);
    failures = 3;
    await expect(fetchLatestGames('me', { ...options, fetchImpl: flaky })).rejects.toEqual(
      new ChesscomError('network'),
    );
  });
});

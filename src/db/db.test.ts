import 'fake-indexeddb/auto';
import { ChessCoachDb, getProfile, liveGames, saveProfile } from './db';
import { requestPersistentStorage } from './persist';
import type { Game } from '../model/types';

let n = 0;
function freshDb() {
  return new ChessCoachDb(`test-${++n}`);
}

function game(id: string, extra: Partial<Game> = {}): Game {
  return {
    id,
    pgnOriginal: '1. e4 *',
    pgnHash: `hash-${id}`,
    source: 'paste',
    platform: 'chess.com',
    white: 'a',
    black: 'b',
    userColor: null,
    result: '*',
    date: null,
    speed: 'unknown',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    ownerId: null,
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
    deletedAt: null,
    ...extra,
  };
}

describe('database', () => {
  it('stores games and finds one by pgnHash', async () => {
    const db = freshDb();
    await db.games.bulkAdd([game('1'), game('2')]);
    expect(await db.games.count()).toBe(2);
    expect((await db.games.where('pgnHash').equals('hash-2').first())?.id).toBe('2');
  });

  it('refuses a second game with the same pgnHash', async () => {
    const db = freshDb();
    await db.games.add(game('1'));
    await expect(db.games.add(game('x', { pgnHash: 'hash-1' }))).rejects.toThrow();
  });

  it('hides soft-deleted games but keeps them in the table', async () => {
    const db = freshDb();
    await db.games.bulkAdd([game('1'), game('2', { deletedAt: '2026-12-13T01:00:00.000Z' })]);
    expect((await liveGames(db)).map((g) => g.id)).toEqual(['1']);
    expect(await db.games.count()).toBe(2);
  });

  it('gives default settings, then saves changes', async () => {
    const db = freshDb();
    const first = await getProfile(db);
    expect(first.chessUsername).toBeNull();
    expect(first.settings.moveNotation).toBe('figurine');

    await saveProfile({ chessUsername: 'coach_tester' }, db);
    const saved = await getProfile(db);
    expect(saved.chessUsername).toBe('coach_tester');
    expect(saved.settings.moveNotation).toBe('figurine');
  });
});

describe('persistent storage', () => {
  it('reports granted, denied and unsupported', async () => {
    const yes = { persisted: async () => false, persist: async () => true };
    const no = { persisted: async () => false, persist: async () => false };
    const already = { persisted: async () => true, persist: async () => false };
    expect(await requestPersistentStorage(yes)).toBe('granted');
    expect(await requestPersistentStorage(no)).toBe('denied');
    expect(await requestPersistentStorage(already)).toBe('granted');
    expect(await requestPersistentStorage(undefined)).toBe('unsupported');
  });
});

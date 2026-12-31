import 'fake-indexeddb/auto';
import { ChessCoachDb } from '../../db/db';
import type { Game, GameAnalysis, TrainingItem } from '../../model/types';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import {
  advance,
  loadSession,
  saveSession,
  skipItem,
  startSession,
  todaysQueue,
  withResult,
} from './daily';
import { saveTraining } from './store';

let n = 0;
const freshDb = () => new ChessCoachDb(`daily-test-${++n}`);
const PGN = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const now = new Date('2026-12-22T10:00:00');

function gameOf(id: string, extra: Partial<Game> = {}): Game {
  return {
    id,
    pgnOriginal: PGN,
    pgnHash: id,
    source: 'paste',
    platform: 'other',
    white: 'w',
    black: 'b',
    userColor: 'black',
    result: '1-0',
    date: null,
    speed: 'rapid',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    ownerId: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    deletedAt: null,
    ...extra,
  };
}

/** 3... Nf6?? is Black's blunder; 3. Qh5 a mistake of White's (not the user's). */
const analysisOf = (gameId: string) =>
  ({
    id: `a-${gameId}`,
    gameId,
    profile: 'balanced',
    status: 'complete',
    moves: [
      { ply: 1, playedUci: 'e2e4', bestUci: 'e2e4', classification: 'book' },
      { ply: 2, playedUci: 'e7e5', bestUci: 'e7e5', classification: 'book' },
      { ply: 3, playedUci: 'f1c4', bestUci: 'g1f3', classification: 'good' },
      { ply: 4, playedUci: 'b8c6', bestUci: 'g8f6', classification: 'good' },
      { ply: 5, playedUci: 'd1h5', bestUci: 'g1f3', classification: 'mistake' },
      {
        ply: 6,
        playedUci: 'g8f6',
        bestUci: 'g7g6',
        classification: 'blunder',
        tags: ['mate-threat'],
      },
    ],
  }) as unknown as GameAnalysis;

async function seed(database: ChessCoachDb, opened = true) {
  await database.games.put(gameOf('g1', opened ? { openedAt: now.toISOString() } : {}));
  await database.analyses.put(analysisOf('g1'));
}

beforeEach(() => localStorage.clear());

describe('the daily review', () => {
  it("takes the user's own mistakes from opened games only", async () => {
    const database = freshDb();
    await seed(database, false);
    expect((await todaysQueue(5, database, now)).fresh).toHaveLength(0);
    await database.games.update('g1', { openedAt: now.toISOString() });
    const { fresh, due } = await todaysQueue(5, database, now);
    expect(due).toHaveLength(0);
    expect(fresh.map((m) => [m.ply, m.playedUci, m.solutionUci])).toEqual([[6, 'g8f6', ['g7g6']]]);
  });

  it('starts a session that makes the items, and continues it after a reload', async () => {
    const database = freshDb();
    await seed(database);
    const s = (await startSession(5, database, now))!;
    expect(s.itemIds).toHaveLength(1);
    expect(await database.trainingItems.get(s.itemIds[0]!)).toMatchObject({
      sourceGameId: 'g1',
      sourcePly: 6,
      srs: { state: 'new' },
      history: [],
    });
    expect(loadSession(now)?.id).toBe(s.id);
    expect((await startSession(5, database, now))!.id).toBe(s.id);
    // Finished: today has nothing more, and the item is not offered again as new.
    const done = advance(withResult(s, s.itemIds[0]!, 'correct'), now);
    expect(done.finishedAt).toBeDefined();
    saveSession(done);
    await database.trainingItems.update(s.itemIds[0]!, {
      history: [{ at: now.toISOString(), result: 'correct', hintsUsed: 0 }],
    });
    // Nothing left: today's finished session comes back, for its summary.
    expect((await startSession(5, database, now))?.finishedAt).toBe(done.finishedAt);
    // Yesterday's session is dropped.
    expect(loadSession(new Date('2026-12-23T08:00:00'))).toBeNull();
  });

  it('due items come first, and the daily limit counts what was practised today', async () => {
    const database = freshDb();
    await seed(database);
    const [g] = parseGames(PGN);
    const line = mainline(g!.ok ? g!.tree : (null as never));
    // Practised yesterday and missed: due today.
    await saveTraining(
      { game: { id: 'g1' }, mistakePly: 6, line, result: 'revealed', hints: 0, tries: 1 },
      database,
      new Date('2026-12-21T10:00:00'),
    );
    const q = await todaysQueue(5, database, now);
    expect(q.due).toHaveLength(1);
    expect(q.fresh).toHaveLength(0); // the same mistake is that item, not a new one
    // A limit of 1, already used today on the game screen: nothing left.
    await saveTraining(
      { game: { id: 'g1' }, mistakePly: 6, line, result: 'solved', hints: 0, tries: 1 },
      database,
      now,
    );
    expect(await todaysQueue(1, database, now)).toMatchObject({ left: 0, due: [], fresh: [] });
  });

  it('an exercise whose game is not on this device takes no place in the day', async () => {
    const database = freshDb();
    await seed(database);
    const item = (id: string, extra: Partial<TrainingItem>) =>
      ({
        id,
        sourceGameId: 'left-on-the-computer',
        sourcePly: 6,
        srs: { due: '2026-12-20T00:00:00.000Z' },
        history: [],
        deletedAt: null,
        ...extra,
      }) as unknown as TrainingItem;
    await database.trainingItems.bulkAdd([
      item('due', {}),
      item('skipped-today', {
        history: [{ at: now.toISOString(), result: 'skipped', hintsUsed: 0 }],
      }),
    ]);
    const q = await todaysQueue(1, database, now);
    expect(q).toMatchObject({ due: [], done: 0, left: 1, items: 0 });
    expect(q.fresh.map((m) => m.game.id)).toEqual(['g1']);
  });

  it('a deleted game gives no exercises; restored, they come back', async () => {
    const database = freshDb();
    await seed(database);
    const s = (await startSession(5, database, now))!;
    expect(s.itemIds).toHaveLength(1);
    await database.games.update('g1', { deletedAt: now.toISOString() });
    expect(await todaysQueue(5, database, now)).toMatchObject({ due: [], fresh: [], items: 0 });
    // Also not from the session that was already open.
    expect(await startSession(5, database, now)).toBeNull();
    expect(loadSession(now)).toBeNull();
    await database.games.update('g1', { deletedAt: null });
    expect((await startSession(5, database, now))!.itemIds).toEqual(s.itemIds);
  });

  it('a game deleted in the middle of a session: what was done stays, the rest is dropped', async () => {
    const database = freshDb();
    await seed(database);
    const item = (id: string, sourceGameId: string) =>
      ({
        id,
        sourceGameId,
        srs: { due: '2026-12-20T00:00:00.000Z' },
        history:
          id === 'a' ? [{ at: now.toISOString(), result: 'correct' as const, hintsUsed: 0 }] : [],
        deletedAt: null,
      }) as unknown as TrainingItem;
    await database.games.put(gameOf('g2', { deletedAt: now.toISOString() }));
    await database.trainingItems.bulkAdd([item('a', 'g2'), item('b', 'g2'), item('c', 'g1')]);
    const open = {
      id: 's',
      kind: 'daily' as const,
      itemIds: ['a', 'b', 'c'],
      currentIndex: 1,
      results: { a: 'correct' as const },
      startedAt: now.toISOString(),
    };
    saveSession(open);
    expect(await startSession(5, database, now)).toMatchObject({
      itemIds: ['a', 'c'],
      currentIndex: 1,
    });
    // The one practised today still counts for the daily limit.
    expect((await todaysQueue(5, database, now)).done).toBe(1);
    // Nothing left ahead, and the day's limit is used: the finished session, for its summary.
    saveSession({ ...open, itemIds: ['a', 'b'] });
    expect(await startSession(1, database, now)).toMatchObject({
      itemIds: ['a'],
      finishedAt: now.toISOString(),
    });
  });

  it('reads no more games than it needs for the day', async () => {
    const database = freshDb();
    // Six games with one mistake each, all different; g6 was opened last.
    const starts = ['a3', 'b3', 'c3', 'd3', 'e3', 'h3'];
    for (const [i, first] of starts.entries()) {
      const id = `g${i + 1}`;
      await database.games.put(
        gameOf(id, {
          pgnOriginal: `1. ${first} e5 *`,
          openedAt: `2026-12-2${i}T08:00:00.000Z`,
        }),
      );
      await database.analyses.put({
        ...analysisOf(id),
        moves: [
          { ply: 1, playedUci: 'x', bestUci: 'x', classification: 'good' },
          { ply: 2, playedUci: 'e7e5', bestUci: 'g8f6', classification: 'mistake' },
        ] as unknown as GameAnalysis['moves'],
      });
    }
    const read: string[] = [];
    database.analyses.hook('reading', (a) => {
      read.push(a.gameId);
      return a;
    });
    const { fresh } = await todaysQueue(2, database, now);
    expect(fresh.map((m) => m.game.id)).toEqual(['g6', 'g5']);
    expect(read).toEqual(['g6', 'g5']);
  });

  it('a skip is kept and moves the item to tomorrow', async () => {
    const database = freshDb();
    await seed(database);
    const s = (await startSession(5, database, now))!;
    await skipItem(s.itemIds[0]!, database, now);
    const item = (await database.trainingItems.get(s.itemIds[0]!))!;
    expect(item.history.map((h) => h.result)).toEqual(['skipped']);
    expect(new Date(item.srs.due).getDate()).toBe(23);
  });
});

import 'fake-indexeddb/auto';
import { ChessCoachDb, liveGames } from '../../db/db';
import { parseInWorker } from '../pgn/parseInWorker';
import type { ImportFilters } from '../../model/types';
import {
  fillUserColors,
  importGames,
  NO_FILTERS,
  suggestUsername,
  type ImportOptions,
} from './importGames';

const games = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const read = (name: string) => games[`../../../fixtures/games/${name}`]!;
const privateFiles = Object.values(
  import.meta.glob<string>('../../../fixtures/private/*.pgn', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
);

let n = 0;
const freshDb = () => new ChessCoachDb(`import-test-${++n}`);

const DEFAULT_FILTERS: ImportFilters = {
  speeds: [],
  skipVariants: true,
  importFilteredWithoutStats: false,
};
const opts = (extra: Partial<ImportOptions> = {}): ImportOptions => ({
  source: 'file',
  filters: DEFAULT_FILTERS,
  username: 'coach_tester',
  ...extra,
});

function total(c: { imported: number; duplicates: number; errors: number; skipped: number }) {
  return c.imported + c.duplicates + c.errors + c.skipped;
}

describe('importGames', () => {
  it('imports a single Chess.com game with my color', async () => {
    const db = freshDb();
    const r = await importGames(read('chesscom-single.pgn'), opts({ source: 'paste' }), db);
    expect(r.batch.counts).toEqual({ imported: 1, duplicates: 0, errors: 0, skipped: 0 });
    const [g] = await liveGames(db);
    expect(g!.userColor).toBe('white');
    expect(g!.speed).toBe('rapid');
    expect(g!.source).toBe('paste');
    expect(g!.excludedFromStats).toBe(false);
  });

  it('gives every game one outcome, and a re-import makes them all duplicates', async () => {
    const db = freshDb();
    const text = read('multi.pgn');
    const first = await importGames(text, opts(), db);
    expect(total(first.batch.counts)).toBe(3);
    expect(first.batch.counts.imported).toBe(3);

    const again = await importGames(text, opts(), db);
    expect(again.batch.counts).toEqual({ imported: 0, duplicates: 3, errors: 0, skipped: 0 });
    expect(await db.games.count()).toBe(3);
    expect(await db.importBatches.count()).toBe(2);
  });

  it('keeps a very short game, excluded from the statistics', async () => {
    const db = freshDb();
    const r = await importGames(read('short-game.pgn'), opts(), db);
    expect(r.items[0]).toMatchObject({ outcome: 'imported', excluded: 'too-short' });
    const [g] = await liveGames(db);
    expect(g).toMatchObject({ excludedFromStats: true, exclusionReason: 'too-short' });
  });

  it('reports an illegal move with the move', async () => {
    const db = freshDb();
    const r = await importGames(read('illegal-move.pgn'), opts(), db);
    expect(r.items[0]).toMatchObject({ outcome: 'error', reason: 'illegal-move', move: '7. Nxe5' });
    expect(r.batch.items[0]!.reason).toBe('illegal-move: 7. Nxe5');
    expect(await db.games.count()).toBe(0);
  });

  it('skips Chess960, or imports it without statistics when asked', async () => {
    const skipDb = freshDb();
    const skipped = await importGames(read('chess960-chesscom.pgn'), opts(), skipDb);
    expect(skipped.items[0]).toMatchObject({ outcome: 'skipped', reason: 'variant' });
    expect(await skipDb.games.count()).toBe(0);

    const keepDb = freshDb();
    const kept = await importGames(
      read('chess960-chesscom.pgn'),
      opts({ filters: { ...DEFAULT_FILTERS, skipVariants: false } }),
      keepDb,
    );
    expect(kept.items[0]).toMatchObject({ outcome: 'imported', excluded: 'variant' });
  });

  it('filters by time control and date', async () => {
    const db = freshDb();
    const blitzOnly = { ...DEFAULT_FILTERS, speeds: ['blitz' as const] };
    // chesscom-single is rapid (600), short-game is blitz (180+2).
    const text = read('chesscom-single.pgn') + '\n\n' + read('short-game.pgn');
    const r = await importGames(text, opts({ filters: blitzOnly }), db);
    expect(r.items.map((i) => i.outcome)).toEqual(['skipped', 'imported']);
    expect(r.items[0]!.reason).toBe('filtered');

    const db2 = freshDb();
    const r2 = await importGames(
      text,
      opts({ filters: { ...blitzOnly, importFilteredWithoutStats: true } }),
      db2,
    );
    expect(r2.items[0]).toMatchObject({ outcome: 'imported', excluded: 'filtered' });

    const db3 = freshDb();
    const late = { ...DEFAULT_FILTERS, dateFrom: '2026-11-03T00:00:00.000Z' };
    const r3 = await importGames(text, opts({ filters: late }), db3);
    expect(r3.items.map((i) => i.outcome)).toEqual(['skipped', 'imported']);
  });

  it('brings back a deleted game on re-import', async () => {
    const db = freshDb();
    const text = read('chesscom-single.pgn');
    const { items } = await importGames(text, opts(), db);
    await db.games.update(items[0]!.gameId!, { deletedAt: '2026-12-13T10:00:00.000Z' });
    expect(await liveGames(db)).toHaveLength(0);

    const again = await importGames(text, opts(), db);
    expect(again.items[0]).toMatchObject({ outcome: 'imported', restored: true });
    expect(await liveGames(db)).toHaveLength(1);
  });

  it('marks a game repeated inside one text as a duplicate', async () => {
    const db = freshDb();
    const one = read('chesscom-single.pgn');
    const r = await importGames(`${one}\n\n${one}`, opts(), db);
    expect(r.items.map((i) => i.outcome)).toEqual(['imported', 'duplicate']);
  });

  it('suggests a username without one, then fills colors after it is saved', async () => {
    const db = freshDb();
    const r = await importGames(read('multi.pgn'), opts({ username: null }), db);
    expect(r.suggestedUsername).toBe('coach_tester');
    expect((await liveGames(db)).every((g) => g.userColor === null)).toBe(true);

    expect(await fillUserColors('Coach_Tester', db)).toBe(3);
    expect((await liveGames(db)).every((g) => g.userColor !== null)).toBe(true);
  });

  it('suggests nothing when no name is in every game', () => {
    expect(suggestUsername([])).toBeNull();
    expect(
      suggestUsername([
        { white: 'a', black: 'b' },
        { white: 'c', black: 'd' },
      ]),
    ).toBeNull();
  });

  it('imports a single game with no filters', async () => {
    const db = freshDb();
    const r = await importGames(read('chess960-chesscom.pgn'), opts({ filters: NO_FILTERS }), db);
    expect(r.batch.counts.imported).toBe(1);
  });
});

// The owner's monthly file (gitignored); CI skips this.
describe('import progress', () => {
  it('reads with the given parser, then reports checking and saving', async () => {
    const seen: string[] = [];
    const r = await importGames(
      read('multi.pgn'),
      opts({
        parse: (text, onProgress) => parseInWorker(text, onProgress),
        onProgress: (p) => seen.push(p.phase),
      }),
      freshDb(),
    );
    expect(total(r.batch.counts)).toBe(3);
    expect(seen[0]).toBe('read');
    expect(seen.filter((p) => p === 'save')).toHaveLength(3);
  });
});

describe.skipIf(privateFiles.length === 0)('private monthly file', () => {
  it('every game gets one outcome; a re-import makes all duplicates', async () => {
    for (const text of privateFiles) {
      const db = freshDb();
      const gamesInFile = (text.match(/^\[Event /gm) ?? []).length;
      const first = await importGames(text, opts({ username: null }), db);
      expect(total(first.batch.counts)).toBe(gamesInFile);
      expect(first.batch.counts.errors).toBe(0);
      expect(first.suggestedUsername).not.toBeNull();

      const again = await importGames(text, opts({ username: null }), db);
      expect(again.batch.counts.duplicates).toBe(first.batch.counts.imported);
      expect(again.batch.counts.imported).toBe(0);
    }
  });
});

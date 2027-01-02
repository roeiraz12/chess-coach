import 'fake-indexeddb/auto';
import { ChessCoachDb, liveGames } from '../../db/db';
import { parseInWorker } from '../pgn/parseInWorker';
import type { GameAnalysis, ImportFilters, PositionEval } from '../../model/types';
import { deriveAnalysis } from '../analysis/analyseGame';
import { ALGORITHM_VERSION } from '../engine/config';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import {
  fillUserColors,
  importGames,
  NO_FILTERS,
  setUserColor,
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

  it('"short" counts moves, not the starting position: 9 half-moves are short, 10 are not', async () => {
    const db = freshDb();
    const nine = '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O';
    const r9 = await importGames(`${nine} *`, opts(), db);
    const r10 = await importGames(`${nine} Be7 *`, opts(), db);
    expect(r9.items[0]?.excluded).toBe('too-short');
    expect(r10.items[0]?.excluded).toBeUndefined();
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

  it('brings back a deleted game when it is pasted alone', async () => {
    const db = freshDb();
    const text = read('chesscom-single.pgn');
    const { items } = await importGames(text, opts(), db);
    await db.games.update(items[0]!.gameId!, { deletedAt: '2026-12-13T10:00:00.000Z' });
    expect(await liveGames(db)).toHaveLength(0);

    const again = await importGames(text, opts({ source: 'paste' }), db);
    expect(again.items[0]).toMatchObject({ outcome: 'imported', restored: true });
    expect(await liveGames(db)).toHaveLength(1);
  });

  it.each(['chesscom', 'file', 'paste'] as const)(
    'leaves deleted games deleted when many are imported (%s)',
    async (source) => {
      const db = freshDb();
      const text = read('multi.pgn');
      const { items } = await importGames(text, opts(), db);
      await db.games.update(items[1]!.gameId!, { deletedAt: '2026-12-13T10:00:00.000Z' });

      const again = await importGames(text, opts({ source }), db);
      expect(again.items[1]).toMatchObject({ outcome: 'skipped', reason: 'deleted' });
      expect(again.batch.counts).toEqual({ imported: 0, duplicates: 2, errors: 0, skipped: 1 });
      expect(await liveGames(db)).toHaveLength(2);
    },
  );

  it('asks for persistent storage on every import until it is granted', async () => {
    const persist = vi.fn(async () => false);
    const persisted = vi.fn(async () => false);
    Object.defineProperty(navigator, 'storage', {
      value: { persist, persisted },
      configurable: true,
    });
    try {
      const db = freshDb();
      await importGames(read('chesscom-single.pgn'), opts(), db);
      await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
      await importGames(read('short-game.pgn'), opts(), db);
      await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(2));
      persisted.mockResolvedValue(true);
      await importGames(read('multi.pgn'), opts(), db);
      await vi.waitFor(() => expect(persisted).toHaveBeenCalledTimes(3));
      expect(persist).toHaveBeenCalledTimes(2);
    } finally {
      Reflect.deleteProperty(navigator, 'storage');
    }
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

describe('the user color becomes known after the analysis', () => {
  /** Black drops from an equal game to a lost one with 3... Nf6. */
  const PGN = '[White "w"]\n[Black "coach_tester"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
  const position = (ply: number, winPct: number, bestUci: string | null): PositionEval => ({
    ply,
    bestUci,
    lineUci: bestUci ? [bestUci] : [],
    eval: ply === 7 ? { kind: 'mate', value: 0 } : { kind: 'cp', value: winPct > 90 ? 900 : 20 },
    winPct,
    depth: 10,
  });
  const positions = [
    ...['e2e4', 'e7e5', 'g1f3', 'g8f6', 'g1f3', 'g7g6'].map((uci, ply) => position(ply, 52, uci)),
    position(6, 97, 'h5f7'),
    position(7, 100, null),
  ];

  async function analysedWithoutColor(db: ChessCoachDb) {
    const { items } = await importGames(PGN, opts({ username: null, source: 'paste' }), db);
    const gameId = items[0]!.gameId!;
    const [parsed] = parseGames(PGN);
    const line = mainline(parsed!.ok ? parsed!.tree : (null as never));
    const record = {
      id: 'a1',
      gameId,
      profile: 'balanced',
      engine: { name: 'stockfish', version: '19.0.1', build: 'lite-single', nnueNet: 'n' },
      status: 'complete',
      nodesPerPosition: 200000,
      algorithmVersion: ALGORITHM_VERSION,
      positions,
      updatedAt: '2026-12-20T00:00:00.000Z',
    } as unknown as GameAnalysis;
    await db.analyses.put(deriveAnalysis(record, line, null));
    expect((await db.analyses.get('a1'))!.keyMomentPlies).toEqual([]);
    return gameId;
  }

  it('choosing a color derives the key moments at once', async () => {
    const db = freshDb();
    const gameId = await analysedWithoutColor(db);
    await setUserColor(gameId, 'black', db);
    expect((await db.games.get(gameId))!.userColor).toBe('black');
    const analysis = (await db.analyses.get('a1'))!;
    expect(analysis.keyMomentPlies).toEqual([6]);
    expect(analysis.algorithmVersion).toBe(ALGORITHM_VERSION);
  });

  it('saving the username does the same for its games', async () => {
    const db = freshDb();
    await analysedWithoutColor(db);
    expect(await fillUserColors('coach_tester', db)).toBe(1);
    await vi.waitFor(async () =>
      expect((await db.analyses.get('a1'))!.keyMomentPlies).toEqual([6]),
    );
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

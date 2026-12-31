import 'fake-indexeddb/auto';
import { ChessCoachDb } from '../../db/db';
import type { Game, GameAnalysis, PositionEval, TrainingItem } from '../../model/types';
import {
  exportTransfer,
  loadTransfer,
  transferFileName,
  TransferError,
  TRANSFER_FORMAT,
} from './transfer';

let n = 0;
const device = () => new ChessCoachDb(`transfer-test-${++n}`);

function game(id: string, extra: Partial<Game> = {}): Game {
  return {
    id,
    pgnOriginal: '1. e4 e5 *',
    pgnHash: `h-${id}`,
    source: 'chesscom',
    platform: 'chess.com',
    white: 'me',
    black: 'them',
    userColor: 'white',
    result: '*',
    date: '2026-12-01T00:00:00.000Z',
    speed: 'blitz',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    importBatchId: 'batch-on-the-computer',
    ownerId: null,
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    deletedAt: null,
    ...extra,
  };
}

const pos = (ply: number): PositionEval => ({
  ply,
  bestUci: 'e2e4',
  lineUci: ['e2e4'],
  eval: { kind: 'cp', value: 20 },
  winPct: 52,
  depth: 10,
});

function analysis(gameId: string, status: GameAnalysis['status'], plies: number): GameAnalysis {
  return {
    id: `${gameId}:balanced`,
    gameId,
    engine: { name: 'stockfish', version: '19.0.1', build: 'lite-single', nnueNet: 'nn' },
    profile: 'balanced',
    nodesPerPosition: 200000,
    multiPv: 1,
    algorithmVersion: 1,
    status,
    lastAnalyzedPly: plies - 1,
    positions: Array.from({ length: plies }, (_, i) => pos(i)),
    moves: [],
    finalLineUci: [],
    counts: {
      white: { blunders: 0, mistakes: 0, inaccuracies: 0, missedWins: 0 },
      black: { blunders: 0, mistakes: 0, inaccuracies: 0, missedWins: 0 },
    },
    keyMomentPlies: [],
    goodMomentPlies: [],
    ownerId: null,
    createdAt: '',
    updatedAt: '',
    deletedAt: null,
  };
}

describe('transfer file', () => {
  it('exports live games and their analyses, not deleted ones', async () => {
    const pc = device();
    await pc.games.bulkAdd([game('a'), game('gone', { deletedAt: '2026-12-15T00:00:00.000Z' })]);
    await pc.analyses.bulkAdd([analysis('a', 'complete', 3), analysis('gone', 'complete', 3)]);
    const file = await exportTransfer(pc, new Date('2026-12-15T10:00:00Z'));
    expect(file.format).toBe(TRANSFER_FORMAT);
    expect(file.games.map((g) => g.id)).toEqual(['a']);
    expect(file.analyses.map((a) => a.gameId)).toEqual(['a']);
    expect(transferFileName(new Date('2026-12-15T10:00:00Z'))).toBe('chess-coach-2026-12-15.json');
  });

  it('merges on the phone: new games in, known games untouched, better analyses win', async () => {
    const pc = device();
    await pc.games.bulkAdd([game('a'), game('b'), game('c')]);
    await pc.analyses.bulkAdd([
      analysis('a', 'complete', 5), // the phone has it partial → improved
      analysis('b', 'partial', 2), // the phone has it complete → kept
      analysis('c', 'complete', 5), // new on the phone
    ]);
    const text = JSON.stringify(await exportTransfer(pc));

    const phone = device();
    await phone.games.bulkAdd([game('a', { white: 'edited here' }), game('b')]);
    await phone.analyses.bulkAdd([analysis('a', 'partial', 2), analysis('b', 'complete', 5)]);
    await phone.jobs.bulkAdd([
      {
        id: 'a:balanced',
        gameId: 'a',
        profile: 'balanced',
        status: 'queued',
        priority: 1,
        kind: 'full',
        queuedAt: '',
        attempts: 0,
      },
      {
        id: 'c:balanced',
        gameId: 'c',
        profile: 'balanced',
        status: 'running',
        priority: 1,
        kind: 'full',
        queuedAt: '',
        attempts: 0,
      },
    ]);

    const result = await loadTransfer(text, phone);
    expect(result).toEqual({
      gamesAdded: 1,
      gamesKnown: 2,
      analysesAdded: 1,
      analysesImproved: 1,
      trainingItemsAdded: 0,
    });
    expect((await phone.games.get('a'))?.white).toBe('edited here');
    expect((await phone.games.get('c'))?.importBatchId).toBeUndefined();
    expect((await phone.analyses.get('a:balanced'))?.status).toBe('complete');
    expect((await phone.analyses.get('b:balanced'))?.positions).toHaveLength(5);
    // The game analysed on the computer needs no work here; a running job is left alone.
    expect((await phone.jobs.get('a:balanced'))?.status).toBe('done');
    expect((await phone.jobs.get('c:balanced'))?.status).toBe('running');

    // Loading the same file again changes nothing.
    expect(await loadTransfer(text, phone)).toEqual({
      gamesAdded: 0,
      gamesKnown: 3,
      analysesAdded: 0,
      analysesImproved: 0,
      trainingItemsAdded: 0,
    });
  });

  it('a job is done only at the level that has an analysis', async () => {
    const pc = device();
    await pc.games.add(game('a'));
    await pc.analyses.add({ ...analysis('a', 'complete', 3), id: 'a:deep', profile: 'deep' });
    const phone = device();
    await phone.games.add(game('a'));
    await phone.jobs.add({
      id: 'a:balanced',
      gameId: 'a',
      profile: 'balanced',
      status: 'queued',
      priority: 1,
      kind: 'full',
      queuedAt: '',
      attempts: 0,
    });
    await loadTransfer(JSON.stringify(await exportTransfer(pc)), phone);
    expect((await phone.jobs.toArray()).map((j) => [j.id, j.status])).toEqual([['a:deep', 'done']]);
  });

  it('a known game gets the accuracy, opening and visit it is missing, and nothing else', async () => {
    const found = {
      accuracy: { white: 91, black: 80 },
      eco: 'C20',
      openingName: "King's Pawn Game",
      bookExitPly: 3,
      openedAt: '2026-12-20T10:00:00.000Z',
    };
    const pc = device();
    await pc.games.bulkAdd([
      game('a', { ...found, notes: 'from the computer' }),
      game('own', found),
      game('gone', found),
    ]);
    await pc.analyses.add(analysis('a', 'complete', 3));
    const phone = device();
    const own = { ...found, accuracy: { white: 50, black: 50 }, openedAt: 'here', eco: 'A00' };
    await phone.games.bulkAdd([
      game('a', { notes: 'mine', userColor: null }),
      game('own', own),
      game('gone', { deletedAt: '2026-12-15T00:00:00.000Z' }),
    ]);
    await loadTransfer(JSON.stringify(await exportTransfer(pc)), phone);
    expect(await phone.games.get('a')).toEqual({
      ...game('a', { notes: 'mine', userColor: null }),
      ...found,
    });
    expect(await phone.games.get('own')).toEqual(game('own', own));
    expect((await phone.games.get('gone'))?.deletedAt).not.toBeNull();
    // Its key moments were found for another color: marked, to be derived again.
    expect((await phone.analyses.get('a:balanced'))?.algorithmVersion).toBe(0);
  });

  it('the accuracy follows a better analysis from the file', async () => {
    const pc = device();
    await pc.games.add(game('a'));
    const deeper = { ...analysis('a', 'complete', 3), id: 'a:deep', profile: 'deep' as const };
    await pc.analyses.add({
      ...deeper,
      accuracyWhite: 70,
      accuracyBlack: 60,
      updatedAt: '2026-12-20T00:00:00.000Z',
    });
    const phone = device();
    await phone.games.add(game('a', { accuracy: { white: 95, black: 95 } }));
    await phone.analyses.add({
      ...analysis('a', 'complete', 3),
      accuracyWhite: 95,
      accuracyBlack: 95,
      updatedAt: '2026-12-10T00:00:00.000Z',
    });
    await loadTransfer(JSON.stringify(await exportTransfer(pc)), phone);
    expect((await phone.games.get('a'))?.accuracy).toEqual({ white: 70, black: 60 });
  });

  it('exercises travel only with their game', async () => {
    const item = (id: string, sourceGameId: string) =>
      ({
        id,
        sourceGameId,
        history: [],
        updatedAt: '',
        deletedAt: null,
      }) as unknown as TrainingItem;
    const deletedAt = '2026-12-15T00:00:00.000Z';
    const pc = device();
    await pc.games.bulkAdd([game('a'), game('gone', { deletedAt })]);
    await pc.trainingItems.bulkAdd([item('i-a', 'a'), item('i-gone', 'gone')]);
    const file = await exportTransfer(pc);
    expect(file.trainingItems?.map((t) => t.id)).toEqual(['i-a']);

    // A file from before this rule has the other item too, and here game "a" was deleted.
    const phone = device();
    await phone.games.add(game('a', { deletedAt }));
    const old = { ...file, trainingItems: [item('i-a', 'a'), item('i-gone', 'gone')] };
    expect((await loadTransfer(JSON.stringify(old), phone)).trainingItemsAdded).toBe(0);
    expect(await phone.trainingItems.count()).toBe(0);
  });

  it('carries training items: new ones added, the same one gets the results it misses', async () => {
    const item = (history: TrainingItem['history'], updatedAt: string): TrainingItem => ({
      id: 'item-1',
      sourceType: 'game-mistake',
      sourceGameId: 'a',
      fen: '8/8/8/8/8/8/8/K6k w - - 0 1',
      positionKey: 'x',
      playedUci: 'a1a2',
      solutionUci: [],
      acceptableUci: [],
      tags: [],
      srs: { due: updatedAt, stability: 0, difficulty: 0, reps: 0, lapses: 0, state: 'new' },
      history,
      ownerId: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt,
      deletedAt: null,
    });
    const pc = device();
    await pc.games.add(game('a'));
    await pc.trainingItems.bulkAdd([
      item(
        [
          { at: '2026-12-01T10:00:00.000Z', result: 'wrong', hintsUsed: 3 },
          { at: '2026-12-02T10:00:00.000Z', result: 'correct', hintsUsed: 0 },
        ],
        '2026-12-02T10:00:00.000Z',
      ),
      { ...item([], '2026-12-01T00:00:00.000Z'), id: 'item-2' },
    ]);
    const phone = device();
    await phone.trainingItems.add(
      item(
        [{ at: '2026-12-01T10:00:00.000Z', result: 'wrong', hintsUsed: 3 }],
        '2026-12-01T10:00:00.000Z',
      ),
    );
    const result = await loadTransfer(JSON.stringify(await exportTransfer(pc)), phone);
    expect(result.trainingItemsAdded).toBe(1);
    const merged = await phone.trainingItems.get('item-1');
    expect(merged?.history.map((h) => h.result)).toEqual(['wrong', 'correct']);
    expect(await phone.trainingItems.count()).toBe(2);
  });

  it('keeps a game deleted on this device deleted', async () => {
    const pc = device();
    await pc.games.add(game('a'));
    const phone = device();
    await phone.games.add(game('a', { deletedAt: '2026-12-15T00:00:00.000Z' }));
    await loadTransfer(JSON.stringify(await exportTransfer(pc)), phone);
    expect((await phone.games.get('a'))?.deletedAt).not.toBeNull();
  });

  it('refuses a file that is not a transfer file, or from a newer app', async () => {
    const phone = device();
    await expect(loadTransfer('[Event "x"]', phone)).rejects.toEqual(
      new TransferError('not-transfer'),
    );
    await expect(loadTransfer('{"games": []}', phone)).rejects.toEqual(
      new TransferError('not-transfer'),
    );
    await expect(
      loadTransfer(JSON.stringify({ format: TRANSFER_FORMAT, version: 99, games: [] }), phone),
    ).rejects.toEqual(new TransferError('newer-version'));
  });

  it('leaves out the damaged parts of a file, and loads the rest', async () => {
    const phone = device();
    const file = {
      format: TRANSFER_FORMAT,
      version: 1,
      games: [
        game('good'),
        null,
        { ...game('no-tags'), tags: undefined },
        { ...game('bad-date'), date: 'yesterday' },
        { ...game('bad-accuracy'), accuracy: { white: 'high' } },
      ],
      analyses: [{ ...analysis('good', 'complete', 3), moves: undefined }],
      trainingItems: 'none',
    };
    const result = await loadTransfer(JSON.stringify(file), phone);
    expect(result).toMatchObject({ gamesAdded: 1, analysesAdded: 0, trainingItemsAdded: 0 });
    expect((await phone.games.toArray()).map((g) => g.id)).toEqual(['good']);
  });
});

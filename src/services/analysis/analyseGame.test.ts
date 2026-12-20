import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { ChessCoachDb } from '../../db/db';
import type { EngineId, Eval, Game } from '../../model/types';
import { AbortError, isAbort, type AnalyseOptions } from '../engine/engineService';
import { ALGORITHM_VERSION } from '../engine/config';
import { analyseGame, findAnalysis } from './analyseGame';

// 3...Nf6?? lets White mate at once. Positions: ply 0 (start) to ply 7 (after Qxf7#).
const SCHOLAR = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0';
const AFTER_NF6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';

let n = 0;
const freshDb = () => new ChessCoachDb(`analysis-test-${++n}`);

function game(extra: Partial<Game> = {}): Game {
  return {
    id: 'g1',
    pgnOriginal: SCHOLAR,
    pgnHash: 'h1',
    source: 'paste',
    platform: 'chess.com',
    white: 'me',
    black: 'them',
    userColor: 'black',
    result: '1-0',
    date: null,
    speed: 'blitz',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    ownerId: null,
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    deletedAt: null,
    ...extra,
  };
}

const ENGINE: EngineId = {
  name: 'stockfish',
  version: '19.0.1',
  build: 'lite-single',
  nnueNet: 'nn-test.nnue',
};

/** Equal everywhere, except after 3...Nf6 where White mates in one. */
function fakeEngine() {
  const calls: { fen: string; multiPv: number }[] = [];
  return {
    calls,
    engineId: () => Promise.resolve(ENGINE),
    analyse(fen: string, options: AnalyseOptions) {
      if (options.signal?.aborted) return Promise.reject(new AbortError());
      const multiPv = options.multiPv ?? 1;
      calls.push({ fen, multiPv });
      const ev: Eval = fen === AFTER_NF6 ? { kind: 'mate', value: 1 } : { kind: 'cp', value: 0 };
      const lines = Array.from({ length: multiPv }, () => ({ uciMoves: ['a2a3'], eval: ev }));
      return Promise.resolve({ bestmove: 'a2a3', lines, depth: 10 });
    },
  };
}

describe('analyseGame', () => {
  it('analyses every position, then re-checks the critical one with 3 lines', async () => {
    const database = freshDb();
    const engine = fakeEngine();
    const a = await analyseGame({ game: game(), profile: 'fast', engine, database });

    expect(a.status).toBe('complete');
    expect(a.positions).toHaveLength(8);
    // The final position is mate: no engine search, White won.
    expect(a.positions[7]).toMatchObject({
      bestUci: null,
      winPct: 100,
      eval: { kind: 'mate', value: 0 },
    });
    // 7 searches in pass 1, 1 in pass 2: the position before 3...Nf6 (ply 5).
    expect(engine.calls.filter((c) => c.multiPv === 1)).toHaveLength(7);
    expect(engine.calls.filter((c) => c.multiPv === 3)).toHaveLength(1);
    expect(a.positions[5]?.lines).toHaveLength(3);

    expect(a.moves).toHaveLength(7);
    const nf6 = a.moves[5]!;
    expect(nf6).toMatchObject({ ply: 6, playedUci: 'g8f6', isUserMove: true });
    expect(nf6.winPctAfter).toBeGreaterThan(90);
    expect(a.nodesPerPosition).toBe(100_000);

    expect((await findAnalysis('g1', 'fast', database))?.id).toBe(a.id);
    expect(await findAnalysis('g1', 'deep', database)).toBeUndefined();
  });

  it('saves after every position and resumes where it stopped', async () => {
    const database = freshDb();
    const controller = new AbortController();
    const first = fakeEngine();
    await expect(
      analyseGame({
        game: game(),
        profile: 'balanced',
        engine: first,
        database,
        signal: controller.signal,
        onProgress: ({ done }) => {
          if (done === 3) controller.abort();
        },
      }),
    ).rejects.toSatisfy(isAbort);

    const saved = await findAnalysis('g1', 'balanced', database);
    expect(saved).toMatchObject({ status: 'partial', lastAnalyzedPly: 2 });
    expect(saved?.positions).toHaveLength(3);

    const second = fakeEngine();
    const a = await analyseGame({ game: game(), profile: 'balanced', engine: second, database });
    expect(a.status).toBe('complete');
    // Positions 3–6 in pass 1 (7 is mate), then the critical one.
    expect(second.calls).toHaveLength(5);

    // Already complete: no more searches.
    const third = fakeEngine();
    await analyseGame({ game: game(), profile: 'balanced', engine: third, database });
    expect(third.calls).toHaveLength(0);
  });

  it('reports progress, and the total grows when pass 2 starts', async () => {
    const seen: string[] = [];
    await analyseGame({
      game: game(),
      profile: 'fast',
      engine: fakeEngine(),
      database: freshDb(),
      onProgress: (p) => seen.push(`${p.pass}:${p.done}/${p.total}`),
    });
    expect(seen[0]).toBe('1:1/8');
    expect(seen).toContain('1:8/8');
    expect(seen.at(-1)).toBe('2:9/9');
  });

  it('refuses variants', async () => {
    await expect(
      analyseGame({
        game: game({ variant: 'chess960' }),
        profile: 'fast',
        engine: fakeEngine(),
        database: freshDb(),
      }),
    ).rejects.toThrow('unsupported variant');
  });
});

describe('grades (A3)', () => {
  it('grades every move, counts per side and scores accuracy', async () => {
    const database = freshDb();
    const a = await analyseGame({ game: game(), profile: 'fast', engine: fakeEngine(), database });
    // 3...Nf6 (ply 6) lets White mate: a blunder by Black. The mate itself costs White nothing.
    expect(a.moves[5]).toMatchObject({ ply: 6, classification: 'blunder', isUserMove: true });
    // The mate costs nothing; the fake engine's move is always a2a3, so it is "excellent", not ★.
    expect(a.moves[6]?.classification).toBe('excellent');
    expect(a.counts.black).toEqual({ blunders: 1, mistakes: 0, inaccuracies: 0, missedWins: 0 });
    expect(a.counts.white.blunders).toBe(0);
    expect(a.accuracyWhite).toBeGreaterThan(a.accuracyBlack!);
    expect(a.algorithmVersion).toBe(ALGORITHM_VERSION);
  });

  it('saves the facts of the user’s moves once complete (A4.1)', async () => {
    const a = await analyseGame({
      game: game(),
      profile: 'fast',
      engine: fakeEngine(),
      database: freshDb(),
    });
    // 3...Nf6 (Black, the user): White threatened Qxf7# and Black did not stop it.
    expect(a.moves[5]).toMatchObject({
      phase: 'opening',
      opportunities: [{ kind: 'defense', theme: 'mate-in-one', found: false }],
    });
    // The opponent's moves get no facts.
    expect(a.moves[4]).toMatchObject({ tags: [], opportunities: [], openingPrincipleFlags: [] });
    expect(a.moves[4]?.phase).toBeUndefined();
    // Before 3...Nf6 the threat was found in code: no engine search for it.
    expect(a.positions[5]?.threat).toBeUndefined();
  });

  it('finds key moments and time per move from the clocks (A3.2)', async () => {
    const database = freshDb();
    const clocked = game({
      pgnOriginal:
        '1. e4 {[%clk 0:02:58]} e5 {[%clk 0:02:57]} 2. Bc4 {[%clk 0:02:50]} Nc6 {[%clk 0:02:40]} ' +
        '3. Qh5 {[%clk 0:02:45]} Nf6 {[%clk 0:00:20]} 4. Qxf7# {[%clk 0:02:44]} 1-0',
      timeControl: '180',
    });
    const a = await analyseGame({ game: clocked, profile: 'fast', engine: fakeEngine(), database });
    // The user (Black) lost the game with 3...Nf6: their key moment.
    expect(a.keyMomentPlies).toEqual([6]);
    expect(a.goodMomentPlies).toEqual([]);
    // 3...Nf6 took 2:20 (from 2:40 to 0:20); Black was not yet in time pressure before it.
    expect(a.moves[5]).toMatchObject({ timeSpentMs: 140_000, underTimePressure: false });
    expect(a.moves[0]?.timeSpentMs).toBe(2000);
    // Without clocks: no time, and "no clock" is null, not false.
    const plain = await analyseGame({
      game: game(),
      profile: 'fast',
      engine: fakeEngine(),
      database: freshDb(),
    });
    expect(plain.moves[5]).toMatchObject({ timeSpentMs: undefined, underTimePressure: null });
  });

  it('grades known opening moves as book and names the opening on the game', async () => {
    const database = freshDb();
    await database.games.add(game());
    const a = await analyseGame({ game: game(), profile: 'fast', engine: fakeEngine(), database });
    expect(a.moves.slice(0, 5).map((m) => m.classification)).toEqual(Array(5).fill('book'));
    expect(a.moves[0]?.isBook).toBe(true);
    const saved = await database.games.get('g1');
    expect(saved?.openingName).toMatch(/Bishop's Opening/);
    expect(saved?.bookExitPly).toBe(6);
    // Each side's accuracy is kept on the game, for the library.
    expect(saved?.accuracy).toEqual({ white: a.accuracyWhite, black: a.accuracyBlack });
  });

  it('grades an old analysis again from its saved evals, without the engine', async () => {
    const { regradeOld } = await import('./regrade');
    const database = freshDb();
    await database.games.add(game());
    const a = await analyseGame({ game: game(), profile: 'fast', engine: fakeEngine(), database });
    // As A2 saved it: evals, no grades.
    await database.analyses.put({
      ...a,
      algorithmVersion: 1,
      moves: a.moves.map((m) => ({ ...m, classification: undefined, moveAccuracy: undefined })),
      accuracyWhite: undefined,
      accuracyBlack: undefined,
    });
    expect(await regradeOld(database)).toBe(1);
    const again = await database.analyses.get(a.id);
    expect(again?.moves[5]?.classification).toBe('blunder');
    expect(again?.accuracyBlack).toBeCloseTo(a.accuracyBlack!);
    expect(await regradeOld(database)).toBe(0); // nothing left to do
  });
});

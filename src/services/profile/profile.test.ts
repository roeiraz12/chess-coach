import { describe, expect, it } from 'vitest';
import type { Game, GameStats, Opportunity } from '../../model/types';
import { ALGORITHM_VERSION } from '../engine/config';
import { buildProfile, trendOf, type ProfileInput } from './profile';

const day = (i: number) =>
  `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00.000Z`;

function game(i: number, extra: Partial<Game> = {}): Game {
  return {
    id: `g${i}`,
    pgnOriginal: '',
    pgnHash: `h${i}`,
    source: 'chesscom',
    platform: 'chess.com',
    white: 'me',
    black: 'them',
    userColor: 'white',
    result: '1-0',
    date: day(i),
    speed: 'blitz',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    ownerId: null,
    createdAt: day(i),
    updatedAt: day(i),
    deletedAt: null,
    ...extra,
  };
}

const tally = () => ({ moves: 0, mistakes: 0, errors: 0 });
function stats(i: number, extra: Partial<GameStats> = {}): GameStats {
  return {
    id: `a${i}`,
    gameId: `g${i}`,
    profile: 'balanced',
    engineBuild: 'lite-single',
    nnueNet: 'n',
    algorithmVersion: ALGORITHM_VERSION,
    analysisUpdatedAt: day(i),
    userColor: 'white',
    accuracy: 80,
    phases: { opening: tally(), middlegame: tally(), endgame: tally() },
    clock: null,
    opportunities: [],
    hanging: [],
    errors: [],
    principles: [],
    winningPly: null,
    losingPly: null,
    ...extra,
  };
}

const opp = (
  theme: Opportunity['theme'],
  found: boolean,
  ply = 10,
  kind: Opportunity['kind'] = 'attack',
) => ({
  kind,
  theme,
  found,
  ply,
});

function input(games: Game[], all: GameStats[], extra: Partial<ProfileInput> = {}): ProfileInput {
  return {
    games,
    stats: all,
    level: 'balanced',
    includeBots: false,
    showInaccuracies: true,
    ...extra,
  };
}

/** `n` games, each with the opportunities `each(i)` gives. */
function many(n: number, each: (i: number) => Partial<GameStats> = () => ({})) {
  const games = Array.from({ length: n }, (_, i) => game(i));
  return { games, all: games.map((_, i) => stats(i, each(i))) };
}

describe('the player profile', () => {
  it('counts missed forks with a link to each position', () => {
    const { games, all } = many(3, (i) => ({ opportunities: [opp('fork', false, 20 + i)] }));
    const fork = buildProfile(input(games, all)).themes.find((t) => t.key === 'attack:fork')!;
    expect(fork.missed).toEqual([
      { gameId: 'g2', ply: 22, when: day(2) },
      { gameId: 'g1', ply: 21, when: day(1) },
      { gameId: 'g0', ply: 20, when: day(0) },
    ]);
  });

  it('says how many games it is based on and how many wait', () => {
    const games = [
      game(0),
      game(1),
      game(2),
      game(3, { userColor: null }),
      game(4, { excludedFromStats: true }),
      game(5, { deletedAt: day(6) }),
    ];
    const all = [
      stats(0),
      stats(1, { profile: 'fast' }), // another level: not compared
      stats(2, { algorithmVersion: ALGORITHM_VERSION - 1 }), // waits to be graded again
    ];
    expect(buildProfile(input(games, all)).coverage).toEqual({
      based: 1,
      of: 3,
      pending: 2,
      unknownColor: 1,
      excluded: 1,
    });
  });

  it('marks a theme only from 10 games and 8 opportunities, against the same kind', () => {
    // Forks: 8 of 8 found. Pins: 1 of 8. Both against the attack rate (9 of 16 = 56%).
    const { games, all } = many(10, (i) => ({
      opportunities: i < 8 ? [opp('fork', true), opp('pin', i === 0)] : [],
    }));
    const p = buildProfile(input(games, all));
    expect(p.overall.attack).toMatchObject({ total: 16, found: 9 });
    expect(p.strengths.map((t) => t.key)).toEqual(['attack:fork']);
    expect(p.weaknesses.map((t) => t.key)).toEqual(['attack:pin']);
    expect(p.recommendation).toMatchObject({ kind: 'practice', theme: { key: 'attack:pin' } });

    // Nine games: a small sample, so nothing is marked and nothing recommended.
    const small = buildProfile(input(games.slice(1), all.slice(1)));
    expect(small.smallSample).toBe(true);
    expect([...small.strengths, ...small.weaknesses]).toEqual([]);
    expect(small.recommendation).toBeNull();

    // Seven pins only: not enough of its own.
    const few = many(10, (i) => ({
      opportunities: [opp('fork', true), ...(i < 7 ? [opp('pin', false)] : [])],
    }));
    expect(buildProfile(input(few.games, few.all)).weaknesses).toEqual([]);
  });

  it('compares a defense theme with the defense rate, not the attack rate', () => {
    const { games, all } = many(10, (i) => ({
      opportunities: [
        opp('fork', false),
        opp('mate-in-one', i < 5, 12, 'defense'),
        opp('fork-in-one', i < 5, 14, 'defense'),
      ],
    }));
    const p = buildProfile(input(games, all));
    // Defense is 50% for both themes: neither strong nor weak, though attack is 0%.
    expect(p.themes.find((t) => t.key === 'defense:mate-in-one')).toMatchObject({
      gap: 0,
      mark: null,
    });
  });

  it('a trend needs 8 opportunities before and after', () => {
    expect(trendOf([...Array(8).fill(false), ...Array(8).fill(true)])).toBe('improving');
    expect(trendOf([...Array(8).fill(true), ...Array(8).fill(false)])).toBe('worse');
    expect(trendOf(Array(16).fill(true))).toBe('stable');
    expect(trendOf(Array(15).fill(true))).toBe('no-data');

    // Forks missed in the 8 oldest games, found in the 8 newest. "Last 30" holds only the newest:
    // the trend still looks past it, since the earlier window is outside the period.
    const { games, all } = many(40, (i) => ({
      opportunities: i < 8 ? [opp('fork', false)] : i >= 32 ? [opp('fork', true)] : [],
    }));
    const p = buildProfile(input(games, all), { color: 'all', period: 30 });
    expect(p.themes[0]).toMatchObject({ total: 8, trend: 'improving' });
  });

  it('finds the same move in the same position in two games', () => {
    const error = (classification: 'inaccuracy' | 'mistake') => ({
      ply: 7,
      positionKey: 'pos',
      playedUci: 'd1h5',
      classification,
    });
    const games = [game(0), game(1), game(2)];
    const all = [
      stats(0, { errors: [error('mistake')] }),
      stats(1, { errors: [error('inaccuracy')] }),
      stats(2),
    ];
    const [repeated] = buildProfile(input(games, all)).repeated;
    expect(repeated).toMatchObject({ playedUci: 'd1h5', onlyInaccuracies: false, inLast30: true });
    expect(repeated!.moments.map((m) => m.gameId)).toEqual(['g1', 'g0']);

    // Inaccuracies only: shown with a note, or not at all when inaccuracies are hidden.
    const soft = [
      stats(0, { errors: [error('inaccuracy')] }),
      stats(1, { errors: [error('inaccuracy')] }),
    ];
    expect(buildProfile(input(games, soft)).repeated[0]!.onlyInaccuracies).toBe(true);
    expect(buildProfile(input(games, soft, { showInaccuracies: false })).repeated).toEqual([]);
  });

  it('links the games where the user stood winning, and says how they ended', () => {
    const games = [game(0), game(1, { result: '0-1' }), game(2, { result: '1/2-1/2' })];
    const all = [stats(0, { winningPly: 30 }), stats(1, { winningPly: 25 }), stats(2)];
    expect(buildProfile(input(games, all)).conversion).toEqual([
      { gameId: 'g1', when: day(1), outcome: 'loss' },
      { gameId: 'g0', when: day(0), outcome: 'win' },
    ]);
  });

  it('filters by color and period, and leaves bot games out unless asked', () => {
    const games = [
      game(0, { userColor: 'black' }),
      game(1),
      game(2),
      game(3, { tags: ['bot'], source: 'manual' }),
    ];
    const all = [stats(0, { userColor: 'black' }), stats(1), stats(2), stats(3)];
    expect(buildProfile(input(games, all)).coverage.of).toBe(3);
    expect(buildProfile(input(games, all, { includeBots: true })).coverage.of).toBe(4);
    expect(buildProfile(input(games, all), { color: 'black', period: 'all' }).coverage.of).toBe(1);

    const lots = many(40);
    const last30 = buildProfile(input(lots.games, lots.all), { color: 'all', period: 30 });
    expect(last30.coverage.of).toBe(30);
    expect(last30.accuracy.at(-1)!.gameId).toBe('g39');
    expect(last30.accuracy[0]!.gameId).toBe('g10');
  });

  it('mistakes per 100 moves in each phase and in time pressure', () => {
    const { games, all } = many(2, () => ({
      phases: {
        opening: { moves: 10, mistakes: 1, errors: 2 },
        middlegame: { moves: 20, mistakes: 4, errors: 6 },
        endgame: tally(),
      },
      clock: {
        pressure: { moves: 5, mistakes: 2, errors: 2 },
        calm: { moves: 20, mistakes: 1, errors: 3 },
        spentMs: 25_000,
        timedMoves: 25,
      },
    }));
    const p = buildProfile(input(games, all));
    expect(p.phases.opening.per100).toBe(10);
    expect(p.phases.middlegame.per100).toBe(20);
    expect(p.phases.endgame.per100).toBeNull();
    expect(p.clock).toEqual({
      pressure: { moves: 10, mistakes: 4, per100: 40 },
      calm: { moves: 40, mistakes: 2, per100: 5 },
      avgMoveMs: 1000,
    });
  });
});

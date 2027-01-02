/** Games and per-game summaries for the profile's tests: game `i` is on day `i`. */
import type { Game, GameStats, Opportunity } from '../../model/types';
import { ALGORITHM_VERSION } from '../engine/config';

export const day = (i: number) =>
  `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00.000Z`;

export function game(i: number, extra: Partial<Game> = {}): Game {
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

export const tally = () => ({ moves: 0, mistakes: 0, errors: 0 });
export function stats(i: number, extra: Partial<GameStats> = {}): GameStats {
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

export const opp = (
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

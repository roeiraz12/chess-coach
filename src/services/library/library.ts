import type { Color, Game, Speed } from '../../model/types';
import { monthRange, type Month } from './months';

export type Outcome = 'win' | 'loss' | 'draw';
/** Newest first, or by the user's accuracy in the game, high to low or low to high (A3). */
export type LibrarySort = 'date' | 'accuracy-down' | 'accuracy-up';

export interface LibraryFilters {
  query: string; // opponent name, part of it, case ignored
  color: Color | 'all';
  outcome: Outcome | 'all';
  speeds: Speed[]; // empty = all
  from: Month | ''; // '' = no limit
  to: Month | '';
  sort: LibrarySort;
}

export const NO_LIBRARY_FILTERS: LibraryFilters = {
  query: '',
  color: 'all',
  outcome: 'all',
  speeds: [],
  from: '',
  to: '',
  sort: 'date',
};

// The filters stay while the user opens a game and comes back (not across reloads).
let remembered: LibraryFilters = NO_LIBRARY_FILTERS;
export const rememberedFilters = (): LibraryFilters => remembered;
export function rememberFilters(f: LibraryFilters = NO_LIBRARY_FILTERS): void {
  remembered = f;
}

/** The result from the user's side; null when the color is unknown or the game unfinished. */
export function outcomeOf(game: Pick<Game, 'result' | 'userColor'>): Outcome | null {
  if (!game.userColor || game.result === '*') return null;
  if (game.result === '1/2-1/2') return 'draw';
  const whiteWon = game.result === '1-0';
  return whiteWon === (game.userColor === 'white') ? 'win' : 'loss';
}

/** The other player; null when the user's color is unknown (both names are shown then). */
export function opponentOf(game: Pick<Game, 'white' | 'black' | 'userColor'>): string | null {
  if (!game.userColor) return null;
  return game.userColor === 'white' ? game.black : game.white;
}

/** How many filters (besides the search text) are on: shown on the filter button. */
export function activeFilterCount(f: LibraryFilters): number {
  return (
    Number(f.color !== 'all') +
    Number(f.outcome !== 'all') +
    Number(f.speeds.length > 0) +
    Number(f.from !== '' || f.to !== '') +
    Number(f.sort !== 'date')
  );
}

/** The user's accuracy in the game; undefined before analysis or when their color is unknown. */
export function userAccuracy(game: Pick<Game, 'accuracy' | 'userColor'>): number | undefined {
  return game.userColor ? game.accuracy?.[game.userColor] : undefined;
}

/**
 * Filters, then sorts: newest first (games without a date last), or by the user's accuracy,
 * with games that have none (not analysed yet) at the end, newest first among themselves.
 */
export function filterGames(games: Game[], f: LibraryFilters): Game[] {
  const q = f.query.trim().toLowerCase();
  // Each end on its own: monthRange(from, to) lists the months.
  const range =
    f.from || f.to
      ? {
          dateFrom: f.from ? monthRange(f.from, f.from).dateFrom! : '',
          dateTo: f.to ? monthRange(f.to, f.to).dateTo! : '\uffff',
        }
      : null;
  return games
    .filter((g) => {
      if (q) {
        const names = opponentOf(g) ?? `${g.white} ${g.black}`;
        if (!names.toLowerCase().includes(q)) return false;
      }
      if (f.color !== 'all' && g.userColor !== f.color) return false;
      if (f.outcome !== 'all' && outcomeOf(g) !== f.outcome) return false;
      if (f.speeds.length > 0 && !f.speeds.includes(g.speed)) return false;
      if (range) {
        if (!g.date || g.date < range.dateFrom || g.date > range.dateTo) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (f.sort !== 'date') {
        const [x, y] = [userAccuracy(a), userAccuracy(b)];
        if (x !== y) {
          if (x === undefined) return 1;
          if (y === undefined) return -1;
          return f.sort === 'accuracy-down' ? y - x : x - y;
        }
      }
      if (a.date !== b.date) return (b.date ?? '').localeCompare(a.date ?? '');
      return b.createdAt.localeCompare(a.createdAt);
    });
}

/** A file name without characters phones and Windows refuse. */
export function pgnFileName(game: Pick<Game, 'white' | 'black' | 'date'>): string {
  const day = game.date ? game.date.slice(0, 10) : 'undated';
  const raw = `${game.white || 'white'}-${game.black || 'black'}-${day}`;
  return `${raw.replace(/[^\w.-]+/g, '_')}.pgn`;
}

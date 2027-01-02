/**
 * Fetches the user's latest games from Chess.com's public API (ADR-0008, the owner's decision of
 * 2026-12-14; the spec had the user download monthly files by hand). No sign-in and no key:
 * the archives are public and the API allows requests from the browser.
 *
 *   GET /pub/player/{user}/games/archives → { archives: [month URLs, oldest first] }
 *   GET {month URL}                        → { games: [{ pgn, end_time, time_control, rules }] }
 *
 * Months are read newest first, and only until enough games are found.
 */
import type { Speed } from '../../model/types';
import { speedFromTimeControl } from '../pgn/headers';

export const IMPORT_COUNTS = [10, 25, 50, 100] as const;
export const RECOMMENDED_COUNT = 50;
/** A player who barely plays: stop after this many empty months. */
const MAX_MONTHS = 24;

/** Waits before asking again after a failed answer: one bad moment does not lose the download. */
const RETRY_MS = [500, 1500];

const API = 'https://api.chess.com/pub/player';

export type ChesscomErrorKind = 'not-found' | 'network' | 'no-games' | 'all-known';

export class ChesscomError extends Error {
  readonly kind: ChesscomErrorKind;
  constructor(kind: ChesscomErrorKind) {
    super(kind);
    this.kind = kind;
    this.name = 'ChesscomError';
  }
}

interface ApiGame {
  pgn?: string;
  url?: string;
  end_time: number;
  time_control: string;
  rules: string;
}

export interface FetchOptions {
  count: number;
  /** Empty = every time control. */
  speeds: Speed[];
  skipVariants: boolean;
  /**
   * Links of games already in the library (deleted ones too): they do not count toward `count`,
   * so "the latest 50" brings 50 games the library does not have (owner's decision, 4.10).
   */
  known?: Set<string>;
  onProgress?: (found: number, count: number) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  /** Tests: no waiting. */
  retryMs?: number[];
}

/** getOnce, and again after a failure of the network or the server. */
async function getJson<T>(url: string, options: FetchOptions): Promise<T> {
  for (const wait of options.retryMs ?? RETRY_MS) {
    try {
      return await getOnce<T>(url, options);
    } catch (e) {
      if (!(e instanceof ChesscomError) || e.kind !== 'network') throw e;
      await new Promise((resolve) => setTimeout(resolve, wait));
      options.signal?.throwIfAborted();
    }
  }
  return getOnce<T>(url, options);
}

async function getOnce<T>(url: string, options: FetchOptions): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(url, { signal: options.signal });
    if (response.status === 404) throw new ChesscomError('not-found');
    if (!response.ok) throw new ChesscomError('network');
    return (await response.json()) as T; // the connection can also break here, mid-answer
  } catch (e) {
    if (options.signal?.aborted || e instanceof ChesscomError) throw e;
    throw new ChesscomError('network');
  }
}

/** The game's link: from the API, or the PGN's [Link] header. */
const linkOf = (g: ApiGame) => g.url ?? /\[Link "([^"]+)"\]/.exec(g.pgn ?? '')?.[1];

/** The PGN of the user's latest `count` games that match, newest first, as one text. */
export async function fetchLatestGames(username: string, options: FetchOptions): Promise<string> {
  const user = encodeURIComponent(username.trim().toLowerCase());
  const { archives } = await getJson<{ archives: string[] }>(
    `${API}/${user}/games/archives`,
    options,
  );
  let skippedKnown = 0;
  const known = (g: ApiGame) => {
    const has = !!options.known?.has(linkOf(g) ?? '');
    if (has) skippedKnown++;
    return has;
  };
  const wanted = (g: ApiGame) =>
    !!g.pgn &&
    (!options.skipVariants || g.rules === 'chess') &&
    (options.speeds.length === 0 ||
      options.speeds.includes(speedFromTimeControl(g.time_control))) &&
    !known(g);

  const pgns: string[] = [];
  for (const url of [...archives].reverse().slice(0, MAX_MONTHS)) {
    const { games } = await getJson<{ games: ApiGame[] }>(url, options);
    const newestFirst = [...games].sort((a, b) => b.end_time - a.end_time).filter(wanted);
    for (const g of newestFirst) {
      if (pgns.length >= options.count) break;
      pgns.push(g.pgn!);
    }
    options.onProgress?.(pgns.length, options.count);
    if (pgns.length >= options.count) break;
  }
  if (pgns.length === 0) throw new ChesscomError(skippedKnown > 0 ? 'all-known' : 'no-games');
  return pgns.join('\n\n');
}

/**
 * Book moves and the opening's name (spec 6.2, 9.2; ADR-0010), from the Lichess chess-openings
 * data. The data (about 90KB compressed) loads only when a game is analysed, as its own chunk.
 */
import type { TreeNode } from '../pgn/tree';
import { bookKey } from './bookKey';

export interface Book {
  positions: ReadonlySet<string>;
  names: ReadonlyMap<string, readonly [eco: string, name: string]>;
}

export interface OpeningInfo {
  /** Plies of moves that are book moves (1 = White's first move). */
  bookPlies: ReadonlySet<number>;
  eco?: string;
  openingName?: string;
  /** The first move out of the book; undefined if the game never left it. */
  bookExitPly?: number;
}

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -';

let loading: Promise<Book> | null = null;

export function loadBook(): Promise<Book> {
  loading ??= import('../../data/openings.json').then(
    ({ default: data }) => ({
      positions: new Set(data.book),
      names: new Map(Object.entries(data.names) as [string, [string, string]][]),
    }),
    (e: unknown) => {
      loading = null; // offline, for example: the next call tries again
      throw e;
    },
  );
  return loading;
}

/**
 * Walks the main line from the start: every move that reaches a book position is a book move,
 * until the first one that does not. A later transposition back into the book does not count.
 * The name is that of the last named position on the way.
 */
export function findOpening(line: TreeNode[], book: Book): OpeningInfo {
  const bookPlies = new Set<number>();
  if (!line[0]?.fen.startsWith(START)) return { bookPlies }; // from a set-up position
  let named: readonly [string, string] | undefined;
  for (let ply = 1; ply < line.length; ply++) {
    const key = bookKey(line[ply]!.fen);
    if (!book.positions.has(key)) {
      return { bookPlies, eco: named?.[0], openingName: named?.[1], bookExitPly: ply };
    }
    bookPlies.add(ply);
    named = book.names.get(key) ?? named;
  }
  return { bookPlies, eco: named?.[0], openingName: named?.[1] };
}

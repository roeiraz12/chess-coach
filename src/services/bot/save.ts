/**
 * A finished game against the bot goes to the library (A5, owner's choice; a setting turns it
 * off). It becomes a PGN (chessops writes it) and goes through the normal import, so it gets a
 * user color, is analysed in the background, and its mistakes can become exercises.
 */
import { defaultGame, extend, makePgn, type PgnNodeData } from 'chessops/pgn';
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { importGames, NO_FILTERS } from '../import/importGames';
import type { TreeNode } from '../pgn/tree';
import type { BotGame, GameEnd } from './game';
import { BOT_LEVELS, STRONG } from './levels';

/** The bot's name in the PGN and the library, e.g. "בוט · רמה 3". */
export function botName(game: Pick<BotGame, 'level'>): string {
  return game.level === STRONG ? 'בוט · חזק' : `בוט · רמה ${game.level}`;
}

const pgnDate = (iso: string) => iso.slice(0, 10).replace(/-/g, '.');

export function botPgn(game: BotGame, nodes: TreeNode[], end: GameEnd, userName: string): string {
  const bot = botName(game);
  const headers = new Map<string, string>([
    ['Event', 'Chess Coach'],
    ['Site', 'Chess Coach'],
    ['Date', pgnDate(game.startedAt)],
    ['White', game.userColor === 'white' ? userName : bot],
    ['Black', game.userColor === 'black' ? userName : bot],
    ['Result', end.result],
    [game.userColor === 'white' ? 'BlackElo' : 'WhiteElo', String(BOT_LEVELS[game.level].elo)],
  ]);
  const pgn = defaultGame<PgnNodeData>(() => headers);
  extend(
    pgn.moves,
    nodes.slice(1).map((n) => ({ san: n.san })),
  );
  return makePgn(pgn);
}

/** Saves the game; returns its id in the library. */
export async function saveToLibrary(
  game: BotGame,
  nodes: TreeNode[],
  end: GameEnd,
  userName: string,
  database: ChessCoachDb = defaultDb,
): Promise<string | undefined> {
  const { items } = await importGames(
    botPgn(game, nodes, end, userName),
    { source: 'manual', filters: NO_FILTERS, username: userName },
    database,
  );
  const id = items[0]?.gameId;
  if (id) await database.games.update(id, { tags: ['bot'] });
  return id;
}

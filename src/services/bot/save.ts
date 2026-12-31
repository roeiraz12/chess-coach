/**
 * A finished game against the bot goes to the library (A5, owner's choice; a setting turns it
 * off). It becomes a PGN (chessops writes it) and goes through the normal import, so it gets a
 * user color, is analysed in the background, and its mistakes can become exercises.
 */
import { defaultGame, extend, makePgn, type PgnNodeData } from 'chessops/pgn';
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import { importGames, NO_FILTERS } from '../import/importGames';
import { t } from '../../i18n/t';
import { localDay } from '../library/months';
import type { TreeNode } from '../pgn/tree';
import type { BotGame, GameEnd } from './game';
import { BOT_LEVELS, STRONG } from './levels';

/** The bot's name in the PGN and the library, e.g. "בוט · רמה 3". */
export function botName(game: Pick<BotGame, 'level'>): string {
  return game.level === STRONG ? t('play.botStrong') : t('play.botLevel', { n: game.level });
}

const dots = (day: string) => day.replace(/-/g, '.');

/** "0:09:58.1": a clock in the PGN, to the tenth of a second. */
function clk(ms: number): string {
  const tenths = Math.max(0, Math.floor(ms / 100));
  const h = Math.floor(tenths / 36000);
  const m = Math.floor((tenths % 36000) / 600);
  const s = Math.floor((tenths % 600) / 10);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${h}:${pad(m)}:${pad(s)}.${tenths % 10}`;
}

export function botPgn(game: BotGame, nodes: TreeNode[], end: GameEnd, userName: string): string {
  const bot = botName(game);
  const headers = new Map<string, string>([
    ['Event', 'Chess Coach'],
    ['Site', 'Chess Coach'],
    // The day where the user is, and the exact moment in UTC, as Chess.com writes them.
    ['Date', dots(localDay(game.startedAt))],
    ['UTCDate', dots(game.startedAt.slice(0, 10))],
    ['UTCTime', game.startedAt.slice(11, 19)],
    ['White', game.userColor === 'white' ? userName : bot],
    ['Black', game.userColor === 'black' ? userName : bot],
    ['Result', end.result],
    [game.userColor === 'white' ? 'BlackElo' : 'WhiteElo', String(BOT_LEVELS[game.level].elo)],
  ]);
  // On the clock: the time control and each move's clock, as Chess.com writes them, so the
  // analysis can look at the time (owner's ask).
  if (game.clock) headers.set('TimeControl', String(game.clock.initialMs / 1000));
  const left = game.clock?.left ?? [];
  const pgn = defaultGame<PgnNodeData>(() => headers);
  extend(
    pgn.moves,
    nodes.slice(1).map((n, i) => ({
      san: n.san,
      ...(left[i] !== undefined ? { comments: [`[%clk ${clk(left[i])}]`] } : {}),
    })),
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

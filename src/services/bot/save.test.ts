import 'fake-indexeddb/auto';
import { ChessCoachDb } from '../../db/db';
import { dateFromHeaders } from '../pgn/headers';
import { parseGames } from '../pgn/parse';
import { endOf, newGame, nodesOf } from './game';
import { botPgn, saveToLibrary } from './save';

const game = {
  ...newGame({ level: 3, color: 'black', safety: true }, new Date('2026-12-24T10:00:00Z')),
  moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'],
};
const nodes = nodesOf(game);
const end = endOf(nodes)!;

describe('saving a game against the bot', () => {
  it('writes a PGN that reads back with the same moves', () => {
    const pgn = botPgn(game, nodes, end, 'me');
    expect(pgn).toMatch(/\[White "בוט · רמה 3"\]/);
    expect(pgn).toMatch(/\[Black "me"\]/);
    expect(pgn).toMatch(/\[Result "0-1"\]/);
    const [parsed] = parseGames(pgn);
    expect(parsed?.ok).toBe(true);
    expect(pgn).toMatch(/1\. f3 e5 2\. g4 Qh4# 0-1/);
  });

  it('writes the local day, and the exact moment in UTC', () => {
    // Half past midnight here: in UTC it can still be the day before.
    const startedAt = new Date(2026, 11, 25, 0, 30).toISOString();
    const pgn = botPgn({ ...game, startedAt }, nodes, end, 'me');
    expect(pgn).toMatch(/\[Date "2026\.12\.25"\]/);
    const [parsed] = parseGames(pgn);
    expect(parsed?.ok && dateFromHeaders(parsed.headers)).toBe(startedAt);
  });

  it("on the clock: the time control and each move's clock, read back by the parser", () => {
    const timed = {
      ...game,
      clock: { initialMs: 300_000, left: [299_000, 298_500, 290_000, 61_234], since: 0 },
    };
    const pgn = botPgn(timed, nodes, end, 'me');
    expect(pgn).toMatch(/\[TimeControl "300"\]/);
    expect(pgn).toMatch(/1\. f3 \{ \[%clk 0:04:59\.0\] \}/);
    const [parsed] = parseGames(pgn);
    expect(parsed?.ok && parsed.tree.nodes[parsed.tree.nodes.root!.children[0]!]?.clockMs).toBe(
      299_000,
    );
    expect(pgn).toMatch(/Qh4# \{ \[%clk 0:01:01\.2\] \}/);
  });

  it('goes into the library as the user\'s game, tagged "bot", once', async () => {
    const database = new ChessCoachDb('bot-save-test');
    const id = await saveToLibrary(game, nodes, end, 'me', database);
    const saved = await database.games.get(id!);
    expect(saved).toMatchObject({
      userColor: 'black',
      source: 'manual',
      tags: ['bot'],
      result: '0-1',
    });
    await saveToLibrary(game, nodes, end, 'me', database);
    expect(await database.games.count()).toBe(1);
  });
});

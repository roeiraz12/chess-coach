import 'fake-indexeddb/auto';
import { ChessCoachDb } from '../../db/db';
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

import 'fake-indexeddb/auto';
import { ChessCoachDb } from '../../db/db';
import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { saveTraining } from './store';

let n = 0;
const freshDb = () => new ChessCoachDb(`training-test-${++n}`);
const lineOf = (pgn: string) => {
  const [g] = parseGames(pgn);
  if (!g?.ok) throw new Error('parse');
  return mainline(g.tree);
};

describe('training items', () => {
  it('keeps one item per position and wrong move, adding each result', async () => {
    const database = freshDb();
    const line = lineOf('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
    const first = await saveTraining(
      {
        game: { id: 'g1' },
        mistakePly: 6,
        line,
        result: 'revealed',
        hints: 3,
        tries: 2,
        solutionUci: ['g7g6'],
      },
      database,
    );
    expect(first).toMatchObject({
      sourceType: 'game-mistake',
      sourceGameId: 'g1',
      sourcePly: 6,
      playedUci: 'g8f6',
      solutionUci: ['g7g6'],
      srs: { reps: 1, lapses: 0 },
      history: [{ result: 'wrong', hintsUsed: 3 }],
    });
    // Scheduled (FSRS): the miss comes back tomorrow.
    expect(new Date(first.srs.due).getTime()).toBeGreaterThan(Date.now());
    // The same mistake in another game (other move order, same position): the same item.
    const other = lineOf('1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0');
    await saveTraining(
      { game: { id: 'g2' }, mistakePly: 6, line: other, result: 'solved', hints: 0, tries: 1 },
      database,
    );
    const items = await database.trainingItems.toArray();
    expect(items).toHaveLength(1);
    expect(items[0]!.history.map((h) => h.result)).toEqual(['wrong', 'correct']);
    expect(items[0]!.sourceGameId).toBe('g1'); // where it was first met
  });

  it('a different wrong move in the same position is a different item', async () => {
    const database = freshDb();
    const a = lineOf('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 *');
    const b = lineOf('1. e4 e5 2. Bc4 Nc6 3. Qh5 d6 *');
    await saveTraining(
      { game: { id: 'g' }, mistakePly: 6, line: a, result: 'revealed', hints: 0, tries: 1 },
      database,
    );
    await saveTraining(
      { game: { id: 'g' }, mistakePly: 6, line: b, result: 'revealed', hints: 0, tries: 1 },
      database,
    );
    expect(await database.trainingItems.count()).toBe(2);
  });
});

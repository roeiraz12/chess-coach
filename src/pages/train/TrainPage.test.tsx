import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { db } from '../../db/db';
import { analyseGame } from '../../services/analysis/analyseGame';
import type { AnalyseOptions } from '../../services/engine/engineService';
import type { EngineId, Game } from '../../model/types';
import { HomePage } from '../home/HomePage';
import { TrainPage } from './TrainPage';

/** 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7#, the user is Black, the game opened already. */
async function seedScholar(deepDisagrees = false) {
  const before = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
  const afterNf6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
  const now = new Date().toISOString();
  const game: Game = {
    id: 'scholar',
    pgnOriginal: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
    pgnHash: 'scholar',
    source: 'paste',
    platform: 'chess.com',
    white: 'them',
    black: 'me',
    userColor: 'black',
    result: '1-0',
    date: null,
    speed: 'blitz',
    variant: 'standard',
    excludedFromStats: false,
    tags: [],
    openedAt: now,
    ownerId: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
  await db.games.clear();
  await db.analyses.clear();
  await db.trainingItems.clear();
  await db.games.add(game);
  const engine = {
    engineId: (): Promise<EngineId> =>
      Promise.resolve({ name: 'stockfish', version: '19', build: 'lite-single', nnueNet: 'x' }),
    analyse: (fen: string, options: AnalyseOptions) => {
      const mate = fen === afterNf6;
      const uciMoves = fen === before ? ['g7g6', 'h5f3'] : ['a2a3'];
      const ev = mate ? { kind: 'mate' as const, value: 1 } : { kind: 'cp' as const, value: 0 };
      const lines = Array.from({ length: options.multiPv ?? 1 }, () => ({ uciMoves, eval: ev }));
      return Promise.resolve({ bestmove: uciMoves[0]!, lines, depth: 10 });
    },
  };
  await analyseGame({ game, profile: 'balanced', engine, database: db });
  if (!deepDisagrees) return;
  // A deeper level that likes the move played: no mistake there.
  const likesIt = {
    ...engine,
    analyse: (fen: string, options: AnalyseOptions) => {
      const uciMoves = fen === before ? ['g8f6'] : ['a2a3'];
      const lines = Array.from({ length: options.multiPv ?? 1 }, () => ({
        uciMoves,
        eval: { kind: 'cp' as const, value: 0 },
      }));
      return Promise.resolve({ bestmove: uciMoves[0]!, lines, depth: 20 });
    },
  };
  await analyseGame({ game, profile: 'deep', engine: likesIt, database: db });
}

const results = async () => (await db.trainingItems.toArray())[0]!.history.map((h) => h.result);

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/train" element={<TrainPage />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => localStorage.clear());

describe('the daily review', () => {
  it("offers today's exercises on the home page, runs them as a session, and sums up", async () => {
    await seedScholar();
    const home = renderAt('/');
    expect(await screen.findByText('מחכה לך תרגיל אחד')).toBeInTheDocument();
    home.unmount();

    renderAt('/train');
    expect(await screen.findByRole('heading', { name: 'תרגיל 1' })).toBeInTheDocument();
    expect(screen.getByText('1 מתוך 1')).toBeInTheDocument();
    await screen.findByRole('region', { name: 'מה עדיף?' });
    const card = () => screen.getByRole('region', { name: 'מה עדיף?' });
    expect(card()).toHaveTextContent(/תורך: מצא מסע טוב יותר/);
    await userEvent.click(screen.getByRole('button', { name: 'רמז ראשון' }));
    expect(card()).toHaveTextContent(/ליריב יש איום מט/);
    await userEvent.click(screen.getByRole('button', { name: '🔑 פתרון' }));
    expect(card()).toHaveTextContent(/🔑 הפתרון:.*g6/);
    expect(screen.getByRole('link', { name: 'למשחק' })).toHaveAttribute(
      'href',
      '/game/scholar?ply=5', // before the mistake, 3...Nf6
    );
    // Scheduled: shown = back tomorrow.
    await waitFor(async () => {
      const [item] = await db.trainingItems.toArray();
      expect(item!.history.map((h) => h.result)).toEqual(['wrong']);
      expect(new Date(item!.srs.due).getTime()).toBeGreaterThan(Date.now());
    });
    await userEvent.click(screen.getByRole('button', { name: 'סיום' }));
    expect(await screen.findByRole('heading', { name: 'סיימת להיום!' })).toBeInTheDocument();
    expect(screen.getByText('🔑 עם פתרון').nextSibling).toHaveTextContent('1');
  });

  it('counts only the first result: "try again" and coming back are practice', async () => {
    await seedScholar();
    const page = renderAt('/train');
    await userEvent.click(await screen.findByRole('button', { name: '🔑 פתרון' }));
    await waitFor(async () => expect(await results()).toEqual(['wrong']));
    const due = (await db.trainingItems.toArray())[0]!.srs.due;

    await userEvent.click(screen.getByRole('button', { name: 'נסה שוב' }));
    await userEvent.click(screen.getByRole('button', { name: 'רמז ראשון' }));
    await userEvent.click(screen.getByRole('button', { name: '🔑 פתרון' }));
    page.unmount();
    // Back to the same exercise, which has its result already.
    renderAt('/train');
    await userEvent.click(await screen.findByRole('button', { name: '🔑 פתרון' }));
    await userEvent.click(screen.getByRole('button', { name: 'סיום' }));
    expect(await screen.findByText('🔑 עם פתרון')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50)); // a second write would land by now
    expect(await results()).toEqual(['wrong']);
    expect((await db.trainingItems.toArray())[0]!.srs.due).toBe(due);
  });

  it('keeps its card when a deeper analysis came later and disagrees', async () => {
    await seedScholar();
    const page = renderAt('/train'); // makes the item, from the balanced level
    await screen.findByRole('region', { name: 'מה עדיף?' });
    page.unmount();
    const items = await db.trainingItems.toArray();
    await seedScholar(true);
    await db.trainingItems.bulkPut(items);

    const again = renderAt('/train');
    await userEvent.click(await screen.findByRole('button', { name: '🔑 פתרון' }));
    expect(screen.getByRole('region', { name: 'מה עדיף?' })).toHaveTextContent(/עדיף:.*g6/);
    again.unmount();

    // Only the level that disagrees is left: the item's own solution still makes a card.
    localStorage.clear();
    await db.trainingItems.bulkPut(items);
    await db.analyses.filter((a) => a.profile === 'balanced').delete();
    renderAt('/train');
    await userEvent.click(await screen.findByRole('button', { name: '🔑 פתרון' }));
    expect(screen.getByRole('region', { name: 'מה עדיף?' })).toHaveTextContent(/עדיף:.*g6/);
  });

  it('a skip moves the exercise to tomorrow and ends the session', async () => {
    await seedScholar();
    renderAt('/train');
    await userEvent.click(await screen.findByRole('button', { name: 'דלג' }));
    expect(await screen.findByText('⏭ דילגת')).toBeInTheDocument();
    await waitFor(async () =>
      expect((await db.trainingItems.toArray())[0]!.history.map((h) => h.result)).toEqual([
        'skipped',
      ]),
    );
  });

  it('a double tap on "skip" skips one exercise, not two', async () => {
    await seedScholar();
    const first = renderAt('/train');
    await screen.findByRole('button', { name: 'דלג' });
    first.unmount();
    localStorage.clear();
    const [item] = await db.trainingItems.toArray();
    await db.trainingItems.add({ ...item!, id: 'second' });
    renderAt('/train');
    expect(await screen.findByText('1 מתוך 2')).toBeInTheDocument();
    await userEvent.dblClick(screen.getByRole('button', { name: 'דלג' }));
    expect(await screen.findByText('2 מתוך 2')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'דלג' })).toBeInTheDocument();
  });

  it('says so when there is nothing for today', async () => {
    await db.games.clear();
    await db.trainingItems.clear();
    renderAt('/train');
    expect(await screen.findByText('אין תרגילים להיום.')).toBeInTheDocument();
  });
});

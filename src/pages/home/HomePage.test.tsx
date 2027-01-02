import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { db } from '../../db/db';
import { importGames, NO_FILTERS } from '../../services/import/importGames';
import { newGame, DEFAULT_SETUP, saveBotGame } from '../../services/bot/game';
import { game, opp, stats } from '../../services/profile/testData';
import { HomePage } from './HomePage';

const renderHome = () =>
  render(
    <MemoryRouter>
      <HomePage />
    </MemoryRouter>,
  );

beforeEach(async () => {
  localStorage.clear();
  await db.games.clear();
  await db.trainingItems.clear();
  await db.gameStats.clear();
});

describe('home', () => {
  it('with no games, leads straight to import', async () => {
    renderHome();
    expect(await screen.findByRole('link', { name: 'ייבוא משחקים' })).toHaveAttribute(
      'href',
      '/import',
    );
  });

  it('with games but no exercises yet, leads to the library', async () => {
    await importGames('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0', {
      source: 'paste',
      filters: NO_FILTERS,
      username: null,
    });
    renderHome();
    expect(await screen.findByRole('link', { name: 'לספרייה' })).toHaveAttribute(
      'href',
      '/library',
    );
    expect(screen.queryByRole('link', { name: 'ייבוא משחקים' })).toBeNull();
  });

  it('offers to continue a bot game only while it can go on', async () => {
    const game = newGame({ ...DEFAULT_SETUP, color: 'white' });
    saveBotGame({ ...game, moves: ['e2e4', 'e7e5'] });
    const page = renderHome();
    expect(await screen.findByRole('link', { name: 'המשך משחק' })).toBeInTheDocument();
    page.unmount();
    // The user's time ran out while the app was closed.
    saveBotGame({
      ...game,
      moves: ['e2e4', 'e7e5'],
      clock: { initialMs: 60_000, left: [50_000, 50_000], since: Date.now() - 3_600_000 },
    });
    renderHome();
    expect(await screen.findByRole('link', { name: 'שחק' })).toBeInTheDocument();
  });

  it('shows the last accuracy, the top strength and weakness, and recent games', async () => {
    // Ten analysed games: forks always found, pins missed in 7 of 8.
    const games = Array.from({ length: 10 }, (_, i) =>
      game(i, { white: 'me', black: `rival${i}`, accuracy: { white: 60 + i } }),
    );
    await db.games.bulkPut(games);
    await db.gameStats.bulkPut(
      games.map((_, i) =>
        stats(i, {
          accuracy: 60 + i,
          opportunities: i < 8 ? [opp('fork', true), opp('pin', i === 7)] : [],
        }),
      ),
    );
    renderHome();
    const accuracy = await screen.findByRole('region', { name: 'דיוק אחרון ומגמה' });
    expect(accuracy).toHaveTextContent('69');
    expect(accuracy).toHaveTextContent('ממוצע ב-10 האחרונים: 65');
    // Lesson 23: how many games, and how many from the last month; no small-sample warning.
    expect(accuracy).toHaveTextContent('מבוסס על 10 משחקים מנותחים, מהם 0 מהחודש האחרון');
    const highlights = screen.getByRole('region', { name: 'חוזקה וחולשה' });
    expect(highlights).toHaveTextContent('מזלגות');
    expect(highlights).toHaveTextContent('ריתוקים');
    expect(screen.getByRole('region', { name: 'המלצה' })).toBeInTheDocument();
    const recent = await screen.findByRole('region', { name: 'משחקים אחרונים' });
    expect(recent).toHaveTextContent('rival9');
    expect(recent).not.toHaveTextContent('rival6');
  });
});

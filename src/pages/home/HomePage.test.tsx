import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { db } from '../../db/db';
import { importGames, NO_FILTERS } from '../../services/import/importGames';
import { newGame, DEFAULT_SETUP, saveBotGame } from '../../services/bot/game';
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
});

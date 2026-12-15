import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { db, liveGames } from '../../db/db';
import { importGames, NO_FILTERS } from '../../services/import/importGames';
import { rememberFilters } from '../../services/library/library';
import { LibraryPage } from './LibraryPage';

const fixtures = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const read = (name: string) => fixtures[`../../../fixtures/games/${name}`]!;

function renderPage() {
  return render(
    <MemoryRouter>
      <LibraryPage />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  rememberFilters(); // start from no filters
  await Promise.all([db.games.clear(), db.importBatches.clear()]);
});

describe('library page', () => {
  it('shows an empty state with an import button', async () => {
    renderPage();
    expect(await screen.findByText('עוד אין משחקים בספרייה')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'ייבוא' })[0]).toHaveAttribute('href', '/import');
  });

  it('lists games with opponent, result and tags; searches by opponent', async () => {
    await importGames(read('multi.pgn'), {
      source: 'file',
      filters: NO_FILTERS,
      username: 'coach_tester',
    });
    renderPage();
    const list = await screen.findByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('opponent_one')).toBeInTheDocument();
    expect(screen.getAllByText('מוחרג: קצר').length).toBeGreaterThan(0);
    expect(screen.getAllByText('ניצחון').length).toBeGreaterThan(0);

    await userEvent.type(screen.getByLabelText('חיפוש יריב'), 'four');
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('opponent_four')).toBeInTheDocument();
  });

  it("shows an analysed game's accuracy for the user's side and colors its row", async () => {
    const { items } = await importGames(read('multi.pgn'), {
      source: 'file',
      filters: NO_FILTERS,
      username: 'coach_tester',
    });
    const id = items.find((i) => i.gameId)!.gameId!;
    const game = (await db.games.get(id))!;
    const mine =
      game.userColor === 'white' ? { white: 87.54, black: 61 } : { white: 61, black: 87.54 };
    await db.games.update(id, { accuracy: mine });
    renderPage();
    const row = (await screen.findByText(/דיוק/)).closest('li')!;
    expect(row).toHaveTextContent('דיוק ⁦87.5⁩');
    expect(row).toHaveAttribute('data-analysed', 'true');
    const others = within(screen.getByRole('list'))
      .getAllByRole('listitem')
      .filter((li) => li !== row);
    for (const li of others) expect(li).toHaveAttribute('data-analysed', 'false');
  });

  it('deletes a game after confirmation (soft delete)', async () => {
    await importGames(read('chesscom-single.pgn'), {
      source: 'paste',
      filters: NO_FILTERS,
      username: null,
    });
    renderPage();
    expect(await screen.findByText('צבע לא זוהה', { selector: 'span' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'פעולות' }));
    await userEvent.click(screen.getByRole('button', { name: 'מחיקה' }));
    await userEvent.click(screen.getByRole('button', { name: 'כן, מחק' }));
    expect(await screen.findByText('עוד אין משחקים בספרייה')).toBeInTheDocument();
    await waitFor(async () => expect(await liveGames()).toHaveLength(0));
    expect(await db.games.count()).toBe(1);
  });
});

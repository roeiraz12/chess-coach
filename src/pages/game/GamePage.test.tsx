import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { db } from '../../db/db';
import { importGames, NO_FILTERS } from '../../services/import/importGames';
import { lastGameId } from '../../services/game/lastGame';
import { GamePage } from './GamePage';

const fixtures = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});

async function openFixture(name: string) {
  await db.games.clear();
  const { items } = await importGames(fixtures[`../../../fixtures/games/${name}`]!, {
    source: 'paste',
    filters: NO_FILTERS,
    username: 'coach_tester',
  });
  const id = items[0]!.gameId!;
  render(
    <MemoryRouter initialEntries={[`/game/${id}`]}>
      <Routes>
        <Route path="/game/:id" element={<GamePage />} />
      </Routes>
    </MemoryRouter>,
  );
  return id;
}

const current = () =>
  document.querySelector('[aria-current="true"]')?.textContent?.replace(/[⁦⁩]/g, '');

describe('game screen', () => {
  it('shows players, moves with variations, and remembers the game', async () => {
    const id = await openFixture('variations.pgn');
    expect(await screen.findByText('opponent_three')).toBeInTheDocument();
    expect(screen.getByText('Sicilian')).toBeInTheDocument(); // a comment inside a variation
    await waitFor(() => expect(lastGameId()).toBe(id));
  });

  it('navigates with the buttons, the keyboard and the move list', async () => {
    await openFixture('variations.pgn');
    const next = await screen.findByRole('button', { name: /הבא/ });
    expect(screen.getByRole('button', { name: /הקודם/ })).toBeDisabled();

    await userEvent.click(next);
    expect(current()).toBe('e4'); // the main line is a table: the number has its own column
    await userEvent.keyboard('{ArrowRight}');
    expect(current()).toBe('e5');
    await userEvent.keyboard('{End}');
    expect(current()).toBe('a6!');
    expect(next).toBeDisabled();
    await userEvent.keyboard('{Home}');
    expect(current()).toBeUndefined(); // the start position has no move

    await userEvent.click(screen.getByRole('button', { name: /3\. ♗c4/ }));
    expect(current()).toBe('3. ♗c4');
    await userEvent.click(screen.getByRole('button', { name: /סוף/ }));
    expect(current()).toBe('4. c3'); // the end of this variation
  });

  it('says so when the game does not exist', async () => {
    render(
      <MemoryRouter initialEntries={['/game/nope']}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('המשחק לא נמצא')).toBeInTheDocument();
    expect(within(document.body).getByRole('link', { name: 'לספרייה' })).toHaveAttribute(
      'href',
      '/library',
    );
  });
});

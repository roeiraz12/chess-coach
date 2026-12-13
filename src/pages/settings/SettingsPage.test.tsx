import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { db, getProfile } from '../../db/db';
import { SettingsPage } from './SettingsPage';

function renderPage() {
  return render(
    <MemoryRouter>
      <SettingsPage />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await db.settings.clear();
  await db.games.clear();
});

describe('settings page', () => {
  it('saves the username', async () => {
    renderPage();
    const input = await screen.findByLabelText('שם המשתמש שלך ב-Chess.com');
    await userEvent.type(input, '  coach_tester ');
    await userEvent.click(screen.getByRole('button', { name: 'שמור' }));
    await waitFor(async () => expect((await getProfile()).chessUsername).toBe('coach_tester'));
    expect(await screen.findByText('נשמר')).toBeInTheDocument();
  });

  it('switches notation, figurine by default', async () => {
    renderPage();
    const figurine = await screen.findByRole('button', { name: /ציורי/ });
    const san = screen.getByRole('button', { name: /אותיות/ });
    expect(figurine).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(san);
    await waitFor(() => expect(san).toHaveAttribute('aria-pressed', 'true'));
    expect((await getProfile()).settings.moveNotation).toBe('san');
  });
});

import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { db, getProfile, saveProfile } from '../../db/db';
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

  it('turns the sounds off and on, on by default', async () => {
    renderPage();
    const on = await screen.findByRole('button', { name: 'פועל' });
    const off = screen.getByRole('button', { name: 'כבוי' });
    expect(on).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(off);
    await waitFor(() => expect(off).toHaveAttribute('aria-pressed', 'true'));
    expect((await getProfile()).settings.sounds).toBe(false);
    await userEvent.click(on);
    await waitFor(async () => expect((await getProfile()).settings.sounds).toBe(true));
  });

  it('leaves bot games out of the profile unless asked', async () => {
    renderPage();
    const group = await screen.findByRole('group', { name: 'פרופיל: לכלול משחקים מול בוט' });
    const yes = within(group).getByRole('button', { name: 'כן' });
    expect(within(group).getByRole('button', { name: 'לא' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await userEvent.click(yes);
    await waitFor(async () => expect((await getProfile()).settings.profileIncludesBots).toBe(true));
  });

  it('deletes all data only after the second tap', async () => {
    await saveProfile({ chessUsername: 'coach_tester' });
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'מחק את כל הנתונים' }));
    // The first tap only asks.
    expect(screen.getByRole('alertdialog')).toHaveTextContent('אי אפשר לבטל');
    expect((await getProfile()).chessUsername).toBe('coach_tester');

    await userEvent.click(screen.getByRole('button', { name: 'ביטול' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'מחק את כל הנתונים' }));
    await userEvent.click(screen.getByRole('button', { name: 'כן, מחק הכל' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/'));
    expect(await db.settings.count()).toBe(0);
    vi.unstubAllGlobals();
  });
});

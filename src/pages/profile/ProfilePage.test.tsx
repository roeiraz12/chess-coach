import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { db } from '../../db/db';
import { game, opp, stats } from '../../services/profile/testData';
import { ProfilePage } from './ProfilePage';
import { ProfileDetails } from './ProfileDetails';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/profile/details" element={<ProfileDetails />} />
      </Routes>
    </MemoryRouter>,
  );

/**
 * Ten games. Forks: found in all 8 (a strength). Pins: missed in 7 of 8 (a weakness), three of
 * them in the games played with Black. One more game waits for its analysis.
 */
async function seed() {
  const games = Array.from({ length: 11 }, (_, i) =>
    game(i, { userColor: i < 3 ? 'black' : 'white' }),
  );
  await db.games.bulkPut(games);
  await db.gameStats.bulkPut(
    games.slice(0, 10).map((g, i) =>
      stats(i, {
        userColor: g.userColor!,
        opportunities: i < 8 ? [opp('fork', true, 11), opp('pin', i === 7, 20 + i)] : [],
      }),
    ),
  );
}

beforeEach(async () => {
  localStorage.clear();
  await db.games.clear();
  await db.gameStats.clear();
});

describe('the player profile page', () => {
  it('shows only coverage, strengths, weaknesses and one recommendation on entry', async () => {
    await seed();
    renderAt('/profile');
    expect(await screen.findByText('מבוסס על 10 מתוך 11 משחקים; 1 ממתינים לניתוח')).toBeVisible();
    const panel = screen.getByRole('tabpanel');
    expect(within(panel).getByText('מזלגות')).toBeVisible();
    expect(within(panel).getByText(/מצאת 8 מתוך 8/)).toBeVisible();
    // "Practice this" only on weaknesses (lesson 29).
    expect(within(panel).queryByRole('button', { name: 'תרגל את זה' })).toBeNull();

    await userEvent.click(screen.getByRole('tab', { name: 'חולשות' }));
    expect(within(screen.getByRole('tabpanel')).getByText('ריתוקים')).toBeVisible();
    expect(within(screen.getByRole('tabpanel')).getByText(/פספסת 7 מתוך 8/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'תרגל את זה' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'המלצה' })).toHaveTextContent(
      'ריתוקים שהוחמצו · 5 רגעים',
    );
    expect(screen.getByRole('link', { name: 'פירוט מלא ←' })).toBeVisible();
  });

  it('the color filter applies to everything and goes on to the details', async () => {
    await seed();
    renderAt('/profile');
    await userEvent.click(await screen.findByRole('button', { name: 'שחור' }));
    // Three games with Black: a small sample, so nothing is marked.
    expect(await screen.findByText('מבוסס על 3 משחקים')).toBeVisible();
    expect(screen.getByText(/פחות מ-10 משחקים מנותחים/)).toBeVisible();
    expect(screen.getByText('אין עדיין מספיק נתונים')).toBeVisible();
    expect(screen.getByRole('link', { name: 'פירוט מלא ←' })).toHaveAttribute(
      'href',
      '/profile/details?color=black',
    );
  });

  it('the details list the missed pins with a link to each position', async () => {
    await seed();
    renderAt('/profile/details?color=black&page=mistakes');
    expect(await screen.findByText('ריתוקים שהוחמצו: 3')).toBeVisible();
    const links = screen
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
      .filter((h) => h?.startsWith('/game/'));
    expect(links).toEqual(['/game/g2?ply=21', '/game/g1?ply=20', '/game/g0?ply=19']);

    await userEvent.click(screen.getByRole('button', { name: 'הבא ←' }));
    expect(screen.getByRole('tab', { name: 'מגמות' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'התקפה' }));
    expect(await screen.findByText('מצאת · שיעור כללי 50%')).toBeVisible();
  });
});

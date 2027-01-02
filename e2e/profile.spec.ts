import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const pgn = readFileSync(new URL('../fixtures/games/chesscom-single.pgn', import.meta.url), 'utf8');

/** The profile's per-game summaries saved so far (IndexedDB). */
function summaries(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const req = indexedDB.open('chess-coach');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    const n = await new Promise<number>((r) => {
      const q = db.transaction('gameStats').objectStore('gameStats').count();
      q.onsuccess = () => r(q.result);
    });
    db.close();
    return n;
  });
}

test('an analysed game reaches the profile; the details change page by swipe', async ({ page }) => {
  test.setTimeout(180_000);
  // The username gives the user's color; the fast level keeps the analysis short.
  await page.goto('/more/settings');
  await page.getByLabel('שם המשתמש שלך ב-Chess.com').fill('coach_tester');
  await page.getByRole('button', { name: 'שמור' }).click();
  await page.getByRole('button', { name: /מהיר/ }).click();

  await page.goto('/profile');
  await expect(page.getByText(/אחרי ייבוא וניתוח משחקים/)).toBeVisible();

  await page.goto('/import');
  await page.getByLabel('הדבק כאן PGN של משחק').fill(pgn);
  await page.getByRole('button', { name: 'ייבא', exact: true }).click();
  await expect(page).toHaveURL(/\/game\//);
  await expect.poll(() => summaries(page), { timeout: 150_000 }).toBe(1);

  await page.goto('/profile');
  await expect(page.getByText('מבוסס על 1 משחקים')).toBeVisible();
  await expect(page.getByText(/פחות מ-10 משחקים מנותחים/)).toBeVisible();

  await page.getByRole('link', { name: 'פירוט מלא ←' }).click();
  await expect(page.getByRole('tab', { name: 'התקפה' })).toHaveAttribute('aria-selected', 'true');
  // A finger moving right brings the next page (lesson 30).
  const panel = page.getByRole('tabpanel');
  const box = (await panel.boundingBox())!;
  const y = box.y + Math.min(40, box.height / 2);
  await page.mouse.move(box.x + 40, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 240, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole('tab', { name: 'הגנה' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'הבא ←' }).click();
  await expect(page.getByRole('tab', { name: 'שלבים' })).toHaveAttribute('aria-selected', 'true');
});

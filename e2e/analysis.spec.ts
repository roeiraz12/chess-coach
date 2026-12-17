import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const pgn = readFileSync(new URL('../fixtures/games/chesscom-single.pgn', import.meta.url), 'utf8');

/** Positions of the game already saved by the engine (IndexedDB, any level). */
function savedPositions(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const req = indexedDB.open('chess-coach');
    const db = await new Promise<IDBDatabase>((r) => (req.onsuccess = () => r(req.result)));
    const all = await new Promise<{ positions: unknown[] }[]>((r) => {
      const q = db.transaction('analyses').objectStore('analyses').getAll();
      q.onsuccess = () => r(q.result);
    });
    db.close();
    return Math.max(0, ...all.map((a) => a.positions.length));
  });
}

/** "מנתח 12/34 · עצור" → 12 */
async function shownDone(page: Page): Promise<number> {
  const text = await page.getByText(/מנתח \d+\/\d+/).textContent();
  return Number(/מנתח (\d+)\//.exec(text ?? '')![1]);
}

test('analyses a game with the real engine, resumes after a reload, then shows the summary, graph and grade badges', async ({
  page,
}) => {
  test.setTimeout(180_000);
  // The fast level keeps the test short; the engine is the real Stockfish build.
  await page.goto('/more/settings');
  await page.getByRole('button', { name: /מהיר/ }).click();

  await page.goto('/import');
  await page.getByLabel('הדבק כאן PGN של משחק').fill(pgn);
  await page.getByRole('button', { name: 'ייבא', exact: true }).click();
  await expect(page).toHaveURL(/\/game\//);

  // Wait for a few positions, then reload in the middle.
  await expect(page.getByText(/מנתח \d+\/\d+/)).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => savedPositions(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(4);
  const before = await savedPositions(page);
  await page.reload();

  // It goes on from where it was, not from the start.
  await expect(page.getByText(/מנתח \d+\/\d+/)).toBeVisible({ timeout: 60_000 });
  expect(await shownDone(page)).toBeGreaterThanOrEqual(before);

  // Done: every move has its grade badge, and the eval graph is under the moves.
  // Done in front of the user: the summary pops up; a tap on "close" closes it.
  const summary = page.getByRole('dialog', { name: 'סיכום המשחק' });
  await expect(summary).toBeVisible({ timeout: 120_000 });
  // "Full summary" opens the summary tab (A3.2), with the opening; back to the moves by tap.
  await summary.getByRole('button', { name: 'לסיכום המלא' }).click();
  await expect(summary).toBeHidden();
  await expect(page.getByRole('tab', { name: 'סיכום' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('region', { name: 'פתיחה' })).toBeVisible();
  await page.getByRole('tab', { name: 'מסעים' }).click();
  await expect(page.getByRole('img', { name: 'גרף הערכה' })).toBeVisible();
  await expect(page.locator('[data-grade]').first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: /הבא/ }).click();
  await expect(page.locator('.cg-custom-svgs circle').first()).toBeAttached(); // badge on the board
});

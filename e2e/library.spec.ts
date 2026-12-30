import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const pgn = readFileSync(new URL('../fixtures/games/chesscom-single.pgn', import.meta.url), 'utf8');

test('paste a game, find it in the library after a reload and offline', async ({
  page,
  context,
}) => {
  await page.goto('/library');
  await expect(page.getByText('עוד אין משחקים בספרייה')).toBeVisible();
  await page.getByRole('link', { name: 'ייבוא' }).first().click();

  await page.getByLabel('הדבק כאן PGN של משחק').fill(pgn);
  await page.getByRole('button', { name: 'ייבא', exact: true }).click();

  // The game screen: both players, the board, the move list.
  await expect(page).toHaveURL(/\/game\//);
  await expect(page.getByText('opponent_one').first()).toBeVisible();
  await expect(page.locator('cg-board')).toBeVisible();
  await page.getByRole('button', { name: /הבא/ }).click();
  await expect(page.locator('[aria-current="true"]')).toContainText('e4');

  // Stored on the device: still there after a reload.
  await page.goto('/library');
  await expect(page.getByText('opponent_one')).toBeVisible();
  await page.reload();
  await expect(page.getByText('opponent_one')).toBeVisible();

  // Offline (airplane mode): the service worker serves the app, IndexedDB the games.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // let the service worker control the page
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('opponent_one')).toBeVisible();
  await page.getByText('opponent_one').click();
  await expect(page.locator('cg-board')).toBeVisible();
  await context.setOffline(false);
});

test('an illegal move is reported with the move', async ({ page }) => {
  await page.goto('/import');
  await page
    .getByLabel('הדבק כאן PGN של משחק')
    .fill(readFileSync(new URL('../fixtures/games/illegal-move.pgn', import.meta.url), 'utf8'));
  await page.getByRole('button', { name: 'ייבא', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('מסע לא חוקי');
  await expect(page.getByRole('alert')).toContainText('7. Nxe5');
});

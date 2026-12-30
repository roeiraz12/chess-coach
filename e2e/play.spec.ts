import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 360, height: 640 } });

/** Puts a game against the bot on the device and opens it, on the user's turn. */
async function openGame(page: Page, startFen: string) {
  await page.goto('/settings');
  await page.evaluate((fen) => {
    const game = {
      id: 'e2e',
      startedAt: new Date().toISOString(),
      userColor: 'white',
      level: 1,
      safety: true,
      startFen: fen,
      moves: [],
      clock: { initialMs: 600_000, left: [], since: Date.now() },
    };
    localStorage.setItem('chess-coach:bot-game', JSON.stringify(game));
  }, startFen);
  await page.goto('/play');
  await expect(page.locator('cg-board')).toBeVisible();
  return (await page.locator('cg-board').boundingBox())!;
}

test('bot page on a narrow phone: the board stays in place and nothing is cut', async ({
  page,
}) => {
  const full = await openGame(page, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  // Nearly every piece was taken: the longest row of taken pieces, next to a clock.
  const empty = await openGame(page, '4k3/p7/8/8/8/8/P7/4K3 w - - 0 1');
  expect(empty).toEqual(full);
  const button = page.getByRole('button', { name: 'משחק חדש' });
  await expect(button).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('settings do not end the game, a move gets an answer, and resigning ends it', async ({
  page,
}) => {
  const board = await openGame(page, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const tap = (file: number, rank: number) =>
    page.mouse.click(
      board.x + (file - 0.5) * (board.width / 8),
      board.y + (8.5 - rank) * (board.height / 8),
    );
  await tap(5, 2);
  await tap(5, 4);
  const movesPlayed = () =>
    page.evaluate(
      () =>
        (JSON.parse(localStorage.getItem('chess-coach:bot-game')!) as { moves: string[] }).moves
          .length,
    );
  await expect.poll(movesPlayed, { timeout: 30_000 }).toBe(2);

  await page.getByRole('button', { name: 'הגדרות' }).click();
  // The button is at the bottom of a long page: the game must still open at its top.
  await page.getByRole('button', { name: 'חזרה למשחק' }).click();
  expect(await movesPlayed()).toBe(2);
  expect(await page.locator('cg-board').boundingBox()).toEqual(board);
  // The queue bar comes and goes during a game: the board keeps its size.
  await page.evaluate(() => document.documentElement.style.setProperty('--queue-height', '49px'));
  expect(await page.locator('cg-board').boundingBox()).toEqual(board);

  await page.getByRole('button', { name: 'כניעה' }).click();
  await expect(page.getByText('להיכנע?')).toBeVisible();
  await page.getByRole('button', { name: 'כניעה' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'הבוט ניצח' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'לניתוח' })).toBeVisible();
});

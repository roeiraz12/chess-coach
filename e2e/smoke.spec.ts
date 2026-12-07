import { expect, test } from '@playwright/test';

test('the shell opens right-to-left and the bottom nav works', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('בית');

  await page.getByRole('link', { name: 'פרופיל' }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('פרופיל');
});

test('the manifest is served', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.ok()).toBe(true);
  const manifest = await res.json();
  expect(manifest.dir).toBe('rtl');
  expect(manifest.lang).toBe('he');
});

test('the lite engine answers "readyok"', async ({ page }) => {
  await page.goto('/lab/engine');
  const ok = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const w = new Worker('/engine/sf-19.0.1/stockfish-19-lite-single.js');
        w.onmessage = (e) => {
          if (String(e.data).includes('readyok')) resolve(true);
        };
        w.postMessage('uci');
        w.postMessage('isready');
        setTimeout(() => resolve(false), 15000);
      }),
  );
  expect(ok).toBe(true);
});

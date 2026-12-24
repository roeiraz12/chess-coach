import { expect, test } from '@playwright/test';

/** Spec A5: in an automated check, level 1 loses much more material than level 8. */
test('bot level 1 gives away much more material than level 8 (real engine)', async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto('/lab/bots');
  await page.getByRole('button', { name: 'הרץ' }).click();
  const material = async (level: number) =>
    Number(await page.locator(`[data-level="${level}"]`).getAttribute('data-material'));
  await expect(page.locator('[data-level="8"]')).not.toHaveAttribute('data-material', '', {
    timeout: 280_000,
  });
  const low = await material(1);
  const high = await material(8);
  console.log(`material at the end: level 1 ${low}, level 8 ${high}`);
  expect(high - low).toBeGreaterThanOrEqual(5);
});

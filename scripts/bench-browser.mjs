// Runs the /lab/engine bench in Chromium on this computer and saves the JSON report.
//
//   npm run engine:copy-full && npm run build && npm run preview   (in another terminal)
//   node scripts/bench-browser.mjs [--headed] [--label pc]
//
// Same page and same buttons the phones use, so the numbers are comparable.
/* global document */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const label = args.includes('--label') ? args[args.indexOf('--label') + 1] : 'pc';
const base = 'http://localhost:4173';

// [chip label, threads or null]
const plan = [
  ['קל · ליבה אחת', null],
  ['מלא · ליבה אחת', null],
  ['קל · כמה ליבות', 1],
  ['קל · כמה ליבות', 4],
  ['מלא · כמה ליבות', 4],
];

const browser = await chromium.launch({ headless: !args.includes('--headed') });
const page = await browser.newPage();
page.setDefaultTimeout(30 * 60 * 1000);
await page.goto(`${base}/lab/engine`);
await page.getByPlaceholder('pc / nord4 / iphone').fill(label);

async function runTest(button) {
  await page.getByRole('button', { name: button, exact: true }).click();
  await page.waitForFunction(() =>
    /הסתיים|שגיאה/.test(document.querySelector('[aria-live]')?.textContent ?? ''),
  );
  const status = await page.locator('[aria-live]').textContent();
  console.log('   ', status);
}

for (const [chip, threads] of plan) {
  console.log(chip, threads ?? '');
  await page.getByRole('radio', { name: new RegExp(chip) }).click();
  if (threads) await page.locator('select').first().selectOption(String(threads));
  await runTest('מהירות');
  await runTest('משחק שלם');
  if (!threads) await runTest('דטרמיניזם');
}
await runTest('זיכרון');

const href = await page.getByRole('link', { name: 'הורד JSON' }).getAttribute('href');
const json = decodeURIComponent(href.slice(href.indexOf(',') + 1));
const outDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'docs',
  'experiments',
  'engine-results',
);
mkdirSync(outDir, { recursive: true });
const out = join(outDir, `${label}-chromium-${new Date().toISOString().slice(0, 10)}.json`);
writeFileSync(out, json);
console.log('saved', out);
await browser.close();

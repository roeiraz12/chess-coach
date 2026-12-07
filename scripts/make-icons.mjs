// Renders public/icons/icon.svg into the PNG sizes the PWA manifest and iOS need.
// Run once after changing the SVG:  node scripts/make-icons.mjs
// Uses the Chromium that Playwright installs (npx playwright install chromium).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const svg = readFileSync(join(dir, 'icon.svg'), 'utf8');
const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;

// maskable: the whole square is background, the drawing sits in the inner 80% "safe zone".
const targets = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
  { file: 'icon-maskable-512.png', size: 512, maskable: true },
];

const browser = await chromium.launch();
for (const { file, size, maskable } of targets) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = maskable ? Math.round(size * 0.8) : size;
  await page.setContent(
    `<body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${maskable ? '#2f5d50' : 'transparent'}">
       <img src="${dataUrl}" width="${inner}" height="${inner}">
     </body>`,
  );
  await page.screenshot({ path: join(dir, file), omitBackground: !maskable });
  await page.close();
  console.log('wrote', file);
}
await browser.close();

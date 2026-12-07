// Copies the pinned Stockfish engine files from node_modules into public/engine/.
//
//   node scripts/copy-engine.mjs          → lite builds only (these are deployed)
//   node scripts/copy-engine.mjs --full   → also the full builds (~94MB each; local tests only,
//                                           they are over Cloudflare Pages' 25MB file limit)
//
// Runs automatically after `npm install` (postinstall).
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkgDir = join(root, 'node_modules', 'stockfish');
const EXPECTED_VERSION = '19.0.1';

if (!existsSync(pkgDir)) {
  console.log('copy-engine: stockfish is not installed, skipping');
  process.exit(0);
}

const { version } = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
if (version !== EXPECTED_VERSION) {
  console.error(`copy-engine: expected stockfish ${EXPECTED_VERSION}, found ${version}`);
  process.exit(1);
}

const full = process.argv.includes('--full');
const names = ['stockfish-19-lite-single', 'stockfish-19-lite'];
if (full) names.push('stockfish-19-single', 'stockfish-19');

const outDir = join(root, 'public', 'engine', `sf-${version}`);
mkdirSync(outDir, { recursive: true });
for (const name of names) {
  for (const ext of ['.js', '.wasm']) {
    copyFileSync(join(pkgDir, 'bin', name + ext), join(outDir, name + ext));
  }
}
copyFileSync(join(pkgDir, 'Copying.txt'), join(outDir, 'COPYING.txt'));
console.log(`copy-engine: copied ${names.join(', ')} → public/engine/sf-${version}/`);

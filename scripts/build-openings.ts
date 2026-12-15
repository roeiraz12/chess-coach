// Builds src/data/openings.json from the Lichess chess-openings files (CC0, data/chess-openings/).
//
//   npm run openings:build
//
// Every position on the way to a named opening is a book position. The output keeps short keys
// (bookKey) instead of FENs, and names only where a line ends (ADR-0010).
// Runs in Node 22+ (TypeScript type stripping).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chessops/chess';
import { makeFen } from 'chessops/fen';
import { parseSan } from 'chessops/san';
import { bookKey } from '../src/services/openings/bookKey.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data', 'chess-openings');

const book = new Set<string>();
const names: Record<string, [string, string]> = {};
let lines = 0;

for (const file of readdirSync(dir)
  .filter((f) => f.endsWith('.tsv'))
  .sort()) {
  const rows = readFileSync(join(dir, file), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    if (!eco || !name || !pgn) continue;
    const pos = Chess.default();
    for (const token of pgn.split(/\s+/)) {
      if (/^\d+\.+$/.test(token) || token === '') continue;
      const move = parseSan(pos, token);
      if (!move) throw new Error(`${file}: illegal ${token} in ${pgn}`);
      pos.play(move);
      book.add(bookKey(makeFen(pos.toSetup())));
    }
    // Two lines that end in the same position: the later one wins (more specific).
    names[bookKey(makeFen(pos.toSetup()))] = [eco, name];
    lines++;
  }
}

const out = { source: 'lichess-org/chess-openings (CC0)', book: [...book].sort(), names };
writeFileSync(join(root, 'src', 'data', 'openings.json'), JSON.stringify(out) + '\n');
console.log(`${lines} lines, ${book.size} book positions, ${Object.keys(names).length} names`);

// A small sample of Lichess puzzles (CC0, database.lichess.org) for checking the tactical tags
// (spec A4 acceptance). Reads the puzzle file as a stream and stops once every theme has
// PER_THEME puzzles: only a few MB of the 311 MB file are downloaded (owner's approval,
// 2026-12-20). Keeps the position, the moves and the themes; no game links or names.
//
//   node scripts/sample-puzzles.ts
//
// The file is "seekable zstd": it opens with a skippable frame (magic 0x184D2A5?), which
// Node's zstd stream does not skip, so the script drops it before decompressing.
import { createZstdDecompress } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_ = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';
const THEMES = [
  'fork',
  'pin',
  'skewer',
  'discoveredAttack',
  'backRankMate',
  'hangingPiece',
  'mateIn1',
];
const PER_THEME = 60;
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

type Puzzle = { id: string; fen: string; moves: string; themes: string[] };
const picked = new Map<string, Puzzle[]>(THEMES.map((t) => [t, []]));
const full = () => [...picked.values()].every((l) => l.length >= PER_THEME);

let header = true;
let rest = '';
function onText(text: string) {
  const lines = (rest + text).split('\n');
  rest = lines.pop()!;
  for (const line of lines) {
    if (header) {
      header = false;
      continue;
    }
    // PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,...
    const [id, fen, moves, , , popularity, plays, themesText] = line.split(',');
    if (!id || !fen || !moves || !themesText) continue;
    if (Number(popularity) < 85 || Number(plays) < 2000) continue; // well-liked, well-tested
    const themes = themesText.split(' ');
    const theme = THEMES.find((t) => themes.includes(t) && picked.get(t)!.length < PER_THEME);
    if (theme) picked.get(theme)!.push({ id, fen, moves, themes });
  }
}

const res = await fetch(URL_);
if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
const reader = res.body.getReader();
const zstd = createZstdDecompress();
zstd.on('data', (chunk: Buffer) => onText(chunk.toString('utf8')));
let downloaded = 0;
let head = Buffer.alloc(0);
let started = false;
while (!full()) {
  const { done, value } = await reader.read();
  if (done) break;
  downloaded += value.length;
  let data = Buffer.from(value);
  if (!started) {
    // Drop leading skippable frames: 4 bytes magic, 4 bytes size (little endian), the data.
    head = Buffer.concat([head, data]);
    while (head.length >= 8 && (head.readUInt32LE(0) & 0xfffffff0) === 0x184d2a50) {
      const size = head.readUInt32LE(4);
      if (head.length < 8 + size) break;
      head = head.subarray(8 + size);
    }
    if (head.length < 8) continue;
    started = true;
    data = head;
  }
  if (!zstd.write(data)) await new Promise((r) => zstd.once('drain', r));
}
await reader.cancel();
zstd.destroy();

const puzzles = [...picked.values()].flat();
writeFileSync(
  join(root, 'fixtures/lichess-puzzles.json'),
  JSON.stringify({
    source:
      'Lichess puzzle database (CC0), database.lichess.org; sampled by scripts/sample-puzzles.ts',
    puzzles,
  }) + '\n',
);
console.log(
  `downloaded ${(downloaded / 1e6).toFixed(1)} MB; kept ${puzzles.length}:`,
  Object.fromEntries([...picked].map(([t, l]) => [t, l.length])),
);
process.exit(0);

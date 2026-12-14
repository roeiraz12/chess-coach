import { parseGames, type ParsedGame } from './parse';
import { fieldsFromHeaders, speedFromTimeControl } from './headers';
import { normalizedGameKey, sha256Hex, uuidV5 } from './hash';
import { mainline, pathTo } from './tree';

// Vite reads the fixture files as text at test time (no Node file APIs in app code).
const publicGames = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});
function read(name: string): string {
  const text = publicGames[`../../../fixtures/games/${name}`];
  if (text === undefined) throw new Error(`missing fixture ${name}`);
  return text;
}

function only(text: string): Extract<ParsedGame, { ok: true }> {
  const [g] = parseGames(text);
  if (!g?.ok) throw new Error('expected a parsed game');
  return g;
}

describe('parseGames', () => {
  it('reads a Chess.com game: moves, clocks, and the final position', () => {
    const g = only(read('chesscom-single.pgn'));
    const line = mainline(g.tree);
    expect(line).toHaveLength(34); // root + 33 half-moves
    expect(line[1]).toMatchObject({ san: 'e4', uci: 'e2e4', moveNumber: '1.', clockMs: 598100 });
    expect(line[2]).toMatchObject({ san: 'e5', moveNumber: '1...', clockMs: 597000 });
    expect(line[23]).toMatchObject({ san: 'O-O-O', uci: 'e1c1' });
    expect(line.at(-1)).toMatchObject({ san: 'Rd8#', ply: 33 });
    expect(line.at(-1)!.fen).toBe('1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17');
    // Clock commands are not comment text.
    expect(line[1]!.comment).toBeUndefined();
    expect(g.pgn).toContain('[%clk 0:09:58.1]');
  });

  it('points to the illegal move by number', () => {
    const [g] = parseGames(read('illegal-move.pgn'));
    expect(g).toMatchObject({ ok: false, error: { kind: 'illegal-move', move: '7. Nxe5' } });
  });

  it('reports text with no game in it', () => {
    const results = parseGames(read('broken.pgn'));
    expect(results.length).toBeGreaterThan(0);
    expect(results.every((r) => !r.ok)).toBe(true);
  });

  it('keeps variations and comments as a tree', () => {
    const g = only(read('variations.pgn'));
    const line = mainline(g.tree).map((n) => n.san);
    expect(line).toEqual(['', 'e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
    const e4 = mainline(g.tree)[1]!;
    expect(e4.children).toHaveLength(2); // 1... e5 and 1... c5
    const c5 = g.tree.nodes[e4.children[1]!]!;
    expect(c5).toMatchObject({ san: 'c5', moveNumber: '1...' });
    const sicilian = g.tree.nodes[c5.children[0]!]!;
    expect(sicilian.comment).toBe('Sicilian');
    expect(pathTo(g.tree, sicilian.id).map((n) => n.san)).toEqual(['', 'e4', 'c5', 'Nf3']);
    expect(g.tree.nodes.root!.comment).toBe('Opening with variations');
    expect(mainline(g.tree).at(-1)!.nags).toEqual([1]);
  });

  it('splits a file into separate games', () => {
    const results = parseGames(read('multi.pgn'));
    expect(results.map((r) => r.ok)).toEqual([true, true, true]);
    expect(results.map((r) => r.headers.White)).toEqual([
      'coach_tester',
      'opponent_four',
      'coach_tester',
    ]);
  });

  it('parses a real Chess.com Chess960 game from its start position', () => {
    const g = only(read('chess960-chesscom.pgn'));
    expect(fieldsFromHeaders(g.headers).variant).toBe('chess960');
    expect(mainline(g.tree).length).toBeGreaterThan(100);
  });
});

describe('fieldsFromHeaders', () => {
  it('maps Chess.com headers to game fields', () => {
    const f = fieldsFromHeaders(only(read('chesscom-single.pgn')).headers);
    expect(f).toMatchObject({
      white: 'coach_tester',
      black: 'opponent_one',
      whiteElo: 410,
      blackElo: 398,
      result: '1-0',
      date: '2026-11-02T19:05:11.000Z',
      timeControl: '600',
      speed: 'rapid',
      variant: 'standard',
      eco: 'C41',
      platform: 'chess.com',
      platformGameUrl: 'https://www.chess.com/game/live/100000000001',
    });
  });

  it('treats a game from a custom position as "other"', () => {
    expect(fieldsFromHeaders({ SetUp: '1', FEN: '8/8/8/8/8/8/8/K6k w - - 0 1' }).variant).toBe(
      'other',
    );
  });

  it.each([
    ['60', 'bullet'],
    ['180+2', 'blitz'],
    ['600', 'rapid'],
    ['900+10', 'rapid'],
    ['5400+30', 'classical'],
    ['1/86400', 'daily'],
    [undefined, 'unknown'],
  ])('time control %s is %s', (tc, speed) => {
    expect(speedFromTimeControl(tc)).toBe(speed);
  });
});

describe('game identity', () => {
  it('gives the same id to the same game, whatever the comments', async () => {
    const a = only(read('chesscom-single.pgn'));
    const b = only(read('chesscom-single.pgn').replace(/\{\[%clk [^}]*\]\}/g, ''));
    const uci = (g: typeof a) =>
      mainline(g.tree)
        .slice(1)
        .map((n) => n.uci);
    const keyA = normalizedGameKey(a.headers, uci(a));
    expect(normalizedGameKey(b.headers, uci(b))).toBe(keyA);
    const id = await uuidV5(await sha256Hex(keyA));
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await uuidV5(await sha256Hex(keyA))).toBe(id);
  });

  it('matches the RFC 4122 v5 test vector', async () => {
    // uuid5(NAMESPACE_DNS, "python.org") from Python's uuid module.
    expect(await uuidV5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(
      '886313e1-3b8a-5372-9b90-0c9aee199e5d',
    );
  });
});

// The owner's monthly file stays on this computer (gitignored); CI skips this.
const privateFiles = Object.values(
  import.meta.glob<string>('../../../fixtures/private/*.pgn', {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
);
describe.skipIf(privateFiles.length === 0)('private monthly file', () => {
  it('parses every game', () => {
    for (const text of privateFiles) {
      const results = parseGames(text);
      expect(results.length).toBeGreaterThanOrEqual(30);
      expect(results.filter((r) => !r.ok)).toEqual([]);
    }
  });
});

describe('reading a big file in pieces', () => {
  it('finds the same games as one piece would, and reports progress up to 100%', () => {
    const one = read('chesscom-single.pgn').trim();
    const big = Array.from({ length: 40 }, () => one).join('\n\n'); // > 16KB: several pieces
    expect(big.length).toBeGreaterThan(16 * 1024 * 2);
    const progress: number[] = [];
    const games = parseGames(big, (fraction) => progress.push(fraction));
    expect(games).toHaveLength(40);
    expect(games.every((g) => g.ok)).toBe(true);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.at(-1)).toBe(1);
    expect(games[39]).toEqual({ ...parseGames(one)[0], index: 39 });
  });
});

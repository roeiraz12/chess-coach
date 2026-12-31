import { parseGames } from '../pgn/parse';
import { mainline } from '../pgn/tree';
import { findOpening, loadBook } from './openings';

const lineOf = (pgn: string) => {
  const [g] = parseGames(pgn);
  if (!g?.ok) throw new Error('bad pgn');
  return mainline(g.tree);
};

describe('openings book', () => {
  it('marks book moves until the game leaves the book, and names the opening', async () => {
    const book = await loadBook();
    // Scholar's mate: 1. e4 e5 2. Bc4 Nc6 3. Qh5 are known; 3...Nf6?? is not.
    const info = findOpening(lineOf('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'), book);
    expect([...info.bookPlies]).toEqual([1, 2, 3, 4, 5]);
    expect(info.bookExitPly).toBe(6);
    expect(info.eco).toMatch(/^C2/);
    expect(info.openingName).toMatch(/Bishop's Opening/);
  });

  it('knows a main line deep into the Sicilian Najdorf', async () => {
    const info = findOpening(
      lineOf('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h4 *'),
      await loadBook(),
    );
    expect(info.openingName).toMatch(/Sicilian Defense: Najdorf Variation/);
    expect(info.eco).toBe('B90');
  });

  it('reaches the same name by another move order (transposition)', async () => {
    const book = await loadBook();
    const a = findOpening(lineOf('1. d4 Nf6 2. c4 e6 3. Nc3 Bb4 *'), book);
    const b = findOpening(lineOf('1. c4 e6 2. d4 Nf6 3. Nc3 Bb4 *'), book);
    expect(a.openingName).toMatch(/Nimzo-Indian/);
    expect(b.openingName).toBe(a.openingName);
  });

  it('tries again after a load that failed (offline)', async () => {
    vi.resetModules();
    vi.doMock('../../data/openings.json', () => {
      throw new Error('offline');
    });
    const fresh = await import('./openings');
    await expect(fresh.loadBook()).rejects.toThrow();
    vi.doUnmock('../../data/openings.json');
    expect((await fresh.loadBook()).positions.size).toBeGreaterThan(0);
  });

  it('has no book for a game from a set-up position', async () => {
    const pgn = '[SetUp "1"]\n[FEN "8/8/8/8/8/8/4K3/7k w - - 0 1"]\n\n1. Ke3 *';
    expect(findOpening(lineOf(pgn), await loadBook()).bookPlies.size).toBe(0);
  });
});

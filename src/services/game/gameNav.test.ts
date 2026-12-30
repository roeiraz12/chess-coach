import { parseGames } from '../pgn/parse';
import { clockText, displaySan, nagText } from '../pgn/notation';
import {
  currentNode,
  initialNav,
  navReducer,
  nextNode,
  pathToCursor,
  type NavAction,
  type NavState,
} from './gameNav';
import { destsOf, isCheck, playLine, playUserMove } from './position';

const fixtures = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});

function stateOf(name: string): NavState {
  const [g] = parseGames(fixtures[`../../../fixtures/games/${name}`]!);
  if (!g?.ok) throw new Error('fixture did not parse');
  return initialNav(g.tree, false);
}

const run = (s: NavState, ...actions: NavAction[]) => actions.reduce(navReducer, s);
const san = (s: NavState) => currentNode(s).san;

describe('game navigation', () => {
  it('walks the main line', () => {
    const s = stateOf('variations.pgn');
    expect(san(run(s, { type: 'next' }, { type: 'next' }))).toBe('e5');
    expect(san(run(s, { type: 'last' }))).toBe('a6');
    expect(run(s, { type: 'last' }, { type: 'first' }).cursor).toBe('root');
    expect(run(s, { type: 'prev' }).cursor).toBe('root'); // nothing before the start
    expect(san(run(s, { type: 'last' }, { type: 'prev' }))).toBe('Bb5');
  });

  it('follows a variation once inside it', () => {
    const s = run(stateOf('variations.pgn'), { type: 'next' });
    const c5 = Object.values(s.tree.nodes).find((n) => n.san === 'c5')!;
    const inVariation = run(s, { type: 'goto', id: c5.id }, { type: 'last' });
    expect(san(inVariation)).toBe('d6');
    expect(pathToCursor(inVariation).map((n) => n.san)).toEqual(['', 'e4', 'c5', 'Nf3', 'd6']);
  });

  it('a move that is in the game just goes there', () => {
    const s = run(stateOf('variations.pgn'), { type: 'next' });
    const after = run(s, { type: 'move', from: 'c7', to: 'c5' }); // the 1... c5 variation
    expect(san(after)).toBe('c5');
    expect(after.free).toBeNull();
  });

  it('a new move opens "your variation"; back returns to the game and drops it', () => {
    const s = run(stateOf('variations.pgn'), { type: 'next' }); // after 1. e4
    const mine = run(
      s,
      { type: 'move', from: 'd7', to: 'd5' },
      { type: 'move', from: 'e4', to: 'd5' },
    );
    expect(mine.free?.nodes.map((n) => n.san)).toEqual(['d5', 'exd5']);
    expect(nextNode(run(mine, { type: 'prev' }))?.san).toBe('exd5');
    expect(run(mine, { type: 'prev' }, { type: 'prev' }).cursor).toBe(s.cursor);

    // A different move in the middle replaces the rest of the variation.
    const changed = run(mine, { type: 'prev' }, { type: 'move', from: 'b1', to: 'c3' });
    expect(changed.free?.nodes.map((n) => n.san)).toEqual(['d5', 'Nc3']);

    const back = run(mine, { type: 'backToMain' });
    expect(back.free).toBeNull();
    expect(back.cursor).toBe(s.cursor);
  });

  it('"back" from elsewhere in the game drops the variation and stays there', () => {
    const s = run(
      stateOf('variations.pgn'),
      { type: 'move', from: 'd2', to: 'd4' },
      { type: 'first' },
      { type: 'next' },
      { type: 'next' },
    );
    expect(s.free).not.toBeNull();
    const back = run(s, { type: 'backToMain' });
    expect(back.free).toBeNull();
    expect(back.cursor).toBe(s.cursor);
  });

  it('opens at a move it is given, or at the start when the game has no such move', () => {
    const { tree } = stateOf('variations.pgn');
    const e4 = tree.nodes[tree.rootId]!.children[0]!;
    expect(san(initialNav(tree, false, e4))).toBe('e4');
    expect(initialNav(tree, false, 'gone').cursor).toBe(tree.rootId);
  });

  it('refuses illegal moves and moves of the wrong side', () => {
    const s = stateOf('variations.pgn');
    expect(run(s, { type: 'move', from: 'e7', to: 'e5' })).toBe(s); // black, but white to move
    expect(run(s, { type: 'move', from: 'e2', to: 'e5' })).toBe(s);
  });

  it('castles from king-two-squares or king-onto-rook, and promotes to a queen', () => {
    const fen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
    const root = {
      id: 'root',
      parentId: null,
      ply: 0,
      san: '',
      uci: '',
      fen,
      moveNumber: '',
      nags: [],
      children: [],
    };
    expect(playUserMove(root, 'e1', 'g1', false, 'x')).toMatchObject({ san: 'O-O', uci: 'e1g1' });
    expect(playUserMove(root, 'e1', 'a1', false, 'x')).toMatchObject({ san: 'O-O-O', uci: 'e1c1' });
    const promo = { ...root, fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1' };
    expect(playUserMove(promo, 'a7', 'a8', false, 'x')).toMatchObject({
      san: 'a8=Q',
      uci: 'a7a8q',
    });
  });

  it('plays an engine line as the free variation, from its first move', () => {
    const s = run(stateOf('variations.pgn'), { type: 'next' }); // after 1. e4
    const line = run(s, { type: 'line', ucis: ['c7c5', 'g1f3', 'b8c6'] });
    expect(san(line)).toBe('c5');
    expect(line.free?.nodes.map((n) => n.san)).toEqual(['c5', 'Nf3', 'Nc6']);
    expect(line.free?.engine).toBe(true);
    expect(run(line, { type: 'move', from: 'g1', to: 'f3' }).free?.engine).toBe(true); // its own next move
    expect(run(line, { type: 'move', from: 'b1', to: 'c3' }).free?.engine).toBe(false);
    expect(san(run(line, { type: 'last' }))).toBe('Nc6');
    expect(run(line, { type: 'backToMain' }).free).toBeNull();
    // From inside a variation: the line replaces what came after.
    const deeper = run(line, { type: 'next' }, { type: 'line', ucis: ['d7d6'] });
    expect(deeper.free?.nodes.map((n) => n.san)).toEqual(['c5', 'Nf3', 'd6']);
  });

  it('plays an engine line from an earlier move of the game ("what was better?")', () => {
    const s = run(stateOf('variations.pgn'), { type: 'next' }, { type: 'next' }); // after 1... e5
    const e4 = s.tree.nodes[s.cursor]!.parentId!;
    const better = run(s, { type: 'line', ucis: ['c7c5', 'g1f3'], fromId: e4 });
    expect(san(better)).toBe('c5');
    expect(better.free).toMatchObject({ fromId: e4, engine: true });
    expect(san(run(better, { type: 'backToMain' }))).toBe('e4'); // back to before the mistake
    expect(run(s, { type: 'line', ucis: ['c7c5'], fromId: 'nope' })).toBe(s);
  });

  it('plays an engine promotion to a knight and stops at an illegal move', () => {
    const promo = {
      ...stateOf('variations.pgn').tree.nodes.root!,
      children: [],
      fen: '8/P6k/8/8/8/8/8/K7 w - - 0 1',
    };
    const nodes = playLine(promo, ['a7a8n', 'h7g6', 'a1a1'], false, 'pv');
    expect(nodes.map((n) => n.san)).toEqual(['a8=N', 'Kg6']);
  });

  it('gives dests and check for the board', () => {
    const start = stateOf('variations.pgn').tree.nodes.root!.fen;
    expect(destsOf(start, false).get('g1')).toEqual(['f3', 'h3']);
    expect(isCheck('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toBe(true);
  });
});

describe('notation', () => {
  it('shows figurines, nags and clocks', () => {
    expect(displaySan('Nxe5+', 'figurine')).toBe('♘xe5+');
    expect(displaySan('exd8=Q#', 'figurine')).toBe('exd8=♕#');
    expect(displaySan('O-O', 'figurine')).toBe('O-O');
    expect(displaySan('Nf3', 'san')).toBe('Nf3');
    expect(nagText([1])).toBe('!');
    expect(clockText(598_100)).toBe('9:58');
    expect(clockText(3_909_000)).toBe('1:05:09');
  });
});

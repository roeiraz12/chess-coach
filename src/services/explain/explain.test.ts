import type { MoveAnalysis, PositionEval } from '../../model/types';
import { winPct } from '../engine/uci';
import { playLine } from '../game/position';
import type { TreeNode } from '../pgn/tree';
import { explain, type ExplanationField } from './explain';

const root = (fen: string): TreeNode => ({
  id: 'r',
  parentId: null,
  ply: 0,
  san: '',
  uci: '',
  fen,
  moveNumber: '',
  nags: [],
  children: [],
});

const evalAt = (
  cp: number,
  bestUci: string | null,
  lineUci: string[],
  extra: Partial<PositionEval> = {},
): PositionEval => ({
  ply: 0,
  bestUci,
  lineUci,
  eval: { kind: 'cp', value: cp },
  winPct: winPct({ kind: 'cp', value: cp }),
  depth: 10,
  ...extra,
});

const move = (extra: Partial<MoveAnalysis>) =>
  ({ tags: [], opportunities: [], openingPrincipleFlags: [], ...extra }) as unknown as MoveAnalysis;

/** A field's lines as plain text. */
const text = (fields: ExplanationField[], field: string) =>
  fields
    .find((f) => f.field === field)
    ?.lines.map((l) => l.map((p) => (typeof p === 'string' ? p : p.token)).join(''));

describe('the explanation card (templates, offline)', () => {
  it('says which piece was left undefended, the move that takes it, and the material lost', () => {
    // White's knight goes to c5, where the d6 pawn takes it.
    const before = root('4k3/8/3p4/8/4N3/8/8/4K3 w - - 0 1');
    const [played] = playLine(before, ['e4c5'], false, 't');
    const fields = explain({
      before,
      played: played!,
      evalBefore: evalAt(250, 'e4g5', ['e4g5']),
      evalAfter: evalAt(-150, 'd6c5', ['d6c5', 'e1e2']),
      move: move({ tags: ['hanging-piece'] }),
      notation: 'san',
      chess960: false,
    });
    const why = text(fields, 'why')!;
    expect(why[0]).toBe('הפרש ב-c5 בלי הגנה.');
    expect(why[1]).toMatch(/^היריב לוקח: 1\. dxc5/);
    expect(why[2]).toBe('הפסדת 3 נקודות חומר.');
    expect(text(fields, 'best')).toEqual(['Ng5 (+2.5)']);
    expect(text(fields, 'principle')).toEqual(['לפני כל מסע: האם כל הכלים שלי מוגנים?']);
  });

  it("names the opponent's threat found in code, a mate in one, and the mate that follows", () => {
    // Black to move; White threatens Ra8#. Black plays Kh8 and is mated.
    const before = root('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1');
    const [played] = playLine(before, ['g8h8'], false, 't');
    const fields = explain({
      before,
      played: played!,
      evalBefore: evalAt(0, 'h7h6', ['h7h6']),
      evalAfter: { ...evalAt(0, 'a1a8', ['a1a8']), eval: { kind: 'mate', value: 1 }, winPct: 100 },
      move: move({}),
      notation: 'san',
      chess960: false,
    });
    expect(text(fields, 'threat')).toEqual(['מט במסע אחד: Ra8#']);
    expect(text(fields, 'why')![0]).toBe('אחרי המסע שלך ליריב יש מט.');
    expect(text(fields, 'principle')).toEqual(['לפני כל מסע: מה היריב מאיים לעשות?']);
  });

  it('does not name a piece that was only traded on the way', () => {
    // Black's queen goes to b4 and is traded (Qxb4 Nxb4); then Bxc6+ wins a pawn. Net: a pawn.
    const before = root('4k3/8/n1p5/2q5/8/5B2/1P1Q4/4K3 b - - 0 1');
    const [played] = playLine(before, ['c5b4'], false, 't');
    const fields = explain({
      before,
      played: played!,
      evalBefore: evalAt(0, 'e8d8', ['e8d8']),
      evalAfter: evalAt(120, 'd2b4', ['d2b4', 'a6b4', 'f3c6', 'e8e7']),
      move: move({}),
      notation: 'san',
      chess960: false,
    });
    const why = text(fields, 'why')!.join(' ');
    expect(why).not.toMatch(/מלכה/);
    expect(why).toMatch(/הפסדת נקודת חומר אחת/);
  });

  /** The card for `uci` played from `fen`, with the engine's line after it. */
  const card = (
    fen: string,
    uci: string,
    after: PositionEval,
    before: PositionEval = evalAt(0, null, []),
  ) => {
    const node = root(fen);
    const [played] = playLine(node, [uci], false, 't');
    return explain({
      before: node,
      played: played!,
      evalBefore: before,
      evalAfter: after,
      move: move({}),
      notation: 'san',
      chess960: false,
    });
  };

  it('a covered piece is not called undefended, and what the move took is counted', () => {
    // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.d3 Bc5 5.O-O d6 6.Bg5 h6 7.Bh4 g5 8.Nxg5 hxg5 9.Bxg5
    const why = text(
      card(
        'r1bqk2r/ppp2p2/2np1n1p/2b1p1p1/2B1P2B/3P1N2/PPP2PPP/RN1Q1RK1 w kq - 0 8',
        'f3g5',
        evalAt(-80, 'h6g5', ['h6g5', 'h4g5', 'h8g8']),
      ),
      'why',
    )!;
    expect(why[0]).toBe('הרגלי ב-h6 תוקף את הפרש ב-g5, ושווה פחות.');
    expect(why[1]).toMatch(/hxg5$/);
    expect(why[2]).toBe('הפסדת נקודת חומר אחת.');
  });

  it('two attackers against one defender: not enough cover', () => {
    const why = text(
      card(
        '3r2k1/3r4/8/8/8/2N5/8/3R2K1 w - - 0 1',
        'c3d5',
        evalAt(-400, 'd7d5', ['d7d5', 'd1d5', 'd8d5']),
      ),
      'why',
    )!;
    expect(why[0]).toBe('אין מספיק הגנה על הפרש ב-d5.');
  });

  it('says nothing about a piece after an even trade', () => {
    const why = text(
      card(
        'r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4',
        'b5c6',
        evalAt(-20, 'd7c6', ['d7c6', 'e1g1']),
      ),
      'why',
    )!;
    expect(why[0]).toBe('אין הפסד חומר מיידי, אבל העמדה נחלשת.');
  });

  it('Hebrew that fits the queen, and a single move', () => {
    const queen = text(
      card('4k3/8/3p4/8/8/2Q5/8/4K3 w - - 0 1', 'c3c5', evalAt(-900, 'd6c5', ['d6c5'])),
      'why',
    )!;
    expect(queen[0]).toBe('המלכה ב-c5 בלי הגנה.');
    expect(queen[1]).toMatch(/^היריב לוקח: /);
    // The knight was hanging already; the king move leaves it there.
    const knight = text(
      card('4k3/8/3p4/2N5/8/8/8/4K3 w - - 0 1', 'e1e2', evalAt(-300, 'd6c5', ['d6c5'])),
      'why',
    )!;
    expect(knight[0]).toBe('מפסיד פרש תוך מסע אחד.');
  });

  it('says that the move is stalemate', () => {
    const fields = card('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7', evalAt(0, null, []));
    expect(text(fields, 'why')).toEqual(['פט: ליריב אין מסע חוקי, והמשחק נגמר בתיקו.']);
    expect(text(fields, 'principle')).toEqual(['כשמנצחים: להשאיר ליריב מסע חוקי.']);
  });

  it('names a capture as the idea only when it wins something', () => {
    const quiet = evalAt(0, 'e1e2', ['e1e2']);
    // Nxd6 wins the rook the c7 pawn covers; Rxd8+ only trades rooks.
    const wins = evalAt(300, 'e4d6', ['e4d6', 'c7d6']);
    expect(text(card('4k3/2p5/3r4/8/4N3/8/8/4K3 w - - 0 1', 'e1e2', quiet, wins), 'idea')).toEqual([
      'לזכות בצריח ב-d6.',
    ]);
    const trades = evalAt(0, 'd1d8', ['d1d8', 'e8d8']);
    expect(
      text(card('3rk3/8/8/8/8/8/8/3RK3 w - - 0 1', 'e1e2', quiet, trades), 'idea'),
    ).toBeUndefined();
  });

  it("leaves out an engine threat that only improves the opponent's position", () => {
    const threat = (value: number) =>
      evalAt(0, 'e1e2', ['e1e2'], { threat: { uci: 'e8e7', eval: { kind: 'cp', value } } });
    const fen = '4k3/pppp4/8/8/8/8/PPPP4/4K3 w - - 0 1';
    const after = evalAt(-200, 'e8e7', ['e8e7']);
    expect(text(card(fen, 'e1d1', after, threat(-60)), 'threat')).toBeUndefined();
    expect(text(card(fen, 'e1d1', after, threat(-400)), 'threat')).toEqual(['Ke7']);
  });
});

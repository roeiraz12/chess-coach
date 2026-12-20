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
    expect(why[0]).toBe('הפרש ב-c5 נשאר בלי הגנה.');
    expect(why[1]).toMatch(/היריב לוקח אותו: 1\.\.\. dxc5/);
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
});

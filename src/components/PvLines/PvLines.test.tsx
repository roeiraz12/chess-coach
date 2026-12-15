import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PositionEval } from '../../model/types';
import type { TreeNode } from '../../services/pgn/tree';
import { linesOf } from '../../services/analysis/lines';
import { PvLines } from './PvLines';

// After 1. e4: Black to move.
const from: TreeNode = {
  id: 'n1',
  parentId: 'root',
  ply: 1,
  san: 'e4',
  uci: 'e2e4',
  fen: 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  moveNumber: '1.',
  nags: [],
  children: [],
};

const position = (lines?: PositionEval['lines']): PositionEval => ({
  ply: 1,
  bestUci: 'c7c5',
  lineUci: ['c7c5', 'g1f3'],
  eval: { kind: 'cp', value: 30 },
  winPct: 53,
  depth: 12,
  lines,
});

describe('PvLines', () => {
  it('uses the three lines of pass 2, else the one line of pass 1', () => {
    expect(linesOf(undefined)).toEqual([]);
    expect(linesOf(position())).toEqual([
      { uciMoves: ['c7c5', 'g1f3'], eval: { kind: 'cp', value: 30 } },
    ]);
    const four = [1, 2, 3, 4].map((v) => ({
      uciMoves: ['e7e5'],
      eval: { kind: 'cp' as const, value: v },
    }));
    expect(linesOf(position(four))).toHaveLength(3);
  });

  it('writes each line with numbers and plays it when tapped', async () => {
    const onPlay = vi.fn();
    render(
      <PvLines
        lines={[
          { uciMoves: ['c7c5', 'g1f3', 'b8c6'], eval: { kind: 'cp', value: 30 } },
          { uciMoves: ['e7e5'], eval: { kind: 'mate', value: -2 } },
        ]}
        from={from}
        chess960={false}
        notation="san"
        onPlay={onPlay}
      />,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons[0]).toHaveTextContent('+0.3');
    expect(buttons[0]).toHaveTextContent('1... c5 2. Nf3 Nc6');
    expect(buttons[1]).toHaveTextContent('#−2');
    await userEvent.click(buttons[0]!);
    expect(onPlay).toHaveBeenCalledWith(['c7c5', 'g1f3', 'b8c6']);
  });

  it('says so when the position has no lines', () => {
    render(<PvLines lines={[]} from={from} chess960={false} notation="san" onPlay={() => {}} />);
    expect(screen.getByText('אין קווים לעמדה הזו')).toBeInTheDocument();
  });
});

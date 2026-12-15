import { fireEvent, render, screen } from '@testing-library/react';
import { EvalGraph } from './EvalGraph';

function setup(orientation: 'white' | 'black' = 'white') {
  const onSelect = vi.fn();
  const view = render(
    <EvalGraph
      winPcts={[50, 60, undefined, 90, 20]}
      ply={3}
      orientation={orientation}
      onSelect={onSelect}
    />,
  );
  const svg = screen.getByRole('img', { name: 'גרף הערכה' });
  svg.getBoundingClientRect = () => ({ left: 100, width: 200 }) as DOMRect;
  return { onSelect, svg, view };
}

describe('EvalGraph', () => {
  it("draws White's area from the user's side and fills gaps with the value before", () => {
    const { view } = setup('white');
    const area = view.container.querySelector('polygon')!.getAttribute('points');
    // y = 100 − win%: ply 2 (not analysed) keeps ply 1's 60 %.
    expect(area).toBe('0,100 0,50 1,40 2,40 3,10 4,80 4,100');
  });

  it('turns over when the user plays Black', () => {
    const { view } = setup('black');
    const area = view.container.querySelector('polygon')!.getAttribute('points');
    expect(area).toBe('0,0 0,50 1,60 2,60 3,90 4,20 4,0');
  });

  it('marks the current move and jumps where it is tapped or dragged', () => {
    const { onSelect, svg } = setup();
    expect(screen.getByTestId('graph-cursor')).toHaveAttribute('x1', '3');
    fireEvent.pointerDown(svg, { clientX: 150, pointerId: 1 }); // a quarter across → ply 1
    fireEvent.pointerMove(svg, { clientX: 300, pointerId: 1 }); // the end → ply 4
    fireEvent.pointerUp(svg, { pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 100, pointerId: 1 }); // not pressed: ignored
    expect(onSelect.mock.calls).toEqual([[1], [4]]);
  });
});

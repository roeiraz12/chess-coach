import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Classification, MoveAnalysis } from '../../model/types';
import { TimeChart } from './TimeChart';

const move = (ply: number, seconds: number, pressure: boolean, c: Classification = 'good') =>
  ({
    ply,
    timeSpentMs: seconds * 1000,
    underTimePressure: pressure,
    classification: c,
    isOnlyMove: false,
  }) as MoveAnalysis;

describe('time chart', () => {
  it('draws a bar per move, amber in time pressure, a badge on mistakes made in it', () => {
    const moves = [
      move(1, 10, false),
      move(3, 40, false, 'blunder'), // a blunder, but not in time pressure: no badge
      move(5, 5, true), // time pressure, no mistake: amber, no badge
      move(7, 2, true, 'mistake'), // both: amber with its badge
    ];
    const { container } = render(<TimeChart moves={moves} onSelect={() => {}} />);
    const bars = [...container.querySelectorAll('[data-pressure]')] as HTMLElement[];
    expect(bars.map((b) => b.dataset.pressure)).toEqual(['false', 'false', 'true', 'true']);
    expect(bars[1]!.style.blockSize).toBe('100%'); // the longest move fills the height
    expect(bars[0]!.style.blockSize).toBe('25%');
    expect(screen.getAllByRole('img', { name: /טעות|חמורה/ })).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'טעות' })).toBeInTheDocument();
    expect(screen.getByText(/טעות אחת בלחץ זמן/)).toBeInTheDocument();
  });

  it('jumps to the move under the finger', async () => {
    const onSelect = vi.fn();
    render(<TimeChart moves={[move(2, 10, false), move(4, 20, false)]} onSelect={onSelect} />);
    const chart = screen.getByRole('img', { name: 'זמן לכל מסע' });
    chart.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
    await userEvent.pointer({ keys: '[MouseLeft]', target: chart, coords: { clientX: 150 } });
    expect(onSelect).toHaveBeenCalledWith(4);
  });
});

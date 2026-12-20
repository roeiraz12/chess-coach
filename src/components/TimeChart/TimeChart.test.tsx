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
  it('draws a bar per move, as tall as its time, colored by its grade; no time-pressure color', () => {
    const moves = [
      move(1, 10, false),
      move(3, 40, false, 'blunder'),
      move(5, 5, true, 'inaccuracy'), // time pressure itself is not shown any more
      move(7, 2, true, 'best'),
    ];
    const { container } = render(
      <TimeChart titleId="t" moves={moves} labelOf={(p) => `move ${p}`} onJump={() => {}} />,
    );
    const bars = [...container.querySelectorAll('[data-tone]')] as HTMLElement[];
    expect(bars.map((b) => b.dataset.tone)).toEqual(['good', 'mistake', 'inaccuracy', 'good']);
    expect(bars[1]!.style.blockSize).toBe('100%'); // the longest move fills the height
    expect(bars[0]!.style.blockSize).toBe('25%');
    expect(container.querySelector('[data-pressure]')).toBeNull();
  });

  it('selects a bar first, with its move, time and grade; a second tap or "to the move" jumps', async () => {
    const onJump = vi.fn();
    render(
      <TimeChart
        titleId="t"
        moves={[move(2, 10, false), move(4, 75, false, 'blunder')]}
        labelOf={(p) => `move ${p}`}
        onJump={onJump}
      />,
    );
    const chart = screen.getByRole('img', { name: 'זמן לכל מסע' });
    chart.getBoundingClientRect = () => ({ left: 0, width: 200 }) as DOMRect;
    const tap = () =>
      userEvent.pointer({ keys: '[MouseLeft]', target: chart, coords: { clientX: 150 } });
    await tap();
    expect(onJump).not.toHaveBeenCalled(); // the first tap only selects
    expect(screen.getByRole('status')).toHaveTextContent(/move 4.*1:15.*טעות חמורה/);
    await tap();
    expect(onJump).toHaveBeenCalledWith(4);
    await userEvent.click(screen.getByRole('button', { name: /למסע/ }));
    expect(onJump).toHaveBeenCalledTimes(2);
  });

  it('marks rushed and long-think mistakes with their icon, and explains it under ⓘ', async () => {
    const moves = [
      { ...move(1, 2, false, 'blunder'), timeMark: 'rushed' as const },
      { ...move(3, 60, false, 'mistake'), timeMark: 'long' as const },
      move(5, 10, false),
    ];
    const { container } = render(
      <TimeChart titleId="t" moves={moves} labelOf={(p) => `move ${p}`} onJump={() => {}} />,
    );
    const marks = [...container.querySelectorAll('[data-mark]')].map((b) =>
      b.getAttribute('data-mark'),
    );
    expect(marks).toEqual(['rushed', 'long']);
    expect(screen.getByText(/⚡ 1 · ⏳ 1 ·/)).toBeInTheDocument();
    const info = screen.getByRole('button', { name: 'מה רואים בגרף' });
    expect(screen.queryByText(/טעות מהירה/)).toBeNull();
    await userEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/טעות מהירה מהרגיל/).closest('p')).toHaveTextContent(/^⚡/);
    expect(screen.getByText(/טעות אחרי חשיבה ארוכה/).closest('p')).toHaveTextContent(/^⏳/);
  });
});

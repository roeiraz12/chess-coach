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
    const { container } = render(
      <TimeChart titleId="t" moves={moves} labelOf={(p) => `move ${p}`} onJump={() => {}} />,
    );
    const bars = [...container.querySelectorAll('[data-pressure]')] as HTMLElement[];
    expect(bars.map((b) => b.dataset.pressure)).toEqual(['false', 'false', 'true', 'true']);
    expect(bars[1]!.style.blockSize).toBe('100%'); // the longest move fills the height
    expect(bars[0]!.style.blockSize).toBe('25%');
    expect(screen.getAllByRole('img', { name: /טעות|חמורה/ })).toHaveLength(1);
    expect(screen.getByRole('img', { name: 'טעות' })).toBeInTheDocument();
    expect(screen.getByText(/טעות אחת בלחץ זמן/)).toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('button', { name: 'למסע' }));
    expect(onJump).toHaveBeenCalledTimes(2);
  });

  it('paints rushed and long-think mistakes red with their icon, and explains it under ⓘ', async () => {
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
    expect(screen.getByText(/⚡ 1 · ⏳ 1/)).toBeInTheDocument();
    const info = screen.getByRole('button', { name: 'מה רואים בגרף' });
    expect(screen.queryByText(/מסע חפוז: טעות/)).toBeNull();
    await userEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/מסע חפוז: טעות/)).toBeInTheDocument();
    expect(screen.getByText(/חשיבה ארוכה שלא עזרה: טעות/)).toBeInTheDocument();
  });
});

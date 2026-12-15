import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LevelRow } from './LevelRow';

const noop = () => undefined;

describe('LevelRow', () => {
  it('turns off the arrow at the end of the scale and moves one level', async () => {
    const onLevel = vi.fn();
    render(
      <LevelRow
        level="fast"
        onLevel={onLevel}
        evalLabel="+0.3"
        run={{ kind: 'done' }}
        onStop={noop}
        onResume={noop}
      />,
    );
    expect(screen.getByRole('button', { name: /פשוט יותר/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /עמוק יותר/ }));
    expect(onLevel).toHaveBeenCalledWith('balanced');
    expect(screen.getByText('מהיר')).toBeInTheDocument();
  });

  it('shows progress and stops when the middle is pressed', async () => {
    const onStop = vi.fn();
    render(
      <LevelRow
        level="balanced"
        onLevel={noop}
        evalLabel={undefined}
        run={{ kind: 'running', progress: { done: 23, total: 80, pass: 1 } }}
        onStop={onStop}
        onResume={noop}
      />,
    );
    await userEvent.click(screen.getByText('מנתח 23/80 · עצור'));
    expect(onStop).toHaveBeenCalled();
  });

  it('opens and closes the engine lines once the game is analysed', async () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <LevelRow
        level="balanced"
        onLevel={noop}
        evalLabel="+0.3"
        run={{ kind: 'done' }}
        onStop={noop}
        onResume={noop}
        lines={{ open: false, onToggle }}
      />,
    );
    const middle = screen.getByRole('button', { name: /קווים/ });
    expect(middle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(middle);
    expect(onToggle).toHaveBeenCalled();
    rerender(
      <LevelRow
        level="balanced"
        onLevel={noop}
        evalLabel="+0.3"
        run={{ kind: 'done' }}
        onStop={noop}
        onResume={noop}
        lines={{ open: true, onToggle }}
      />,
    );
    expect(screen.getByRole('button', { name: /מסעים/ })).toHaveAttribute('aria-expanded', 'true');
  });
});

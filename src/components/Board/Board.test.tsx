import { StrictMode, type ComponentProps } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Config } from '@lichess-org/chessground/config';
import { destsOf, turnOf } from '../../services/game/position';
import { Board } from './Board';

// chessground needs a real layout, so a stand-in keeps what it was given and plays the moves.
const ground = vi.hoisted(() => ({
  after: undefined as ((from: string, to: string) => void) | undefined,
  pieces: new Map<string, { role: string; color: string }>(),
  set: vi.fn(),
  clearBounds: vi.fn(),
}));
vi.mock('@lichess-org/chessground', () => ({
  Chessground: (_el: HTMLElement, config: Config) => {
    ground.after = config.movable?.events?.after as typeof ground.after;
    return {
      state: { pieces: ground.pieces, dom: { bounds: { clear: ground.clearBounds } } },
      set: ground.set,
      destroy: vi.fn(),
    };
  },
}));

const PROMOTING = '8/P6k/8/8/8/8/8/K7 w - - 0 1';

const board = (props: Partial<ComponentProps<typeof Board>> = {}) => {
  const fen = props.fen ?? PROMOTING;
  return (
    <Board
      fen={fen}
      orientation="white"
      turnColor={turnOf(fen)}
      check={false}
      dests={destsOf(fen, false)}
      onMove={vi.fn()}
      {...props}
    />
  );
};

function pushPawn() {
  ground.pieces.set('a8', { role: 'pawn', color: 'white' });
  act(() => ground.after!('a7', 'a8'));
}

beforeEach(() => {
  ground.set.mockClear();
  ground.pieces.clear();
  window.history.replaceState(null, '');
});

describe('the promotion picker', () => {
  it('asks which piece, and the move waits for the choice', async () => {
    const onMove = vi.fn();
    render(board({ onMove }));
    pushPawn();
    expect(onMove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'פרש' }));
    expect(onMove).toHaveBeenCalledExactlyOnceWith('a7', 'a8n');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('a tap outside takes the pawn back', async () => {
    const onMove = vi.fn();
    render(board({ onMove }));
    pushPawn();
    ground.set.mockClear();
    await userEvent.click(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onMove).not.toHaveBeenCalled();
    // chessground moved the pawn itself, so it gets the position again.
    expect(ground.set).toHaveBeenCalledWith(expect.objectContaining({ fen: PROMOTING }));
  });

  it("the phone's Back button closes it and stays on the page", async () => {
    const onMove = vi.fn();
    render(<StrictMode>{board({ onMove })}</StrictMode>);
    pushPawn();
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(onMove).not.toHaveBeenCalled();
  });

  it('closes when the page moves on under it', () => {
    const { rerender } = render(board());
    pushPawn();
    rerender(board({ dests: new Map() })); // the time ran out: no more moves
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('the board', () => {
  it('is set again only when something changed', () => {
    const { rerender } = render(board());
    ground.set.mockClear();
    rerender(board()); // a new map of the same legal moves
    expect(ground.set).not.toHaveBeenCalled();
    rerender(board({ dests: new Map() }));
    expect(ground.set).toHaveBeenCalledTimes(1);
  });

  it('measures its place on the page again at every touch', () => {
    const { container } = render(board());
    fireEvent.pointerDown(container.querySelector('[class*="board"]')!);
    expect(ground.clearBounds).toHaveBeenCalled();
  });
});

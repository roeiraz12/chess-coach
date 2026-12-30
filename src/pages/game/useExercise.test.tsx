import { act, renderHook, waitFor } from '@testing-library/react';
import { useReducer } from 'react';
import type { PositionEval } from '../../model/types';
import { initialNav, navReducer } from '../../services/game/gameNav';
import { winPct } from '../../services/engine/uci';
import { parseGames } from '../../services/pgn/parse';
import { mainline } from '../../services/pgn/tree';
import type { AnalyseOptions } from '../../services/engine/engineService';
import { useExercise } from './useExercise';

// 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? (the user is Black).
const [game] = parseGames('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0');
if (!game?.ok) throw new Error('parse');
const line = mainline(game.tree);
const from = line[5]!; // after 3. Qh5
const mistake = line[6]!; // 3... Nf6
const cp = (value: number) => ({ kind: 'cp' as const, value });
const before: PositionEval = {
  ply: 5,
  bestUci: 'g7g6',
  lineUci: ['g7g6', 'h5f3'],
  eval: cp(0),
  winPct: winPct(cp(0)),
  depth: 12,
  lines: [
    { uciMoves: ['g7g6', 'h5f3'], eval: cp(0) },
    { uciMoves: ['d8e7', 'f1e2'], eval: cp(30) }, // close enough for Black
    { uciMoves: ['g8f6', 'h5f7'], eval: { kind: 'mate', value: 1 } },
  ],
};

/** The engine's answer after a bad try: White mates. */
const MATED = {
  bestmove: 'h5f7',
  lines: [{ uciMoves: ['h5f7'], eval: { kind: 'mate' as const, value: 1 } }],
  depth: 10,
};
const EQUAL = { bestmove: 'a2a3', lines: [{ uciMoves: ['a2a3'], eval: cp(0) }], depth: 10 };

/** An exercise with a try on the board that the engine has not answered yet. */
function setupChecking() {
  let answer: (v: unknown) => void = () => {};
  let signal: AbortSignal | undefined;
  const analyse = vi.fn((_: string, o: AnalyseOptions) => {
    signal = o.signal;
    return new Promise((resolve) => (answer = resolve));
  });
  const hook = setup({ analyse } as never);
  let pending: Promise<void> | undefined;
  act(() => {
    pending = hook.result.current.ex.tryMove(from, 'h7', 'h6', false);
  });
  expect(hook.result.current.ex.checking).toBe(true);
  return {
    ...hook,
    aborted: () => signal?.aborted,
    /** The engine answers now, too late. */
    late: (v: unknown) =>
      act(async () => {
        answer(v);
        await pending;
      }),
  };
}

function setup(engine?: { analyse: (fen: string, o: AnalyseOptions) => Promise<never> }) {
  const onResult = vi.fn();
  const hook = renderHook(() => {
    const [nav, dispatch] = useReducer(navReducer, null, () =>
      initialNav(game!.ok ? game!.tree : (null as never), false),
    );
    const ex = useExercise({
      nav,
      dispatch,
      before: () => before,
      playedUci: () => mistake.uci,
      onResult,
      engine: engine as never,
    });
    return { nav, ex };
  });
  act(() => hook.result.current.ex.start(mistake.id, from.id));
  return { ...hook, onResult };
}

describe('the "find a better move" exercise', () => {
  it('answers the played move with its own word, without playing it', async () => {
    const { result } = setup();
    await act(() => result.current.ex.tryMove(from, 'g8', 'f6', false));
    expect(result.current.ex.state?.message).toBe('played');
    expect(result.current.nav.cursor).toBe(from.id);
  });

  it('plays a wrong move for a moment, then takes it back', async () => {
    const { result } = setup({ analyse: () => Promise.resolve(MATED) } as never);
    await act(() => result.current.ex.tryMove(from, 'a7', 'a6', false));
    expect(result.current.ex.state?.message).toBe('wrong');
    expect(result.current.nav.free?.nodes[0]?.uci).toBe('a7a6');
    await waitFor(() => expect(result.current.nav.free).toBeNull(), { timeout: 2000 });
    expect(result.current.nav.cursor).toBe(from.id);
  });

  it('accepts a move close to the best one from the saved lines, and reports the result', async () => {
    const { result, onResult } = setup();
    await act(() => result.current.ex.tryMove(from, 'd8', 'e7', false));
    expect(result.current.ex.state).toMatchObject({
      phase: 'done',
      result: 'solved',
      continuation: ['f1e2'],
    });
    expect(onResult).toHaveBeenCalledWith(mistake.id, 'solved', 0, 1);
  });

  it('asks the engine about any other move', async () => {
    const analyse = vi.fn(() =>
      Promise.resolve({
        bestmove: 'f1e2',
        lines: [{ uciMoves: ['f1e2'], eval: cp(10) }],
        depth: 10,
      }),
    );
    const { result, onResult } = setup({ analyse } as never);
    act(() => result.current.ex.hint());
    await act(() => result.current.ex.tryMove(from, 'd8', 'f6', false));
    expect(analyse).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ priority: 'foreground' }),
    );
    expect(result.current.ex.state?.result).toBe('hinted');
    expect(onResult).toHaveBeenCalledWith(mistake.id, 'hinted', 1, 1);
  });

  it('shows the try on the board while the engine judges it, then takes it back', async () => {
    let answer: (v: unknown) => void = () => {};
    const analyse = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { result } = setup({ analyse } as never);
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.ex.tryMove(from, 'h7', 'h6', false);
    });
    // On the board at once, with "checking" and no other move allowed.
    expect(result.current.nav.free?.nodes[0]?.uci).toBe('h7h6');
    expect(result.current.ex.checking).toBe(true);
    expect(result.current.ex.trying).toBe(false);
    await act(async () => {
      answer({
        bestmove: 'h5f7',
        lines: [{ uciMoves: ['h5f7'], eval: { kind: 'mate', value: 1 } }],
        depth: 10,
      });
      await pending;
    });
    expect(result.current.ex.state?.message).toBe('wrong');
    await waitFor(() => expect(result.current.nav.free).toBeNull(), { timeout: 2000 });
  });

  it('a hint while a try is checked takes the try back, and the late verdict is ignored', async () => {
    const { result, onResult, aborted, late } = setupChecking();
    act(() => result.current.ex.hint());
    expect(aborted()).toBe(true); // the engine is free for the next try
    await late(EQUAL);
    expect(result.current.ex.state).toMatchObject({ phase: 'trying', hints: 1, flash: false });
    expect(result.current.nav.free).toBeNull();
    expect(result.current.ex.trying).toBe(true);
    expect(onResult).not.toHaveBeenCalled();
    // The hint counts for the next try.
    await act(() => result.current.ex.tryMove(from, 'd8', 'e7', false));
    expect(onResult).toHaveBeenCalledExactlyOnceWith(mistake.id, 'hinted', 1, 2);
  });

  it('the solution while a try is checked is the only result', async () => {
    const { result, onResult, late } = setupChecking();
    act(() => result.current.ex.reveal());
    await late(EQUAL);
    expect(onResult).toHaveBeenCalledExactlyOnceWith(mistake.id, 'revealed', 0, 1);
    expect(result.current.ex.state).toMatchObject({ phase: 'done', result: 'revealed' });
    expect(result.current.nav.free?.nodes[0]?.uci).toBe('g7g6');
  });

  it('the solution during the red flash stays on the board', async () => {
    const { result, late } = setupChecking();
    await late(MATED);
    expect(result.current.ex.state?.flash).toBe(true);
    act(() => result.current.ex.reveal());
    await act(() => new Promise((r) => setTimeout(r, 700)));
    expect(result.current.nav.free?.nodes[0]?.uci).toBe('g7g6');
    expect(result.current.ex.state).toMatchObject({ phase: 'done', flash: false });
  });

  it('leaving the exercise (skip) ends the check without a result', async () => {
    const { unmount, onResult, aborted, late } = setupChecking();
    unmount();
    expect(aborted()).toBe(true);
    await late(EQUAL);
    expect(onResult).not.toHaveBeenCalled();
  });

  it('an engine failure is not a wrong try: it is taken back and does not count', async () => {
    const analyse = vi.fn().mockRejectedValueOnce(new Error('crashed')).mockResolvedValue(EQUAL);
    const { result, onResult } = setup({ analyse } as never);
    await act(() => result.current.ex.tryMove(from, 'h7', 'h6', false));
    expect(result.current.ex.state).toMatchObject({ message: 'failed', flash: false, tries: 0 });
    expect(result.current.nav.free).toBeNull();
    expect(onResult).not.toHaveBeenCalled();
    await act(() => result.current.ex.tryMove(from, 'h7', 'h6', false));
    expect(onResult).toHaveBeenCalledExactlyOnceWith(mistake.id, 'solved', 0, 1);
  });

  it('drops a verdict that comes after the user left', async () => {
    let answer: (v: unknown) => void = () => {};
    const analyse = vi.fn(() => new Promise((resolve) => (answer = resolve)));
    const { result, onResult } = setup({ analyse } as never);
    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.ex.tryMove(from, 'h7', 'h6', false);
    });
    act(() => result.current.ex.back());
    await act(async () => {
      answer({ bestmove: 'a2a3', lines: [{ uciMoves: ['a2a3'], eval: cp(0) }], depth: 10 });
      await pending;
    });
    expect(result.current.ex.state).toBeNull();
    expect(onResult).not.toHaveBeenCalled();
    expect(result.current.nav.cursor).toBe(from.id);
  });
});

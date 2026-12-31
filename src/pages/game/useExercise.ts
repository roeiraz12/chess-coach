import { useEffect, useRef, useState } from 'react';
import type { Dispatch } from 'react';
import type { PositionEval } from '../../model/types';
import type { NavAction, NavState } from '../../services/game/gameNav';
import { playUserMove } from '../../services/game/position';
import { engineService, type EngineService } from '../../services/engine/engineService';
import { TRAINING } from '../../services/engine/config';
import { judgeByEval, judgeEnd, judgeKnown, type Verdict } from '../../services/training/judge';
import type { TreeNode } from '../../services/pgn/tree';

import type { ExerciseResult } from '../../services/training/store';

export type { ExerciseResult };

/** The word on the last try. 'failed': the engine did not answer, so the try does not count. */
export type TryMessage = 'played' | 'wrong' | 'checking' | 'failed';

export interface ExerciseState {
  /** The user's mistake (a main-line node) and the position before it. */
  mistakeId: string;
  fromId: string;
  phase: 'trying' | 'done';
  result?: ExerciseResult;
  hints: number;
  message?: TryMessage;
  /** A wrong try: the board's frame flashes red. */
  flash: boolean;
  /** The move that solved it, then the engine's line after it. */
  solvedUci?: string;
  continuation: string[];
  shown: number;
  tries: number;
}

interface Options {
  nav: NavState;
  dispatch: Dispatch<NavAction>;
  /** The engine's result in the position before the mistake. */
  before: (fromId: string) => PositionEval | undefined;
  /** The move played in the game there (the mistake). */
  playedUci: (mistakeId: string) => string;
  onResult?: (mistakeId: string, result: ExerciseResult, hints: number, tries: number) => void;
  engine?: Pick<EngineService, 'analyse'>;
}

const FLASH_MS = 600;
const MAX_LINE = 5;

/**
 * "Find a better move" (spec 4.3, A4.2) on the board: start, a try judged by the saved lines or
 * the engine (A4.2 task 1), graded hints, the solution, then the engine's line one move a tap.
 * A wrong try is played for a moment and taken back (lesson 13); the frame says how it went
 * (lesson 16). The result goes to `onResult` once per solve.
 *
 * What the user does always wins over a try still on its way: a hint, the solution, starting
 * over or leaving cancels the engine's check and the red flash, and their late end is ignored.
 */
export function useExercise({ nav, dispatch, before, playedUci, onResult, engine }: Options) {
  const [state, setState] = useState<ExerciseState | null>(null);
  // The try on its way: the engine's check and the flash's timer both end with its signal.
  const pending = useRef<AbortController | null>(null);
  const inFree = nav.free?.nodes.some((n) => n.id === nav.cursor) ?? false;
  const active =
    state !== null &&
    ((nav.cursor === state.fromId && !nav.free) || (nav.free?.fromId === state.fromId && inFree));
  const trying = active && state.phase === 'trying' && nav.cursor === state.fromId;

  function cancelTry() {
    pending.current?.abort();
    pending.current = null;
  }
  // Leaving the exercise (skip, next, another page).
  useEffect(() => () => pending.current?.abort(), []);

  function start(mistakeId: string, fromId: string) {
    cancelTry();
    setState({
      mistakeId,
      fromId,
      phase: 'trying',
      hints: 0,
      flash: false,
      continuation: [],
      shown: 0,
      tries: 0,
    });
    dispatch({ type: 'backToMain' });
    dispatch({ type: 'goto', id: fromId });
  }

  function finish(s: ExerciseState, result: ExerciseResult, uci: string, continuation: string[]) {
    setState({
      ...s,
      phase: 'done',
      result,
      message: undefined,
      flash: false,
      solvedUci: uci,
      continuation: continuation.slice(0, MAX_LINE),
      shown: 0,
    });
    onResult?.(s.mistakeId, result, s.hints, s.tries);
  }

  async function tryMove(fromNode: TreeNode, from: string, to: string, chess960: boolean) {
    if (!state || !trying) return;
    const node = playUserMove(fromNode, from, to, chess960, 'try');
    const position = before(state.fromId);
    if (!node || !position) return;
    cancelTry();
    const attempt = new AbortController();
    pending.current = attempt;
    const { signal } = attempt;
    const afterFlash = (then: () => void) => {
      const timer = setTimeout(then, FLASH_MS);
      signal.addEventListener('abort', () => clearTimeout(timer));
    };

    const s = { ...state, tries: state.tries + 1 };
    const mover = fromNode.fen.split(' ')[1] === 'b' ? 'black' : 'white';
    let verdict: Verdict | undefined =
      judgeKnown(position, node.uci, playedUci(s.mistakeId), mover) ??
      judgeEnd(position, node.fen, mover);
    let continuation =
      position.lines?.find((l) => l.uciMoves[0] === node.uci)?.uciMoves.slice(1) ?? [];
    if (node.uci === position.bestUci) continuation = position.lineUci.slice(1);
    if (verdict === 'played') {
      setState({ ...s, message: 'played', flash: true });
      afterFlash(() => setState((c) => (c ? { ...c, flash: false } : c)));
      return;
    }
    // On the board at once, before any engine check: the answer must not lag behind the hand
    // (owner's feedback: the red came late and the board felt stuck).
    dispatch({ type: 'move', from, to });
    if (!verdict) {
      setState({ ...s, message: 'checking' });
      try {
        const service = engine ?? (typeof Worker === 'undefined' ? undefined : engineService());
        const r = await service?.analyse(node.fen, {
          nodes: TRAINING.tryNodes,
          priority: 'foreground',
          signal,
        });
        const top = r?.lines[0];
        if (!top) throw new Error('no answer from the engine');
        verdict = judgeByEval(position, top.eval, mover);
        continuation = top.uciMoves;
      } catch {
        // No answer is not a wrong move: the try is taken back and does not count.
        if (signal.aborted) return;
        dispatch({ type: 'backToMain' });
        setState({ ...state, message: 'failed', flash: false });
        return;
      }
      // The user did something else while the engine thought.
      if (signal.aborted) return;
    }

    if (verdict === 'correct') {
      finish(s, s.hints > 0 ? 'hinted' : 'solved', node.uci, continuation);
      return;
    }
    // Wrong: shown for a moment, then taken back (lesson 13).
    setState({ ...s, message: 'wrong', flash: true });
    afterFlash(() => {
      dispatch({ type: 'backToMain' });
      setState((c) => (c ? { ...c, flash: false } : c));
    });
  }

  function hint() {
    if (state?.phase !== 'trying' || state.hints >= 3) return;
    cancelTry();
    dispatch({ type: 'backToMain' }); // a try still on the board is taken back
    setState({ ...state, hints: state.hints + 1, message: undefined, flash: false });
  }

  function reveal() {
    if (state?.phase !== 'trying') return;
    const position = before(state.fromId);
    if (!position?.bestUci) return;
    cancelTry();
    dispatch({ type: 'line', ucis: [position.bestUci], fromId: state.fromId });
    finish(state, 'revealed', position.bestUci, position.lineUci.slice(1));
  }

  function next() {
    if (!state?.solvedUci || state.shown >= state.continuation.length) return;
    const shown = state.shown + 1;
    setState({ ...state, shown });
    dispatch({
      type: 'line',
      ucis: [state.solvedUci, ...state.continuation.slice(0, shown)],
      fromId: state.fromId,
    });
    dispatch({ type: 'last' });
  }

  function retry() {
    if (state) start(state.mistakeId, state.fromId);
  }

  /** Out of the training: back to where the user was, the position before the mistake. */
  function back() {
    if (!state) return;
    const { fromId } = state;
    cancelTry();
    setState(null);
    dispatch({ type: 'backToMain' });
    dispatch({ type: 'goto', id: fromId });
  }

  return {
    state: active ? state : null,
    trying,
    /** A try is on the board and the engine is judging it. */
    checking: active && state.message === 'checking',
    start,
    tryMove,
    hint,
    reveal,
    next,
    retry,
    back,
  };
}

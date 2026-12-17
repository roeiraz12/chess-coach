import { useEffect, useRef } from 'react';
import { isOneStepForward, soundKindOf } from '../services/sound/soundKind';
import { playSound, unlockSound } from '../services/sound/play';
import type { TreeNode } from '../services/pgn/tree';

/**
 * Plays the move's sound when the board steps exactly one move forward (ADR-0012):
 * "next", a move on the board, the next move of an engine line. Jumps and going back are silent.
 */
export function useMoveSound(node: TreeNode, enabled: boolean) {
  const before = useRef<string | null>(null);

  // Browsers allow audio only after a gesture: wake the AudioContext on the first one.
  useEffect(() => {
    if (!enabled) return;
    const opts = { capture: true, once: true } as const;
    window.addEventListener('pointerdown', unlockSound, opts);
    window.addEventListener('keydown', unlockSound, opts);
    return () => {
      window.removeEventListener('pointerdown', unlockSound, opts);
      window.removeEventListener('keydown', unlockSound, opts);
    };
  }, [enabled]);

  useEffect(() => {
    if (enabled && isOneStepForward(before.current, node)) playSound(soundKindOf(node.san));
    before.current = node.id;
  }, [node, enabled]);
}

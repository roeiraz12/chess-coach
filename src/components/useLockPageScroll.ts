import { useEffect } from 'react';

/**
 * While a window is open over the page, the page under it does not scroll (owner's feedback:
 * a swipe inside the summary moved the board behind it). Restores the old value on close.
 */
export function useLockPageScroll() {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = before;
    };
  }, []);
}

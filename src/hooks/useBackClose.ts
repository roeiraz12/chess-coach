import { useEffect, useRef } from 'react';

const MARK = 'overlay';

/**
 * The phone's Back button closes what is open on top of the page (the summary, the promotion
 * picker) instead of leaving the page. While `open`, one extra history entry waits: Back
 * removes it and calls `onClose`. Closed from the screen, the entry is removed here.
 */
export function useBackClose(open: boolean, onClose: () => void): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  const undo = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    // React's StrictMode runs the effect twice: the entry of the first run is still there.
    if (undo.current !== undefined) clearTimeout(undo.current);
    else window.history.pushState({ ...window.history.state, [MARK]: true }, '');
    undo.current = undefined;

    let popped = false;
    const onPop = () => {
      popped = true;
      close.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (popped) return;
      undo.current = setTimeout(() => {
        undo.current = undefined;
        // Not after a link was followed: then the top entry is the new page.
        if ((window.history.state as Record<string, unknown> | null)?.[MARK]) window.history.back();
      }, 0);
    };
  }, [open]);
}

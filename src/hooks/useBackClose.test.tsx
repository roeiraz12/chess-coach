import { StrictMode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useBackClose } from './useBackClose';

const marked = () => Boolean((window.history.state as { overlay?: boolean } | null)?.overlay);

describe('useBackClose', () => {
  afterEach(() => window.history.replaceState(null, ''));

  it('Back closes the overlay once', async () => {
    const onClose = vi.fn();
    renderHook(() => useBackClose(true, onClose), { wrapper: StrictMode });
    expect(marked()).toBe(true);
    window.history.back();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(marked()).toBe(false);
  });

  it('closing from the screen removes the extra entry without calling onClose', async () => {
    const onClose = vi.fn();
    const { rerender } = renderHook(({ open }) => useBackClose(open, onClose), {
      initialProps: { open: true },
    });
    rerender({ open: false });
    await waitFor(() => expect(marked()).toBe(false));
    expect(onClose).not.toHaveBeenCalled();
  });
});

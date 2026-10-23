import { useCallback } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/** Where each box was left, by history entry. The browser restores the window, never a box. */
const left = new Map<string, number>();

/**
 * Props for a box that scrolls on its own, so Back lands where the reader left it. A fresh
 * visit to the same address starts at the top, as the window does.
 */
export function useRestoredScroll() {
  const { key } = useLocation();
  const back = useNavigationType() === 'POP';
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (el && back) el.scrollTop = left.get(key) ?? 0;
    },
    [key, back],
  );
  const onScroll = (e: { currentTarget: HTMLElement }) => left.set(key, e.currentTarget.scrollTop);
  return { ref, onScroll };
}

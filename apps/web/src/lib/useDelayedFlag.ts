import { useEffect, useState } from 'react';

/**
 * How long a wait has to last before it is worth drawing: guidance says 200 to 500 ms;
 * 600 is above an ordinary answer, so a working network shows the page, not a placeholder.
 */
const PENDING_DELAY_MS = 600;

/**
 * `active`, but only once it has held for `delayMs` without interruption, so a fast answer
 * never flashes a placeholder.
 */
export function useDelayedFlag(active: boolean, delayMs: number = PENDING_DELAY_MS): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return;
    }
    const id = setTimeout(() => setElapsed(true), delayMs);
    return () => clearTimeout(id);
  }, [active, delayMs]);
  return active && elapsed;
}

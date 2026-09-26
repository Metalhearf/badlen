import { useEffect, useState } from 'react';

/**
 * How long a wait has to last before it is worth drawing.
 *
 * An indicator that appears and goes in a fifth of a second does not make anyone patient,
 * so the guidance converges on holding it back for 200 to 500 ms first. 600 ms is above
 * the range an ordinary answer takes, so a reader on a working network meets the page
 * rather than a placeholder, and on a genuinely slow one it stays long enough to be read
 * as a wait rather than as a glitch.
 */
const PENDING_DELAY_MS = 600;

/**
 * `active`, but only once it has held for `delayMs` without interruption: a screen that
 * says nothing and then shows a placeholder is calmer than one that flashes a placeholder
 * on every fast answer. The timer is dropped when `active` goes false, so a wait that ends
 * before the delay never draws anything.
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

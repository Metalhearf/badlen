import { useEffect, useState } from 'react';

/**
 * How long a wait has to last before it is worth drawing.
 *
 * Measured rather than picked, on the built app served beside its API and driven by a real
 * browser. From the moment the operations screen mounts to the moment the demonstration
 * account's first two hundred rows are on it:
 *
 *     local network       320 ms
 *     Chrome Slow 3G      468 ms, then 576 ms on a second run
 *
 * Every one of those is a wait a placeholder would have flashed through. That is the
 * defect, not the cure: an indicator that appears and goes in a fifth of a second does not
 * make anyone patient, it makes them blink, and the practice all the guides converge on is
 * to hold it back for 200 to 500 ms first (MDN, "How long is too long"; Nielsen's 0,1 s
 * and 1 s limits).
 *
 * 600 ms is set above the whole measured range on purpose, so on this machine the reader
 * never meets a placeholder at all: they meet the page. It is there for the network that
 * is genuinely slower than anything measured here, and on that one it stays long enough to
 * be read as a wait rather than as a glitch.
 */
const PENDING_DELAY_MS = 600;

/**
 * `active`, but only once it has held for `delayMs` without interruption.
 *
 * What it is for: a wait that is real but too short to draw. A screen that says nothing
 * and then shows a placeholder is calmer than one that flashes a placeholder on every fast
 * answer, and neither of them ever claims the data is missing, which is the failure this
 * exists to keep off the screen.
 *
 * The timer is dropped when `active` goes false, so a wait that ends before the delay
 * never draws anything at all.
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

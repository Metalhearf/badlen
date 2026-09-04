/**
 * What a keyboard can still reach inside a rendered region.
 *
 * `DemoLock` puts `inert` on the veiled subtree, and `inert` is the whole of the lock:
 * a blur is a picture, and a field under a picture still takes Tab, still takes typing,
 * and still throws it away. So the assertion worth writing is not "the veil is drawn"
 * but "nothing focusable is left outside it".
 *
 * jsdom does not implement `inert` — measured on jsdom 30, 2026-09-04: `focus()` on a
 * button inside an `inert` div still moves `document.activeElement`, and the button
 * still answers `getByRole`. So this reads the attribute rather than trusting the
 * environment to honour it, and the browser half of the proof is a real Chromium
 * pressing Tab.
 */
const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]';

/** The focusable elements of `root` that `inert` has not taken out of the tab order. */
export function reachable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.closest('[inert]') && el.getAttribute('tabindex') !== '-1',
  );
}

/** The focusable elements of `root`, whether or not they are reachable. */
export function focusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

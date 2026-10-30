/**
 * What a keyboard can still reach inside a rendered region. `inert` is the whole of
 * `DemoLock` (a blur is only a picture), and jsdom does not implement it, so this reads
 * the attribute; a real Chromium pressing Tab is the browser half of the proof.
 */
const FOCUSABLE =
  'a[href], button, input, select, textarea, summary, [contenteditable], [tabindex]';

/**
 * The focusable elements of `root` that `inert` has not taken out of the tab order, less
 * `DemoLock`'s own Show anyway, which unlocks nothing.
 */
export function reachable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) =>
      !el.closest('[inert]') &&
      el.getAttribute('tabindex') !== '-1' &&
      !el.hasAttribute('data-demo-lock-show'),
  );
}

/** The focusable elements of `root`, whether or not they are reachable. */
export function focusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

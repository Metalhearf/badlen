import { afterEach, beforeEach } from 'vitest';

/**
 * The box every element reports, for the length of one file.
 *
 * jsdom lays nothing out and recharts draws nothing into a box of zero, so a suite that
 * reads a chart has to state a size. Twelve of them used to assign
 * `Element.prototype.getBoundingClientRect` at module scope and never put it back,
 * which under a shared environment left whichever ran last measuring the files after
 * it -- including the ones that deliberately ask for jsdom's own zero.
 */
export function stubElementRect(width: number, height: number): void {
  const original = Element.prototype.getBoundingClientRect;
  const rect = () =>
    ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;

  // At once as well as before each test: a suite may render at module scope, and no
  // hook has run yet when it does.
  Element.prototype.getBoundingClientRect = rect;
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = rect;
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = original;
  });
}

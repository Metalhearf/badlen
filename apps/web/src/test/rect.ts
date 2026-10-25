import { afterEach, beforeEach } from 'vitest';

/**
 * The box every element reports, for the length of one file: recharts draws nothing into
 * jsdom's zero box. Put back after, so a file asking for zero gets it.
 */
export function stubElementRect(width: number, height: number): void {
  const original = Element.prototype.getBoundingClientRect;
  const rect = () =>
    ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;

  // At once as well: a suite may render at module scope, before any hook.
  Element.prototype.getBoundingClientRect = rect;
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = rect;
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = original;
  });
}

import { afterEach, beforeEach } from 'vitest';

/**
 * The box every element reports, for the length of one file. recharts 3.11 measures a
 * container with `clientWidth` and `clientHeight` on mount, not `getBoundingClientRect`,
 * so both are answered here, or the chart draws nothing into jsdom's zero box. Put back
 * after, so a file asking for zero gets it.
 */
export function stubElementRect(width: number, height: number): void {
  const original = {
    rect: Element.prototype.getBoundingClientRect,
    clientWidth: Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth'),
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
  };
  const rect = () =>
    ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0 }) as DOMRect;
  const apply = () => {
    Element.prototype.getBoundingClientRect = rect;
    Object.defineProperty(Element.prototype, 'clientWidth', {
      configurable: true,
      get: () => width,
    });
    Object.defineProperty(Element.prototype, 'clientHeight', {
      configurable: true,
      get: () => height,
    });
  };

  // At once as well: a suite may render at module scope, before any hook.
  apply();
  beforeEach(apply);
  afterEach(() => {
    Element.prototype.getBoundingClientRect = original.rect;
    for (const [name, descriptor] of [
      ['clientWidth', original.clientWidth],
      ['clientHeight', original.clientHeight],
    ] as const) {
      if (descriptor) Object.defineProperty(Element.prototype, name, descriptor);
      else delete (Element.prototype as unknown as Record<string, unknown>)[name];
    }
  });
}

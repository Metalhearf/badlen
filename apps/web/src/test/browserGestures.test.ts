// @vitest-environment node
// Nothing here renders; this reads the sources off disk.
import { describe, expect, it } from 'vitest';
import { readSource, sources as appSources } from './sources';

/**
 * The two gestures the browser answers before this app does, and what it is told.
 *
 * Both are defaults rather than code: a touch browser waits on every tap to see whether
 * a second one follows, and a scroll that reaches the end of a panel carries on into
 * whatever is behind it. Neither shows up in a review of the markup, because the markup
 * says nothing about them -- which is why they are held here.
 */
describe('a tap under a coarse pointer', () => {
  const css = readSource('index.css');

  it('is not held for a double-tap, on anything a finger presses', () => {
    const at = css.indexOf('touch-action: manipulation');
    expect(at, 'no touch-action rule left in index.css').toBeGreaterThan(-1);
    const head = css.slice(0, at);
    // Its selector list: what stands between the comment above the rule and its brace.
    const selectors = head
      .slice(head.lastIndexOf('*/') + 2, head.lastIndexOf('{'))
      .split(',')
      .map((s) => s.trim());
    for (const control of ['a', 'button', 'label', 'input', 'select', "[role='button']"])
      expect(selectors).toContain(control);
  });
});

/**
 * A panel the reader scrolled to the end of, and the page under it.
 *
 * Only what floats over the page: a dialog, the backdrop it scrolls in, a dropdown list.
 * A table scrolling sideways inside a card is part of the page and chains to it on
 * purpose, so it is left out rather than exempted.
 */
describe('a scroll that reaches the end of an overlay', () => {
  const OVERLAY = /\b(?:fixed|absolute)\b/;
  const PANEL = /max-h-\[90vh\]/;
  const SCROLLS = /\boverflow-(?:[xy]-)?auto\b/;

  it('stops there instead of moving the page behind it', () => {
    const chaining: string[] = [];
    let seen = 0;
    for (const { file, text } of appSources(['.tsx'])) {
      for (const [i, line] of text.split('\n').entries()) {
        if (!SCROLLS.test(line) || !(OVERLAY.test(line) || PANEL.test(line))) continue;
        seen += 1;
        if (!line.includes('overscroll-contain')) chaining.push(`${file}:${i + 1}`);
      }
    }
    expect(chaining).toEqual([]);
    // The walk really found them, or the loop above proves nothing.
    expect(seen).toBeGreaterThanOrEqual(9);
  });
});

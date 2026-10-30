import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Resolved from the web package root, which is vitest's working directory here.
const read = (path: string) => readFileSync(resolve(path), 'utf8');
const FAVICON = read('public/favicon.svg');

/** Each path's fill and outline, in drawing order. */
const paths = (svg: string) =>
  [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path')].map(
    (path) => [path.getAttribute('fill'), path.getAttribute('d')],
  );

describe('the browser tab mark', () => {
  it('is a well-formed SVG on a square canvas, so it scales to 16 px undistorted', () => {
    const doc = new DOMParser().parseFromString(FAVICON, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const root = doc.documentElement;
    expect(root.localName).toBe('svg');
    const [, , width, height] = root.getAttribute('viewBox')!.split(' ').map(Number);
    expect(width).toBeGreaterThan(0);
    expect(width).toBe(height);
  });

  it('draws the 16 px cut of the mark, in its two colours', () => {
    // The full mark's ribs and coin edge turn to noise at 16 px; the cut is drawn for it.
    expect(paths(FAVICON)).toEqual(
      paths(read('../../packages/brand/logo/badlen-symbol-small-colour.svg')),
    );
    expect(FAVICON).toContain('fill="#1d7a6e"');
    expect(FAVICON).toContain('fill="#f0b429"');
  });

  it('is the same file the two static sites serve', () => {
    expect(read('../../packages/brand/favicon.svg')).toBe(FAVICON);
  });
});

describe('the mark beside the name', () => {
  it("is the full mark, the brand folder's file unchanged", () => {
    expect(read('public/brand-mark.svg')).toBe(
      read('../../packages/brand/logo/badlen-symbol-colour.svg'),
    );
  });
});

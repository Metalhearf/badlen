import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { SECTIONS } from './navigation';

afterEach(cleanup);

/**
 * The drawing an entry actually puts on screen: the icon's own strokes, not the
 * component's identity. Two wrappers over the same lucide base are two different
 * exports and one picture, and a reader only ever sees the picture.
 */
function drawing(Icon: (typeof SECTIONS)[number]['items'][number]['icon']) {
  const { container } = render(<Icon />);
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('a navigation icon rendered no svg');
  return svg.innerHTML;
}

describe('sidebar navigation', () => {
  /**
   * Every entry is told apart by its icon in the collapsed sidebar, where the label
   * is gone and the icon is all there is. Sharing one is therefore a defect, and it
   * arrives silently: /objectifs took the flag /projections already had. This is the
   * inventory that makes the next page fail the gate instead of reaching a screen.
   */
  it('gives every entry an icon of its own', () => {
    const entries = SECTIONS.flatMap((section) => section.items);
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const entry of entries) {
      const svg = drawing(entry.icon);
      const owner = seen.get(svg);
      if (owner) clashes.push(`${owner} and ${entry.to} draw the same icon`);
      else seen.set(svg, entry.to);
    }
    expect(clashes).toEqual([]);
    expect(seen.size).toBe(entries.length);
  });
});

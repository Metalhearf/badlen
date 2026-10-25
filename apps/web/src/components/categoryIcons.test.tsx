import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { CATEGORY_ICON } from './icons';
import { SECTIONS } from './navigation';
import { CATEGORY_COLOR } from '../lib/assetClasses';

afterEach(cleanup);

type Icon = (typeof CATEGORY_ICON)[string];

/**
 * What an icon draws: two wrappers over one lucide base are one picture. As in
 * `navigation.test.tsx`.
 */
function drawing(Icon: Icon) {
  const { container } = render(<Icon />);
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('a category icon rendered no svg');
  return svg.innerHTML;
}

describe('category icons', () => {
  /** The icon alone says which category a card is: the colour is on the bar. */
  it('gives every category an icon of its own', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const [key, Icon] of Object.entries(CATEGORY_ICON)) {
      const svg = drawing(Icon);
      const owner = seen.get(svg);
      if (owner) clashes.push(`${owner} and ${key} draw the same icon`);
      else seen.set(svg, key);
    }
    expect(clashes).toEqual([]);
    expect(seen.size).toBe(Object.keys(CATEGORY_ICON).length);
  });

  /**
   * The sidebar beside these cards has spent its drawings: an icon reading "Comptes" there
   * cannot read "Livrets" here. Neither list knows the other.
   */
  it('takes no icon the sidebar already draws', () => {
    const sidebar = new Map<string, string>();
    for (const entry of SECTIONS.flatMap((section) => section.items)) {
      sidebar.set(drawing(entry.icon), entry.to);
    }
    const clashes: string[] = [];
    for (const [key, Icon] of Object.entries(CATEGORY_ICON)) {
      const owner = sidebar.get(drawing(Icon));
      if (owner) clashes.push(`category ${key} draws the icon of ${owner}`);
    }
    expect(clashes).toEqual([]);
  });

  /** The two tables are keyed alike and read together on one card, from two files. */
  it('covers exactly the categories the colours cover', () => {
    expect(Object.keys(CATEGORY_ICON).sort()).toEqual(Object.keys(CATEGORY_COLOR).sort());
  });

  /**
   * Two categories in one hue cannot be told apart in the allocation ring or the stack,
   * which draw them all at once. Paper real estate's old borrowed hue is gone, not
   * exempted (`lib/assetClasses.ts`).
   */
  it('gives each category its own hue', () => {
    const byHue = new Map<string, string[]>();
    for (const [key, hue] of Object.entries(CATEGORY_COLOR)) {
      byHue.set(hue, [...(byHue.get(hue) ?? []), key]);
    }
    const shared = [...byHue.values()].filter((keys) => keys.length > 1).map((keys) => keys.sort());
    expect(shared).toEqual([]);
  });
});

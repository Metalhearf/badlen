import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { CATEGORY_ICON } from './icons';
import { SECTIONS } from './navigation';
import { CATEGORY_COLOR } from '../lib/assetClasses';

afterEach(cleanup);

type Icon = (typeof CATEGORY_ICON)[string];

/**
 * The drawing an icon actually puts on screen: its own strokes, not the component's
 * identity. Two wrappers over the same lucide base are two exports and one picture, and
 * a reader only ever sees the picture. Same function as the one in `navigation.test.tsx`,
 * for the same reason.
 */
function drawing(Icon: Icon) {
  const { container } = render(<Icon />);
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('a category icon rendered no svg');
  return svg.innerHTML;
}

describe('category icons', () => {
  /**
   * The icon is the only thing that says which category a card is: the colour lives on
   * the bar and not on a dot beside the name. Two categories sharing a drawing therefore
   * leaves two cards that differ by a word.
   */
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
   * The sidebar is on screen beside these cards, so its drawings are spent. An icon that
   * reads "Comptes" three centimetres to the left cannot read "Livrets" on a card: the
   * reader would take the two for the same thing, which is exactly what an icon is here
   * to prevent. This is the pair `navigation.test.tsx` cannot see on its own, because
   * neither list knows about the other.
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

  /**
   * The two tables are keyed the same and read together on one card, so a category added
   * to one alone is a name with a gap before it, or a bar with no colour. They live in
   * different files, the icons where lucide is imported and the colours beside the rest
   * of the palette, and this is what keeps them from drifting.
   */
  it('covers exactly the categories the colours cover', () => {
    expect(Object.keys(CATEGORY_ICON).sort()).toEqual(Object.keys(CATEGORY_COLOR).sort());
  });

  /**
   * Two categories in one hue cannot be told apart where they are drawn side by side, and
   * they are: the allocation ring grouped by type, and the bands of the net-worth stack,
   * both paint every category the reader holds at once.
   *
   * One pair shares a hue and it is named here rather than exempted by pattern, so a
   * second pair has to be looked at instead of inheriting the excuse. Paper real estate
   * and collectibles are that pair. It is the least bad of three: the real-estate hue
   * would collide with walls, which sit beside paper in every ring this app draws and in
   * far more portfolios than collectibles do, and a tenth token would have to be minted,
   * placed and measured for contrast in all 24 palettes -- which is the day this list is
   * meant to make somebody weigh, rather than a collision landing in silence.
   */
  it('gives each category its own hue, but for the one pair named here', () => {
    const byHue = new Map<string, string[]>();
    for (const [key, hue] of Object.entries(CATEGORY_COLOR)) {
      byHue.set(hue, [...(byHue.get(hue) ?? []), key]);
    }
    const shared = [...byHue.values()].filter((keys) => keys.length > 1).map((keys) => keys.sort());
    expect(shared).toEqual([['objets', 'papier']]);
  });
});

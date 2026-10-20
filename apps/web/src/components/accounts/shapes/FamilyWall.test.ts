// @vitest-environment node
// Nothing here renders: the ribbon is arithmetic, and that is the whole of what is hard.
import { describe, expect, it } from 'vitest';
import { wallTiles } from './FamilyWall';
import type { FamilySegment } from './families';

const TILES = 100;

function family(key: string, pct: number): FamilySegment {
  return { key, label: key, color: `var(--c-${key})`, value: pct, pct, accounts: 1 };
}

/** The demonstration account's own imbalance: 71 % in one family, two at a quarter. */
const WEALTH = [
  family('immobilier', 71.25),
  family('investissement', 21.78),
  family('livret', 4.52),
  family('crowdlending', 1.33),
  family('courant', 0.63),
  family('crypto', 0.25),
  family('papier', 0.24),
];

const sliceOf = (tiles: ReturnType<typeof wallTiles>, key: string) =>
  tiles.flat().filter((slice) => slice.key === key);

describe('the wall of a hundred squares', () => {
  const tiles = wallTiles(WEALTH, TILES);

  it('draws a hundred squares, every one of them painted edge to edge', () => {
    expect(tiles).toHaveLength(TILES);
    for (const [index, slices] of tiles.entries()) {
      expect(slices.length, `carreau ${index}`).toBeGreaterThan(0);
      const covered = slices.reduce((sum, slice) => sum + slice.share, 0);
      expect(covered, `carreau ${index}`).toBeCloseTo(1, 6);
    }
  });

  it('gives each family exactly its share of the wall, to the hundredth of a square', () => {
    for (const segment of WEALTH.slice(0, -1)) {
      const held = sliceOf(tiles, segment.key).reduce((sum, slice) => sum + slice.share, 0);
      expect(held, segment.key).toBeCloseTo(segment.pct, 6);
    }
  });

  /**
   * The point of the shape, and the reason it is not a band: the lightest family of this
   * wealth is under a percent and still has an area to be seen and pointed at. In a band
   * at a phone's width the same share is 0,95 px, which the browser rounds away.
   */
  it('keeps a family of a quarter of a percent on screen', () => {
    const slices = sliceOf(tiles, 'papier');
    expect(slices).not.toHaveLength(0);
    expect(slices.reduce((sum, slice) => sum + slice.share, 0)).toBeGreaterThan(0.2);
  });

  /**
   * A border falls inside a square, and the square is then two elements and not one
   * painted with a gradient: that is what lets the pointer light exactly the family it is
   * over rather than whichever of the two was written first.
   */
  it('cuts the square a border falls in into one element per family', () => {
    const shared = tiles.filter((slices) => slices.length > 1);
    expect(shared.length).toBeGreaterThan(0);
    for (const slices of shared) {
      expect(new Set(slices.map((slice) => slice.key)).size).toBe(slices.length);
    }
    // 71,25 % runs out a quarter of the way into the seventy-second square, and the next
    // family carries on in that same square.
    expect(tiles[71]!.map((slice) => slice.key)).toEqual(['immobilier', 'investissement']);
    expect(tiles[71]![0]!.share).toBeCloseTo(0.25, 6);
  });

  it('stands up to a wealth held entirely in one family', () => {
    const alone = wallTiles([family('immobilier', 100)], TILES);
    expect(alone).toHaveLength(TILES);
    expect(alone.every((slices) => slices.length === 1)).toBe(true);
  });
});

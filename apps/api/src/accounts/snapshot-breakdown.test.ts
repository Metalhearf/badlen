// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { STORED_CATEGORIES, compareCategories, isLiabilityCategory } from '@badlen/shared';
import {
  WEALTH_CATEGORIES,
  assetsByCat,
  categoriesHoldingAssets,
  readByCat,
} from './snapshot-breakdown';

const point = (byCat: Record<string, string>) => ({ byCat });

describe('WEALTH_CATEGORIES', () => {
  /**
   * The list is written down for its order, so nothing but a test keeps it honest
   * about its contents. A stacked chart in euros claims its bands add up to the gross
   * wealth: an asset category the domain gains and this list does not is a total that
   * silently stops matching the figure printed above it.
   */
  it('holds every asset category the domain files an account under', () => {
    const domain = STORED_CATEGORIES.filter((key) => !isLiabilityCategory(key)).sort();
    expect([...WEALTH_CATEGORIES].sort()).toEqual(domain);
  });

  it('leaves the debt categories out', () => {
    for (const key of WEALTH_CATEGORIES) expect(isLiabilityCategory(key)).toBe(false);
  });

  /* And in the order every other surface lists them, so the legend of the stack and the
     categories nested in the sidebar cannot come to read in two different orders. */
  it('is written in the order the reader meets them everywhere else', () => {
    expect([...WEALTH_CATEGORIES]).toEqual([...WEALTH_CATEGORIES].sort(compareCategories));
  });
});

describe('readByCat', () => {
  it('reads the stored decimal strings without going through a float', () => {
    // 0.1 + 0.2 territory: the string is kept exactly, which a Number would not.
    const byCat = readByCat(point({ courant: '12345678901234.57' }));
    expect(byCat.courant!.toFixed(2)).toBe('12345678901234.57');
  });

  it('keeps a category in the red negative rather than dropping it', () => {
    expect(readByCat(point({ courant: '-250.00' })).courant!.toNumber()).toBe(-250);
  });

  it('answers nothing at all for a point that carries no breakdown', () => {
    expect(readByCat(null)).toEqual({});
    expect(readByCat({})).toEqual({});
    expect(readByCat({ byCat: 'not an object' })).toEqual({});
  });

  it('skips a value that is not a number instead of reading it as zero', () => {
    // Zero is a category worth nothing; unreadable is a category we know nothing
    // about, and a stack that draws the second as the first invents a flat band.
    expect(readByCat(point({ courant: 'n/a', livret: '10.00' }))).toEqual({
      livret: expect.anything(),
    });
  });
});

describe('assetsByCat', () => {
  it('drops the categories that are not assets: the red ones and the empty ones', () => {
    const assets = assetsByCat(point({ courant: '-250.00', livret: '0.00', crypto: '900.00' }));
    expect(Object.keys(assets)).toEqual(['crypto']);
  });

  it('adds up to the gross wealth of the point', () => {
    const assets = assetsByCat(
      point({ immobilier: '285000.00', investissement: '61569.33', courant: '-250.00' }),
    );
    const gross = Object.values(assets).reduce(
      (acc, v) => acc.plus(v),
      assets.immobilier!.times(0),
    );
    expect(gross.toFixed(2)).toBe('346569.33');
  });
});

describe('categoriesHoldingAssets', () => {
  it('offers a band only for a category that held something at least once', () => {
    expect(
      categoriesHoldingAssets([
        point({ courant: '0.00', livret: '100.00' }),
        point({ courant: '50.00', livret: '100.00' }),
      ]),
    ).toEqual(['courant', 'livret']);
  });

  it('never offers one for a category that only ever sat in the red', () => {
    expect(categoriesHoldingAssets([point({ courant: '-50.00', livret: '100.00' })])).toEqual([
      'livret',
    ]);
  });

  it('answers in the stacking order, whatever order the points were written in', () => {
    expect(
      categoriesHoldingAssets([point({ immobilier: '1.00', crypto: '1.00', courant: '1.00' })]),
    ).toEqual(['courant', 'immobilier', 'crypto']);
  });
});

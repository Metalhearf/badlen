import { describe, it, expect } from 'vitest';
import { Decimal } from 'decimal.js';
import { formatEur, formatNumber, formatPct, maskAmountsIn, maskedEur } from './money-format.js';
import {
  pctChange,
  multiplyToCents,
  proportionalAmount,
  round2,
  toDecimalString,
} from './money.js';
import { LOCALES } from './locale.js';

// Intl uses narrow no-break spaces; compare on plain ones.
const plain = (s: string) => s.replace(/\s/g, ' ');

describe('money', () => {
  it('computes percentage change and guards divide-by-zero', () => {
    expect(pctChange('100', '125')).toBe(25);
    expect(pctChange('0', '10')).toBe(0);
  });

  it('formats EUR in French by default, and in English on request', () => {
    expect(plain(formatEur('1234.5'))).toBe('1 234,50 €');
    expect(plain(formatEur('1234.5', { locale: 'en' }))).toBe('€1,234.50');
  });

  it('formats plain numbers and percentages per locale', () => {
    expect(plain(formatNumber('1234.567', { decimals: 2 }))).toBe('1 234,57');
    expect(plain(formatNumber('1234.567', { decimals: 2, locale: 'en' }))).toBe('1,234.57');
    expect(plain(formatPct(12.5))).toBe('12,5 %');
    expect(plain(formatPct(12.5, { sign: true, locale: 'en' }))).toBe('+12.5%');
    expect(plain(formatPct(-3.2, { sign: true }))).toBe('-3,2 %');
  });

  // Asserted with the spaces in, not through `plain`: the spacing is the point. The SI
  // prefix is bound to the symbol it sizes, and only the number is held off the block by
  // a no-break space. `Intl` writes fr-FR `1\u00a0M\u00a0\u20ac`, which no French typography
  // recommends, so these expectations used to document the wrong form.
  it('binds the compact prefix to the euro sign in French', () => {
    expect(formatEur('1500000', { compact: true })).toBe('1,5\u00a0M\u20ac');
    expect(formatEur('462900', { compact: true })).toBe('462,9\u00a0k\u20ac');
    expect(formatEur('1000000000', { compact: true })).toBe('1\u00a0Md\u20ac');
    // No prefix below a thousand, and there the space before the sign is the right one.
    expect(formatEur('999', { compact: true })).toBe('999\u00a0\u20ac');
  });

  it('leaves the English compact form alone', () => {
    expect(formatEur('1500000', { compact: true, locale: 'en' })).toBe('\u20ac1.5m');
    expect(formatEur('462900', { compact: true, locale: 'en' })).toBe('\u20ac462.9k');
    expect(formatEur('999', { compact: true, locale: 'en' })).toBe('\u20ac999');
  });

  // Whole euros for an amount named inside a sentence, in either punctuation.
  it('formats EUR without cents on request', () => {
    expect(plain(formatEur('154699.66', { decimals: 0 }))).toBe('154 700 €');
    expect(plain(formatEur('154699.66', { decimals: 0, locale: 'en' }))).toBe('€154,700');
  });

  // The formatters are built once and kept, so a request that differs from an earlier
  // one in any way at all has to get its own. These two differ in nothing but the
  // currency: same language, same two decimals, same value. A cache keyed on the
  // options that looked like they mattered would answer the second with the first, and
  // that failure is a wrong figure rather than a slow one.
  it('tells one shape of the same amount from another', () => {
    expect(plain(formatEur('1234.5', { decimals: 2 }))).toBe('1 234,50 €');
    expect(plain(formatNumber('1234.5', { decimals: 2 }))).toBe('1 234,50');
    expect(plain(formatEur('1234.5', { decimals: 2 }))).toBe('1 234,50 €');
  });
});

// What the helpers answer at the edges of the domain: a base of zero, a base in
// the red, a half-cent, and an amount past the precision of a JS number.
describe('money: cas limites', () => {
  it('reads a change from a base in the red as the sign of the move, not of the base', () => {
    // A loan shrinking from 100 owed to 50 owed is progress, and reads as one:
    // the ratio is taken over |base|, so it agrees with the euros gained shown
    // next to it. A debt growing deeper still reads negative.
    expect(pctChange('-100', '-50')).toBe(50);
    expect(pctChange('-100', '-200')).toBe(-100);
  });

  it('reads a base in the red crossing back into the black as a gain', () => {
    // -100 to +50 is a 150 move off a 100 baseline.
    expect(pctChange('-100', '50')).toBe(150);
  });

  it('returns a full loss when the value falls to zero', () => {
    expect(pctChange('100', '0')).toBe(-100);
  });

  it('guards a zero base whichever way it is spelt', () => {
    expect(pctChange('0', '10')).toBe(0);
    expect(pctChange('0.00', '10')).toBe(0);
    expect(pctChange(0, 10)).toBe(0);
    expect(pctChange('0', '0')).toBe(0);
  });

  it('computes a change on cents without float drift', () => {
    // (0.3 - 0.1) / 0.1 is 199.999... in floats.
    expect(pctChange('0.1', '0.3')).toBe(200);
  });

  it('rounds a half-cent up to the next cent', () => {
    expect(plain(formatEur('1.005'))).toBe('1,01 €');
    expect(plain(formatEur('2.675'))).toBe('2,68 €');
    expect(plain(formatEur('1234.565'))).toBe('1 234,57 €');
  });

  it('drops the sign of an amount that rounds away to zero', () => {
    expect(plain(formatEur('0'))).toBe('0,00 €');
    // Below half a cent there is nothing left to carry a sign, and the minus does
    // real damage: see the render test below.
    expect(plain(formatEur('-0.004'))).toBe('0,00 €');
    expect(plain(formatEur(-0))).toBe('0,00 €');
    // The precision decides what counts as zero: one decimal in compact, whole
    // euros in prose.
    expect(plain(formatEur('-0.04', { compact: true }))).toBe('0 €');
    expect(plain(formatEur('-0.4', { decimals: 0 }))).toBe('0 €');
    // Half a cent is still a cent, and keeps its sign.
    expect(plain(formatEur('-0.005'))).toBe('-0,01 €');
  });

  it('drops the sign on a plain number and a percentage that round away to zero', () => {
    expect(plain(formatNumber('-0.004', { decimals: 2 }))).toBe('0,00');
    expect(plain(formatPct(-0.004))).toBe('0,0 %');
    expect(plain(formatPct(-0, { sign: true }))).toBe('0,0 %');
  });

  // What the rule above exists for. `round2` hands back JS negative zero for a sub-cent
  // loss, and the decimal rule keeps that: it is the sign of the value, not an artefact
  // of the float one. `-0 >= 0` is true, so NetWorthChartCard puts a plus in front of a
  // text that already begins with a minus, and the card reads `+-0,00 €`. This used to
  // name the float spelling as what the API runs, which outlived the rule it described.
  it('lets the dashboard variation card read a sub-cent loss as a flat period', () => {
    const changeAbs = round2(-0.004);
    expect(Object.is(changeAbs, -0)).toBe(true);
    expect(changeAbs >= 0).toBe(true);
    const rendered = (changeAbs >= 0 ? '+' : '') + formatEur(changeAbs);
    expect(plain(rendered)).toBe('+0,00 €');
  });

  it('formats a debt with its minus sign in both locales', () => {
    expect(plain(formatEur('-1234.5'))).toBe('-1 234,50 €');
    expect(plain(formatEur('-1234.5', { locale: 'en' }))).toBe('-€1,234.50');
  });

  // Formatting goes through a JS number, so an amount above 2^53 cents is
  // displayed rounded. Far past any real balance, pinned so the day it matters
  // the boundary is documented rather than discovered.
  it('loses precision past what a JS number can hold', () => {
    expect(plain(formatEur('12345678901234567.89'))).toBe('12 345 678 901 234 568,00 €');
  });

  it('formats a percentage of zero without a plus sign', () => {
    expect(plain(formatPct(0, { sign: true }))).toBe('0,0 %');
  });

  it('drops the plus of a gain that rounds away, as the minus of a loss does', () => {
    expect(plain(formatPct(0.04, { sign: true }))).toBe('0,0 %');
    expect(plain(formatPct(0.05, { sign: true }))).toBe('+0,1 %');
    expect(plain(formatPct(0.004, { sign: true, decimals: 2 }))).toBe('0,00 %');
  });
});

/**
 * The two helpers that stand between a JS number and a Decimal column. Neither of them
 * puts back what a double lost: what they do is stop the loss from growing, and make
 * the place it is decided a place somebody can read.
 */
describe('an amount that comes from a number', () => {
  it('writes the decimal out in full, with no exponent', () => {
    // `String(1e-7)` is "1e-7" and `String(1e21)` is "1e+21": neither is a decimal
    // string, and neither would pass the patterns the write routes check against.
    expect(toDecimalString(1e-7, 18)).toBe('0.0000001');
    expect(toDecimalString(1e21, 2)).toBe('1000000000000000000000');
    expect(toDecimalString(12345.67, 2)).toBe('12345.67');
    expect(toDecimalString(-250, 2)).toBe('-250');
  });

  it('rounds the way PostgreSQL rounds a numeric column', () => {
    // Nearest, and away from zero when equidistant: a value that goes through here
    // lands where the column would have put it anyway.
    expect(toDecimalString(33.333, 2)).toBe('33.33');
    expect(toDecimalString(0.005, 2)).toBe('0.01');
    expect(toDecimalString(-0.005, 2)).toBe('-0.01');
    expect(toDecimalString(0.0000001, 2)).toBe('0');
  });

  it('multiplies a quantity by a unit value without a float', () => {
    expect(3 * 0.1).toBe(0.30000000000000004);
    expect(multiplyToCents('3', '0.1')).toBe('0.3');
    expect(multiplyToCents('12', '1250.05')).toBe('15000.6');
    expect(multiplyToCents('0.5', '0.005')).toBe('0');
  });
});

/**
 * The amount a corrected quantity would have cost. Its whole point is that the price
 * paid per unit comes out identical, since that is the figure the latent gain is
 * measured from and the one a quantity-only correction wrecks.
 */
describe('an amount restated for a different quantity', () => {
  it('keeps the unit cost when the quantity is divided by ten', () => {
    expect(proportionalAmount('15000.00', '100', '10')).toBe('1500.00');
    expect(proportionalAmount('15000.00', '10', '100')).toBe('150000.00');
  });

  it('serves the same amount when the quantity does not move', () => {
    expect(proportionalAmount('15000.00', '10', '10')).toBe('15000.00');
  });

  it('holds the ratio of an eighteen-decimal quantity, outside a float', () => {
    // 0.123456789012345678 does not survive a double, and the ratio is exactly where
    // that shows: the float route answers 1499.9999999999998 here.
    expect(proportionalAmount('15000.00', '0.123456789012345678', '1.23456789012345678')).toBe(
      '150000.00',
    );
    expect(proportionalAmount('1000.00', '3', '1')).toBe('333.33');
  });

  it('rounds to the nearest cent', () => {
    expect(proportionalAmount('10.00', '3', '2')).toBe('6.67');
    expect(proportionalAmount('0.05', '2', '1')).toBe('0.03');
  });

  it('answers nothing when the original quantity is zero', () => {
    // A ratio with nothing to take it over: the form has no figure to offer, and
    // saying zero would be a claim about what the line cost.
    expect(proportionalAmount('15000.00', '0', '10')).toBe(null);
  });
});

/**
 * The masking knows what an amount is because the formatter told it.
 *
 * A regular expression describing the same amounts drifts from `formatEur` as soon as a
 * language puts the sign first, so the cases below are generated from the formatter
 * itself: every language the app ships, every notation it uses. A new language joins
 * these tests by joining LOCALES.
 */
describe('masking an amount inside prose', () => {
  const shapes = [
    { name: 'full', opts: {} },
    { name: 'compact', opts: { compact: true } },
    { name: 'whole euros', opts: { decimals: 0 } },
  ] as const;
  // 18 900 is the report's figure; the others reach a group separator, a compact
  // suffix at each magnitude the app can show, a negative and a zero.
  const amounts = [18900, 290300, -1234.56, 0, 1_500_000, 1e9];

  for (const locale of LOCALES) {
    for (const shape of shapes) {
      it(`masks a ${shape.name} amount in a ${locale} sentence`, () => {
        for (const value of amounts) {
          const written = formatEur(value, { ...shape.opts, locale });
          const masked = maskAmountsIn(`Cushion: ${written} per month (54 %)`, locale);
          expect(masked).toBe(`Cushion: ${maskedEur(locale)} per month (54 %)`);
          // The words and the percentage survive; only the amount's digits are gone.
          expect(masked).not.toContain(written);
        }
      });
    }

    it(`puts the ${locale} placeholder on the side that language puts its sign`, () => {
      // Not "•••• €" everywhere: the placeholder is punctuated like the amounts
      // around it, so an English reader is not shown a French-shaped mask.
      const mask = maskedEur(locale);
      const written = formatEur(1234.56, { locale });
      expect(mask).toContain('€');
      expect(mask.indexOf('€') < mask.indexOf('•')).toBe(
        written.indexOf('€') < written.search(/\d/u),
      );
      // And an amount on its own masks to exactly that placeholder.
      expect(maskAmountsIn(written, locale)).toBe(mask);
    });

    it(`leaves ${locale} words, counts and percentages alone`, () => {
      const prose = 'Objectif 2030 : 12 mois, 54 % de 3 comptes';
      expect(maskAmountsIn(prose, locale)).toBe(prose);
    });
  }

  it('masks every amount in a sentence that names two', () => {
    const from = formatEur(100, { locale: 'en' });
    const to = formatEur(2500.5, { locale: 'en' });
    expect(maskAmountsIn(`from ${from} to ${to}`, 'en')).toBe(
      `from ${maskedEur('en')} to ${maskedEur('en')}`,
    );
  });
});

/**
 * The one rounding rule, and the half cent it turns on.
 *
 * Four roundings stood side by side before this, three of them called `round2`, and two of
 * the four answered different figures for the same input. The float one, which seventeen
 * amounts of the fees page went through, was the wrong of the two: it multiplies by a
 * hundred first, and the double behind a three-decimal value ending in 5 is a hair under
 * it, so the multiplication keeps it under and the rounding goes down.
 *
 * It is not a hypothetical input. A line worth 402 EUR carrying a 0.25% ongoing charge
 * costs 1.005 a year, and the fees page printed 1,00 for it.
 */
describe('a figure rounded to the two decimals a response states', () => {
  it('rounds a half cent away from zero, which the float rule did not', () => {
    expect(round2(new Decimal('1.005'))).toBe(1.01);
    expect(round2(new Decimal('-1.005'))).toBe(-1.01);
    // What the float rule answered for the same three: a cent short each time.
    expect(Math.round(1.005 * 100) / 100).toBe(1);
    expect(round2(new Decimal('8.575'))).toBe(8.58);
    expect(Math.round(8.575 * 100) / 100).toBe(8.57);
  });

  it('reads the value and not a double of it', () => {
    // 402 EUR at 0.25% a year, the way the fees page works it out.
    expect(round2(new Decimal('402').mul('0.25').div(100))).toBe(1.01);
    // An amount is a Decimal end to end, and the seventeen amounts of the fees page
    // called `toNumber()` on the way in: the rounding then saw a double and answered the
    // double's figure, a cent short.
    const exact = new Decimal('402').mul('0.25').div(100);
    expect(Math.round(exact.toNumber() * 100) / 100).toBe(1);
  });

  it('takes a number too, for the ratios that are floats in their own right', () => {
    expect(round2(0.5333010587150908 * 100)).toBe(53.33);
    expect(round2(-0.004)).toBe(-0);
    expect(round2(0)).toBe(0);
  });
});

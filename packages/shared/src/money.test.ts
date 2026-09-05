import { describe, it, expect } from 'vitest';
import {
  pctChange,
  formatEur,
  formatNumber,
  formatPct,
  maskAmountsIn,
  maskedEur,
  multiplyToCents,
  proportionalAmount,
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
    expect(plain(formatPct(12.5, { sign: true, locale: 'en' }))).toBe('+12.5 %');
    expect(plain(formatPct(-3.2, { sign: true }))).toBe('-3,2 %');
  });

  it('formats EUR compactly', () => {
    expect(formatEur('1500000', { compact: true })).toContain('M');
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
    expect(plain(formatPct('-0.004'))).toBe('0,0 %');
    expect(plain(formatPct(-0, { sign: true }))).toBe('0,0 %');
  });

  // What the rule above exists for. `round2` in the API is `Math.round(n * 100)
  // / 100`, which hands back JS negative zero for a sub-cent loss. `-0 >= 0` is
  // true, so NetWorthChartCard puts a plus in front of a text that already begins
  // with a minus, and the card reads `+-0,00 €`.
  it('lets the dashboard variation card read a sub-cent loss as a flat period', () => {
    const changeAbs = Math.round(-0.004 * 100) / 100;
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
});

/**
 * The two helpers that stand between a JS number and a Decimal column. Neither of them
 * puts back what a double lost: what they do is stop the loss from growing, and make
 * the place it is decided a place somebody can read.
 */
describe('un montant qui vient d un nombre', () => {
  it('ecrit le decimal en toutes lettres, sans notation exponentielle', () => {
    // `String(1e-7)` is "1e-7" and `String(1e21)` is "1e+21": neither is a decimal
    // string, and neither would pass the patterns the write routes check against.
    expect(toDecimalString(1e-7, 18)).toBe('0.0000001');
    expect(toDecimalString(1e21, 2)).toBe('1000000000000000000000');
    expect(toDecimalString(12345.67, 2)).toBe('12345.67');
    expect(toDecimalString(-250, 2)).toBe('-250');
  });

  it('arrondit comme PostgreSQL arrondit une colonne numeric', () => {
    // Nearest, and away from zero when equidistant: a value that goes through here
    // lands where the column would have put it anyway.
    expect(toDecimalString(33.333, 2)).toBe('33.33');
    expect(toDecimalString(0.005, 2)).toBe('0.01');
    expect(toDecimalString(-0.005, 2)).toBe('-0.01');
    expect(toDecimalString(0.0000001, 2)).toBe('0');
  });

  it('multiplie une quantite par une valeur unitaire sans flottant', () => {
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
describe('un montant remis au prorata d une quantite', () => {
  it('garde le prix de revient unitaire quand la quantite est divisee par dix', () => {
    expect(proportionalAmount('15000.00', '100', '10')).toBe('1500.00');
    expect(proportionalAmount('15000.00', '10', '100')).toBe('150000.00');
  });

  it('rend le meme montant quand la quantite ne bouge pas', () => {
    expect(proportionalAmount('15000.00', '10', '10')).toBe('15000.00');
  });

  it('tient le ratio d une quantite a dix-huit decimales, hors flottant', () => {
    // 0.123456789012345678 does not survive a double, and the ratio is exactly where
    // that shows: the float route answers 1499.9999999999998 here.
    expect(proportionalAmount('15000.00', '0.123456789012345678', '1.23456789012345678')).toBe(
      '150000.00',
    );
    expect(proportionalAmount('1000.00', '3', '1')).toBe('333.33');
  });

  it('arrondit au centime, au plus proche', () => {
    expect(proportionalAmount('10.00', '3', '2')).toBe('6.67');
    expect(proportionalAmount('0.05', '2', '1')).toBe('0.03');
  });

  it('ne repond rien quand la quantite d origine est nulle', () => {
    // A ratio with nothing to take it over: the form has no figure to offer, and
    // saying zero would be a claim about what the line cost.
    expect(proportionalAmount('15000.00', '0', '10')).toBe(null);
  });
});

/**
 * The masking knows what an amount is because the formatter told it.
 *
 * These two used to be two descriptions of the same thing — `formatEur` letting Intl
 * decide, and a regular expression in the web app spelling out digits-then-sign — and
 * they came apart the moment English arrived, where the sign leads. So the cases below
 * are generated from `formatEur` itself rather than typed out: every language the app
 * ships, every notation it uses, and the amount is whatever the formatter answers. A
 * new language joins these tests by joining LOCALES.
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

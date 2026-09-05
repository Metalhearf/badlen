import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { LOCALES, type Locale } from '@badlen/shared';
import { installLocalStorage } from '../test/localStorage';
import { PREF_LANG_KEY } from './prefs';
import { adoptServerPreferences } from './preferences';
import { formatEur, maskedEur } from './format';
import { MoneyText, PrivacyProvider } from './privacy';

/**
 * Privacy mode has to work in every language the app ships.
 *
 * It did not. `format.ts` lets `Intl` decide what an amount looks like — a French
 * reader gets `18 900,00 €`, an English one `€18,900.00` — and the masking used to
 * describe an amount a second time, by hand, expecting the digits and then the sign.
 * With the mode on, an English reader's amounts stayed on screen inside every sentence
 * that named one: 28 places across 13 components.
 *
 * So no case below is typed out. Each is generated from `formatEur` itself, for every
 * locale in LOCALES and every notation the app renders, and asserts two things: the
 * amount is gone from the text, and what replaced it is the placeholder for that
 * language. A test written against English alone would have let the same mistake back
 * in the other direction.
 */

installLocalStorage();

/**
 * One reader, one language, one sentence.
 *
 * The language goes into storage and the mode into the preferences store before the
 * provider renders, which is the order the app itself uses: privacy is seeded from the
 * local cache precisely so that no amount is ever drawn and then hidden.
 */
function line(locale: Locale, sentence: string, hidden = true): string {
  localStorage.setItem(PREF_LANG_KEY, locale);
  adoptServerPreferences({ amountsHidden: hidden });
  render(
    <PrivacyProvider>
      <p data-testid="line">
        <MoneyText>{sentence}</MoneyText>
      </p>
    </PrivacyProvider>,
  );
  return screen.getByTestId('line').textContent ?? '';
}

afterEach(cleanup);

describe('MoneyText masks an amount named inside a sentence', () => {
  const shapes = [
    { name: 'full', opts: {} },
    { name: 'compact', opts: { compact: true } },
    { name: 'whole euros', opts: { decimals: 0 } },
  ] as const;
  // 18 900 is the figure the audit reproduced with; the others reach a group
  // separator, each compact suffix, a negative and a zero.
  const amounts = [18900, 290300, -1234.56, 0, 1_500_000, 1e9];

  for (const locale of LOCALES) {
    for (const shape of shapes) {
      it(`masks a ${shape.name} amount for a ${locale} reader`, () => {
        localStorage.setItem(PREF_LANG_KEY, locale);
        for (const value of amounts) {
          const written = formatEur(value, shape.opts);
          const rendered = line(locale, `Cushion: ${written} per month (54 %)`);
          expect(rendered).not.toContain(written);
          expect(rendered).toBe(`Cushion: ${maskedEur()} per month (54 %)`);
          cleanup();
        }
      });
    }

    it(`leaves the sentence alone for a ${locale} reader with the mode off`, () => {
      localStorage.setItem(PREF_LANG_KEY, locale);
      const sentence = `Cushion: ${formatEur(18900)} per month`;
      expect(line(locale, sentence, false)).toBe(sentence);
    });

    it(`leaves a ${locale} reader's words, counts and percentages alone`, () => {
      const prose = 'Objectif 2030 : 12 mois, 54 % de 3 comptes';
      expect(line(locale, prose)).toBe(prose);
    });

    it(`puts the placeholder on the ${locale} side of the number`, () => {
      localStorage.setItem(PREF_LANG_KEY, locale);
      const written = formatEur(1234.56);
      const placeholder = maskedEur();
      expect(placeholder).toContain('€');
      // An English reader is not shown a French-shaped "•••• €".
      expect(placeholder.indexOf('€') < placeholder.indexOf('•')).toBe(
        written.indexOf('€') < written.search(/\d/u),
      );
    });
  }
});

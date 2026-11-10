import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DEFAULT_TAX_RATES, defaultTaxRates } from '@badlen/shared';
import { WealthSim } from './WealthSim';
import i18n from '../../i18n';
import { decimalNumber } from '../../lib/decimal';

/**
 * The two rates the simulator opens on, and where they come from.
 *
 * Written by hand, each of them is an addition somebody already did, so a finance law
 * moving one of the terms leaves the field quoting the total of the old ones and the
 * simulator projecting decades of net wealth at a rate no other surface applies. This case
 * holds the fields to the shared table rather than to the number: it compares what the
 * field shows to what `tax.ts` says today.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * The value of one of the simulator's numeric fields, as the reader reads it.
 *
 * Found by the name the field carries and not by the shape `NumberField` happens to draw
 * it in: a label may wrap its box or name it with `htmlFor`, and this file has an opinion
 * about neither. It used to walk `<label>` elements for a `<span>` holding the words, and
 * a field that grew an explanation mark beside its label — which moved the words out of
 * the wrapper and into a label of their own — made it report that no such field exists.
 */
function field(label: string): number {
  const box = screen.queryByLabelText(label) as HTMLInputElement | null;
  if (!box) throw new Error(`aucun champ intitulé "${label}"`);
  return decimalNumber(box.value, 'fr') ?? NaN;
}

describe("the simulator's opening rates", () => {
  it('opens both of its fields on the shared table, and never on a copied figure', () => {
    render(
      <MemoryRouter>
        <WealthSim />
      </MemoryRouter>,
    );

    // The market seat: a PEA past its five years, so its social levies and nothing else.
    const pea = defaultTaxRates('pea');
    expect(pea.maturedIncomePct).toBe(0);
    expect(field('Imposition bourse')).toBe(pea.socialPct);

    // The rest: the flat rate, the sum of its two halves, added here rather than copied.
    // 18.6 + 12.8 is 31.400000000000002 in binary, and a field carrying that number would
    // show 31,4 while projecting on something else.
    const flat = DEFAULT_TAX_RATES.socialPct + DEFAULT_TAX_RATES.incomePct;
    expect(field('Imposition autre')).toBe(Math.round(flat * 100) / 100);
    expect(String(field('Imposition autre'))).toBe(String(Math.round(flat * 100) / 100));
  });
});

describe('the net wealth the simulator prints', () => {
  it('taxes the nominal gain, then states the net in euros of today', () => {
    render(
      <MemoryRouter>
        <WealthSim />
      </MemoryRouter>,
    );
    expect(screen.getAllByText(/^346\s?793,64\s?€$/).length).toBeGreaterThan(0);
  });
});

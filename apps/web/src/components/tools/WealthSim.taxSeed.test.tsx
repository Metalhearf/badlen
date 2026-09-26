import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DEFAULT_TAX_RATES, defaultTaxRates } from '@badlen/shared';
import { WealthSim } from './WealthSim';
import i18n from '../../i18n';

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

/** The value of one of the simulator's numeric fields, as the reader reads it. */
function field(label: string): number {
  const box = Array.from(document.querySelectorAll('label')).find(
    (l) => l.querySelector('span')?.textContent === label,
  );
  if (!box) throw new Error(`aucun champ intitulé « ${label} »`);
  return Number(box.querySelector('input')!.value);
}

describe("the simulator's opening rates", () => {
  it('opens both of its fields on the shared table, and never on a copied figure', () => {
    render(
      <MemoryRouter>
        <WealthSim />
      </MemoryRouter>,
    );

    // La bourse : un PEA passé ses cinq ans, donc ses prélèvements sociaux et rien d'autre.
    const pea = defaultTaxRates('pea');
    expect(pea.maturedIncomePct).toBe(0);
    expect(field('Imposition bourse')).toBe(pea.socialPct);

    // Le reste : le taux forfaitaire, somme de ses deux parts, et la somme est faite ici
    // plutôt que recopiée -- 18,6 + 12,8 vaut 31,400000000000002 en binaire, et un champ
    // qui porterait ce nombre-là afficherait 31,4 en projetant sur autre chose.
    const flat = DEFAULT_TAX_RATES.socialPct + DEFAULT_TAX_RATES.incomePct;
    expect(field('Imposition autre')).toBe(Math.round(flat * 100) / 100);
    expect(String(field('Imposition autre'))).toBe(String(Math.round(flat * 100) / 100));
  });
});

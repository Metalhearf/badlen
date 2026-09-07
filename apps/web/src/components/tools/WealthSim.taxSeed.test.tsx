import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { DEFAULT_TAX_RATES, defaultTaxRates } from '@badlen/shared';
import { WealthSim } from './WealthSim';
import i18n from '../../i18n';

/**
 * Les deux taux sur lesquels le simulateur s'ouvre, et d'où ils viennent.
 *
 * « Imposition autre » valait 31,4 écrit à la main, c'est-à-dire une addition que
 * quelqu'un avait déjà faite : 12,8 + 18,6. Une loi de finances qui bougeait l'un des
 * deux termes laissait donc ce champ citer le total des deux anciens, et le simulateur
 * projetait vingt ans de patrimoine net sur un taux que plus aucune autre surface
 * n'appliquait. Ce cas tient le champ à la table partagée plutôt qu'au nombre : il
 * rougit si le chiffre redevient une constante recopiée, puisqu'il compare ce que le
 * champ affiche à ce que `tax.ts` dit aujourd'hui.
 *
 * Le champ bourse a la même dette : c'est un PEA passé son seuil, donc les seuls
 * prélèvements sociaux, et le jour où ils bougeront le simulateur doit bouger avec eux.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** La valeur d'un des champs numériques du simulateur, tel que le lecteur l'y lit. */
function field(label: string): number {
  const box = Array.from(document.querySelectorAll('label')).find(
    (l) => l.querySelector('span')?.textContent === label,
  );
  if (!box) throw new Error(`aucun champ intitulé « ${label} »`);
  return Number(box.querySelector('input')!.value);
}

describe('les taux de depart du simulateur', () => {
  it('ouvre ses deux champs sur le bareme partage, jamais sur un chiffre recopie', () => {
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

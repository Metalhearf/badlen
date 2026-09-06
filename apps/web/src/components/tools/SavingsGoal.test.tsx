import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { SavingsGoal } = await import('./SavingsGoal');

/** jsdom lays nothing out, so recharts measures a box of zero and draws no SVG. */
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as never;
Element.prototype.getBoundingClientRect = () =>
  ({ width: 640, height: 256, top: 0, left: 0, right: 640, bottom: 256, x: 0, y: 0 }) as DOMRect;

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/**
 * Ce que l outil promet, c est un montant a mettre de cote chaque mois. Ce montant depend
 * entierement de la facon dont le taux saisi est capitalise, et cet outil le lisait
 * autrement que ses deux voisins.
 *
 * Les trois ouvrent sur le meme chiffre, `realToNominalPct(EQUITY_REAL_RETURN_PCT)`, et
 * doivent le lire de la meme facon : un taux annuel effectif, dont le taux mensuel
 * equivalent est `(1 + r)^(1/12) - 1`. Interets composes le fait, le simulateur
 * patrimoine deflate le sien et retombe pile sur l hypothese reelle ; celui-ci divisait
 * par douze, ce qui rendait 7,1 % effectifs 7,34 % et sous-estimait l effort demande —
 * 516 EUR au lieu de 524 sur les valeurs par defaut, l ecart grandissant avec l horizon.
 * Le lecteur ne decouvre un montant trop bas qu a l arrivee.
 *
 * Le chiffre epingle ci-dessous est celui de la convention effective. Une convention
 * changee dans un seul des trois outils rougit ici.
 */
describe('SavingsGoal : l epargne mensuelle requise', () => {
  const required = () => screen.getByText(/Épargne mensuelle requise/).parentElement!.textContent;

  it('capitalise le taux saisi comme un taux annuel effectif', () => {
    render(<SavingsGoal />);
    // 100 000 EUR vises, 5 000 EUR de depart, 10 ans, 7,1 % effectifs.
    expect((required() ?? '').replace(/\s/g, ' ')).toContain('523,87 €');
  });

  it('suit le taux que le lecteur a tape', () => {
    render(<SavingsGoal />);
    const rateField = screen.getByLabelText(/Taux annuel/) as HTMLInputElement;
    fireEvent.change(rateField, { target: { value: '0' } });

    // A taux nul, il ne reste que l arithmetique : (100 000 - 5 000) / 120.
    expect((required() ?? '').replace(/\s/g, ' ')).toContain('791,67 €');
  });
});

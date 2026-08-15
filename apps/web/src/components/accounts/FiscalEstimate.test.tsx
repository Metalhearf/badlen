import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const { FiscalEstimate } = await import('./FiscalEstimate');
const i18n = (await import('../../i18n')).default;

/**
 * L'impôt latent, à l'échelle du compte qui décide de son taux.
 *
 * Le bloc vivait sur /positions, au-dessus d'un portefeuille entier : un PEA, un
 * compte-titres et une assurance-vie y étaient additionnés sous un seul taux, qui
 * n'était le bon pour aucun des trois. Ce qui est vérifié ici, c'est justement ce que
 * ce déménagement rend possible : le même gain ne produit pas le même impôt selon
 * l'enveloppe, et la carte dit dans laquelle des quatre situations ce compte se trouve.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** Une ligne réduite à ce que le calcul lui demande : sa plus-value latente. */
function line(gainAbs: number | null) {
  return { id: 'h1', gainAbs } as never;
}

/** Le 15 août 2026, pour que la maturité d'une enveloppe soit une date et non l'heure. */
const NOW = new Date('2026-08-15T12:00:00Z').getTime();

function draw(over: { gains?: (number | null)[]; type?: string; openedAt?: string | null }) {
  const { gains = [10000], type = 'pea', openedAt = null } = over;
  return render(
    <FiscalEstimate lines={gains.map(line)} type={type} openedAt={openedAt} now={NOW} />,
  );
}

function said(container: HTMLElement) {
  return container.textContent?.replace(/\s+/g, ' ') ?? '';
}

describe("l'impot latent d'un compte", () => {
  it('ne dessine rien quand aucune ligne du compte nest en plus-value', () => {
    const { container } = draw({ gains: [null, -400, 0] });
    expect(container.innerHTML).toBe('');
  });

  it('applique le taux plein sur un PEA qui na pas atteint ses cinq ans', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01', gains: [10000] });

    // 12,8 % d'impôt plus 18,6 % de prélèvements sociaux.
    expect(said(container)).toContain('3 140,00');
    // À maturité il ne reste que les prélèvements sociaux, et l'écart est l'argument.
    expect(said(container)).toContain('1 860,00');
    expect(said(container)).toContain('1 280,00');
    expect(said(container)).toContain('Le seuil des 5 ans est atteint le 01 janv. 2029');
  });

  it('sen tient aux prelevements sociaux sur un PEA deja mur, et le dit', () => {
    const { container } = draw({ type: 'pea', openedAt: '2018-03-04', gains: [10000] });

    expect(said(container)).toContain('1 860,00');
    expect(said(container)).toContain('Le seuil des 5 ans est passé');
    // Plus rien à attendre de la durée : le chiffre à maturité est celui d'aujourd'hui
    // et l'économie un zéro, donc les deux tuiles s'en vont plutôt que de le répéter.
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie en attendant');
  });

  it("garde son propre taux social a l'assurance-vie, et son seuil de huit ans", () => {
    const { container } = draw({ type: 'av', openedAt: '2025-06-30', gains: [10000] });

    // 12,8 % + 17,2 %, et 17,2 % seuls à maturité.
    expect(said(container)).toContain('3 000,00');
    expect(said(container)).toContain('1 720,00');
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
  });

  it('ne propose aucune maturite sur une enveloppe qui nen a pas', () => {
    const { container } = draw({ type: 'cto', gains: [10000] });

    expect(said(container)).toContain('3 140,00');
    // Ni deuxième tuile ni troisième : le même chiffre répété et un zéro déguisé en levier.
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie en attendant');
    expect(said(container)).toContain("Cette enveloppe n'a aucun seuil de durée");
  });

  it('dit quil manque la date douverture plutot que de dater le seuil au hasard', () => {
    const { container } = draw({ type: 'pea', openedAt: null, gains: [10000] });

    // Le taux plein s'applique, ce qui est le chiffre prudent, et la raison est dite.
    expect(said(container)).toContain('3 140,00');
    expect(said(container)).toContain("Badlen ne connaît pas la date d'ouverture");
  });

  it('ne compte que les plus-values positives du compte', () => {
    const { container } = draw({ type: 'cto', gains: [10000, -50000, null] });

    // Une moins-value ne rembourse pas l'impôt d'une autre ligne dans cette estimation.
    expect(said(container)).toContain('3 140,00');
  });

  /**
   * Les taux qui produisent le montant sont derrière la marque d'information de la
   * première tuile, et non en petit gris au bas de la carte. Un bloc caché derrière une
   * marque que personne ne peut atteindre serait pire que le paragraphe, donc les deux
   * moitiés sont vérifiées : le texte a quitté la carte, et le clavier seul le fait revenir.
   */
  it('range les taux derriere la marque du chiffre quils expliquent', () => {
    const NOTE = /Estimation simplifiée sur les plus-values latentes positives de ce compte/;
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    expect(screen.queryByText(NOTE)).toBeNull();
    const mark = screen.getByRole('img', { name: NOTE });
    expect(mark.getAttribute('tabindex')).toBe('0');
    expect(mark.closest('p')?.textContent).toContain('Si vente aujourd');
    expect(said(container)).toContain('estimation');
  });

  it('dit la meme chose en anglais', async () => {
    await i18n.changeLanguage('en');
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    expect(said(container)).toContain('Tax (estimate)');
    expect(said(container)).toContain('At maturity (5 years)');
    expect(said(container)).toContain('The 5-year threshold is reached on');
    await i18n.changeLanguage('fr');
  });
});

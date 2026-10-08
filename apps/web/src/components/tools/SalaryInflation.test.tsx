import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { PRICE_INDEX } = await import('./priceIndex');
const { SalaryInflation } = await import('./SalaryInflation');

stubElementRect(640, 256);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const flat = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');

/**
 * The screen, and the one thing about it that is a product decision rather than a layout:
 * the result is four registers and not a paragraph, each carrying one figure, and the
 * announced change never stands next to the real one without being named as such.
 *
 * The figures themselves are pinned in `salaryInflation.test.ts`, which reads them without
 * rendering a chart.
 */
describe('SalaryInflation : les quatre registres du résultat', () => {
  it('opens on a history, a headline, and a comparison that runs one way', () => {
    render(<SalaryInflation />);
    // 2 000 € in April 2019, 2 200 € in January 2023: announced +10 %, really a loss.
    expect(flat(document.body.textContent)).toContain('Votre salaire a perdu');
    expect(flat(document.body.textContent)).toContain('+10,0 %');
    expect(flat(document.body.textContent)).toContain('Annoncé');
    expect(flat(document.body.textContent)).toContain('Réel');
    // The comparison indexes the first salary; it does not deflate the current one.
    expect(flat(document.body.textContent)).toMatch(
      /Pour acheter ce que 2 000 € achetaient en avril 2019, il faut 2 \d{3} €/,
    );
  });

  it('asks the raise as a condition and never as a course of action', () => {
    render(<SalaryInflation />);
    const said = flat(document.body.textContent);
    expect(said).toContain("Pour revenir au pouvoir d'achat qu'il avait en janvier 2023");
    expect(said).not.toMatch(/augmentation|demander|négoci/i);
  });

  it('says where the published prices stop, in the panel and under the result', () => {
    render(<SalaryInflation />);
    const said = flat(document.body.textContent);
    expect(said).toContain("Les prix connus s'arrêtent en");
    expect(said).toContain('Calculs arrêtés en');
    expect(said).toContain('Insee');
  });

  it('drops the announced-against-real pair when the salary never changed', () => {
    render(<SalaryInflation />);
    const remove = screen.getAllByRole('button', { name: /Supprimer le salaire/ });
    fireEvent.click(remove[remove.length - 1]!);
    const said = flat(document.body.textContent);
    expect(said).toContain('Inchangé, votre salaire a perdu');
    expect(said).not.toContain('Annoncé');
  });

  it('names its chart, which recharts would otherwise leave a mute tab stop', () => {
    render(<SalaryInflation />);
    expect(
      screen.getByLabelText(/Votre salaire et son équivalent indexé sur les prix/),
    ).toBeTruthy();
  });

  it('offers no month the price series has no value for', () => {
    render(<SalaryInflation />);
    const years = screen.getAllByRole('button', { name: /Année/ });
    fireEvent.click(years[0]!);
    const offered = screen.getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain(PRICE_INDEX.firstMonth.slice(0, 4));
    expect(offered).not.toContain(String(Number(PRICE_INDEX.firstMonth.slice(0, 4)) - 1));
  });

  it('clears the history the browser kept, which no other simulator can do', () => {
    render(<SalaryInflation />);
    const amounts = screen.getAllByRole('spinbutton');
    fireEvent.change(amounts[amounts.length - 1]!, { target: { value: '9999' } });
    expect(flat(document.body.textContent)).toContain('9 999');
    fireEvent.click(screen.getByRole('button', { name: "Effacer l'historique" }));
    expect(flat(document.body.textContent)).not.toContain('9 999');
  });
});

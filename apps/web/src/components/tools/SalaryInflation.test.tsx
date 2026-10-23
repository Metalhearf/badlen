import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';
import { amountsOnScreen } from '../../test/text';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { PRICE_INDEX } = await import('./priceIndex');
const { SalaryInflation } = await import('./SalaryInflation');
const { PrivacyProvider } = await import('../../lib/privacy');
const { adoptServerPreferences, clearPreferences } = await import('../../lib/preferences');

stubElementRect(640, 256);

afterEach(() => {
  cleanup();
  clearPreferences();
  localStorage.clear();
});

const flat = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');

/** The tool links to the calculator next door, so it needs a router around it. */
const renderTool = () =>
  render(
    <PrivacyProvider>
      <MemoryRouter>
        <SalaryInflation />
      </MemoryRouter>
    </PrivacyProvider>,
  );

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
    renderTool();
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
    renderTool();
    const said = flat(document.body.textContent);
    expect(said).toContain("Pour revenir au pouvoir d'achat qu'il avait en janvier 2023");
    expect(said).not.toMatch(/augmentation|demander|négoci/i);
  });

  it('says where the published prices stop, in the panel and under the result', () => {
    renderTool();
    const said = flat(document.body.textContent);
    expect(said).toContain("Les prix connus s'arrêtent en");
    expect(said).toContain('Calculs arrêtés en');
    expect(said).toContain('Insee');
  });

  it('drops the announced-against-real pair when the salary never changed', () => {
    renderTool();
    const remove = screen.getAllByRole('button', { name: /Supprimer le salaire/ });
    fireEvent.click(remove[remove.length - 1]!);
    const said = flat(document.body.textContent);
    expect(said).toContain('À montant inchangé, votre salaire a perdu');
    expect(said).not.toContain('Annoncé');
  });

  it('names its chart, which recharts would otherwise leave a mute tab stop', () => {
    renderTool();
    expect(
      screen.getByLabelText(/Votre salaire et son équivalent indexé sur les prix/),
    ).toBeTruthy();
  });

  it('offers no month the price series has no value for', () => {
    renderTool();
    const years = screen.getAllByRole('button', { name: /Année/ });
    fireEvent.click(years[0]!);
    const offered = screen.getAllByRole('option').map((o) => o.textContent);
    expect(offered).toContain(PRICE_INDEX.firstMonth.slice(0, 4));
    expect(offered).not.toContain(String(Number(PRICE_INDEX.firstMonth.slice(0, 4)) - 1));
  });

  it('clears the history the browser kept, which no other simulator can do', () => {
    renderTool();
    const amounts = screen.getAllByRole('textbox');
    fireEvent.change(amounts[amounts.length - 1]!, { target: { value: '9999' } });
    expect(flat(document.body.textContent)).toContain('9 999');
    fireEvent.click(screen.getByRole('button', { name: "Effacer l'historique" }));
    expect(flat(document.body.textContent)).not.toContain('9 999');
  });
});

/** Every percentage on screen, in the order it is drawn. All of them are ratios. */
const percentages = () => flat(document.body.textContent).match(/[+-]?\d+[,.]\d+ %/g) ?? [];

/**
 * The two buttons, and the property they are built on: a gross and a net lose purchasing
 * power at the same rate, and twelve months of salary vary as one does, so every figure
 * the result states as a percentage is the same in all four combinations.
 *
 * That is the whole risk these tests exist for. Nothing on this screen would go red if
 * the period were applied to the figures coming out of `salaryAgainstPrices` instead of
 * to the history going into it -- the euros would still be right -- but a reader pressing
 * "Annuel" would watch a loss of 7,3 % become something else, and would be right to stop
 * believing the tool.
 */
describe('SalaryInflation : brut ou net, mensuel ou annuel', () => {
  const press = (label: string) => fireEvent.click(screen.getByRole('button', { name: label }));

  it('moves not one percentage, whichever of the four combinations is chosen', () => {
    renderTool();
    const net = percentages();
    expect(net.length).toBeGreaterThan(3);

    press('Brut');
    expect(percentages()).toEqual(net);
    press('Annuel');
    expect(percentages()).toEqual(net);
    press('Net');
    expect(percentages()).toEqual(net);
  });

  it('multiplies the euros by twelve, typed and shown, and nothing else', () => {
    renderTool();
    const amounts = () =>
      screen.getAllByRole('textbox').map((i) => flat((i as HTMLInputElement).value));
    expect(amounts()).toEqual(['2 200', '2 000', '2 200']);

    press('Annuel');
    expect(amounts()).toEqual(['26 400', '24 000', '26 400']);
    expect(flat(document.body.textContent)).toContain('24 000 €');
  });

  it('keeps a month of salary whatever unit it was typed in', () => {
    renderTool();
    press('Annuel');
    const amounts = screen.getAllByRole('textbox');
    fireEvent.change(amounts[amounts.length - 1]!, { target: { value: '30000' } });
    // Pressing the unit takes the focus off the box first, as a pointer or a Tab does.
    fireEvent.blur(amounts[amounts.length - 1]!);
    press('Mensuel');
    const monthly = screen.getAllByRole('textbox', {
      name: /Montant du salaire/,
    }) as HTMLInputElement[];
    expect(flat(monthly[monthly.length - 1]!.value)).toBe('2 500');
  });

  /**
   * And it says none of it on screen. The note that used to sit under the buttons is
   * gone: the property it announced is the one the test above proves by pressing all
   * four combinations, which is where a guarantee belongs, and a reader converting a
   * figure they know was never asking whether the arithmetic survives the conversion.
   */
  it('no longer spends three lines announcing that property', () => {
    renderTool();
    expect(flat(document.body.textContent)).not.toContain('Ces deux choix');
    expect(flat(document.body.textContent)).not.toContain('dans les quatre cas');
  });

  it('names the field and the catch-up figure in the unit that is chosen', () => {
    renderTool();
    expect(screen.getByText("Votre salaire net mensuel aujourd'hui")).toBeTruthy();
    expect(flat(document.body.textContent)).toMatch(/soit [\d ]+ € net par mois\./);

    press('Brut');
    press('Annuel');
    expect(screen.getByText("Votre salaire brut annuel aujourd'hui")).toBeTruthy();
    expect(flat(document.body.textContent)).toMatch(/soit [\d ]+ € brut par an\./);
  });

  /**
   * A link and no carried figure, offered to the one reader it answers: the one who just
   * said they are typing a gross. The calculator next door is in the same menu.
   */
  it('offers the gross-to-net calculator only once a gross is being typed', () => {
    renderTool();
    expect(screen.queryByRole('link', { name: 'Convertir un brut en net' })).toBeNull();

    press('Brut');
    const link = screen.getByRole('link', { name: 'Convertir un brut en net' });
    expect(link.getAttribute('href')).toBe('/outils/salaire-brut-net');
  });
});

/**
 * The history, read as a chronology rather than as a stack of rows: between two salaries,
 * how long the first one lasted and what the change was worth. It is the one reading a
 * timeline gives that a form does not, and it is written in the column the form already
 * fits in.
 */
describe('SalaryInflation : la chronologie des salaires', () => {
  it('says how long a salary lasted and what the change was worth', () => {
    renderTool();
    expect(flat(document.body.textContent)).toContain(
      '3 ans et 9 mois plus tard, +200 € (+10,0 %)',
    );
  });

  it('counts the gap in time and the step in the unit on screen', () => {
    renderTool();
    fireEvent.click(screen.getByRole('button', { name: 'Annuel' }));
    expect(flat(document.body.textContent)).toContain(
      '3 ans et 9 mois plus tard, +2 400 € (+10,0 %)',
    );
  });

  it('marks each typed salary on the axis the chart already carries', () => {
    renderTool();
    expect(document.querySelectorAll('.recharts-reference-dot').length).toBe(2);
  });
});

/**
 * The result column of this card is wrapped whole, so the switch was half on: the note
 * between two typed salaries, which is derived prose and not a field, kept its euros.
 */
describe('SalaryInflation avec le masquage armé', () => {
  it('masks the step between two salaries, and keeps what it is a step of', () => {
    adoptServerPreferences({ amountsHidden: true });
    renderTool();

    expect(amountsOnScreen()).toEqual([]);
    expect(flat(document.body.textContent)).toContain('3 ans et 9 mois plus tard');
    expect(flat(document.body.textContent)).toContain('+10,0 %');
  });
});

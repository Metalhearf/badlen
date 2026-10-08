import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { cleanup, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { installLocalStorage } from '../../test/localStorage';
import { stubElementRect } from '../../test/rect';

installLocalStorage();

const i18n = (await import('../../i18n')).default;
await i18n.changeLanguage('fr');
const { NetSalary } = await import('./NetSalary');

stubElementRect(640, 256);

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const flat = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');

// The result panel ends on a link to another calculator, which needs a router above it.
const render = () =>
  rtlRender(
    <MemoryRouter>
      <NetSalary />
    </MemoryRouter>,
  );

/**
 * The screen, as opposed to the arithmetic.
 *
 * `packages/shared/src/payroll.test.ts` is where the figures are pinned against the
 * Urssaf's own model. What is checked here is what this product promises on top of being
 * right: that a reader it cannot compute for is told so beside the figure instead of
 * being left to assume it is theirs, that a cost nobody has stated is shown unstated
 * instead of being quietly taken as zero, and that the one amount asked in three units
 * stays one amount. The first two are refusals, and a refusal nothing tests is a refusal
 * one careless render removes.
 */
describe('NetSalary : pour qui le chiffre vaut', () => {
  /**
   * The scheme selector is gone and its reason is not: a reader of the public sector or a
   * self-employed reader must not hold their own payslip against this screen and find it
   * wrong with nothing having told them. The sentence sits with the amount, which is what
   * they are looking at, and it names the two readers it is not for.
   */
  it('dit a cote du montant pour qui il vaut, et pour qui il ne vaut pas', () => {
    render();
    const body = flat(document.body.textContent);
    expect(body).toContain('2 374,79 €');
    expect(body).toContain('salarié du secteur privé affilié au régime général');
    expect(body).toContain('Ni la fonction publique, ni les indépendants');
  });

  /** And nothing asks the question any more, in either of the two shapes it had. */
  it('ne demande plus le regime', () => {
    render();
    expect(screen.queryByRole('button', { name: /Votre régime/ })).toBeNull();
    expect(screen.queryByText(/Fonction publique/)).toBeNull();
  });
});

/**
 * One amount, three boxes.
 *
 * The month is the state and the hour and the year are views of it. What is checked is
 * the bridge: the legal week of 35 h is 151.67 h a month, the contractual share enters
 * that bridge once and not twice, and typing into any box moves the other two.
 */
describe('NetSalary : le brut par heure, par mois et par an', () => {
  const box = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Cas particuliers' }));

  it('montre le meme brut dans les trois unites', () => {
    render();
    // 3 000 a month on a full time: 3 000 / 151.6667 = 19.78 an hour, 36 000 a year.
    expect(box(/Brut par heure/).value).toBe('19.78');
    expect(box(/Brut par mois/).value).toBe('3000');
    expect(box(/Brut par an/).value).toBe('36000');
    expect(flat(document.body.textContent)).toContain('151,67 h par mois');
  });

  it('fait suivre les deux autres quand le lecteur tape dans l annuel', () => {
    render();
    fireEvent.change(box(/Brut par an/), { target: { value: '60000' } });
    expect(box(/Brut par mois/).value).toBe('5000');
    expect(box(/Brut par heure/).value).toBe('32.97');
  });

  it('fait suivre les deux autres quand le lecteur tape dans l horaire', () => {
    render();
    fireEvent.change(box(/Brut par heure/), { target: { value: '20' } });
    // 20 x 151.6667 = 3 033.33 a month, and the year follows the month and not the hour.
    expect(box(/Brut par mois/).value).toBe('3033.33');
    expect(box(/Brut par an/).value).toBe('36400');
  });

  /**
   * The whole trap of this field. A half time's hourly rate is an ordinary hourly rate —
   * what is halved is the hours, so the month is halved with them. The contractual share
   * is applied once to the hours; `payrollBreakdown` applies it again, but to the ceiling,
   * which is a different rule on a different quantity.
   */
  it('ne multiplie pas la quotite deux fois sur le montant', () => {
    render();
    open();
    fireEvent.change(screen.getByLabelText(/Quotité de travail/), { target: { value: '50' } });
    expect(flat(document.body.textContent)).toContain('75,83 h par mois');

    // The month the reader typed does not move when the contract does: 3 000 EUR for a
    // half time is simply a higher rate per hour.
    expect(box(/Brut par mois/).value).toBe('3000');
    expect(box(/Brut par heure/).value).toBe('39.56');

    // And an hourly rate typed under a half time makes half the month, not a quarter.
    fireEvent.change(box(/Brut par heure/), { target: { value: '20' } });
    expect(box(/Brut par mois/).value).toBe('1516.67');
  });

  /** The net is read in the same three units as the gross it came from. */
  it('donne le net dans les trois unites aussi', () => {
    render();
    const body = flat(document.body.textContent);
    expect(body).toContain('2 374,79 €');
    expect(body).toContain("de l'heure");
    expect(body).toContain('28 497,48 € sur douze mois');
  });
});

describe('NetSalary : ce qui est inconnu', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Cas particuliers' }));

  it('montre la mutuelle non renseignee plutot qu a zero', () => {
    render();
    const row = screen.getByText('Complémentaire santé (mutuelle)').closest('tr')!;
    expect(flat(row.textContent)).toContain('non renseigné');
    expect(flat(row.textContent)).not.toContain('0,00 €');
    // And the sentence under the result says the net is a net without it.
    expect(flat(document.body.textContent)).toContain(
      'Mutuelle et prévoyance ne sont pas comptées',
    );
  });

  /**
   * Filled in, the unknown goes away and is replaced by the amount — including the part
   * the reader does not pay, which lowers their net through the CSG all the same. The
   * 1.94 EUR below is the whole reason the screen asks for the employer's share.
   */
  it('remplace l inconnu par le montant des que les deux parts sont saisies', () => {
    render();
    open();
    fireEvent.change(screen.getByLabelText(/Mutuelle, part salariale/), {
      target: { value: '20' },
    });
    fireEvent.change(screen.getByLabelText(/Mutuelle, part employeur/), {
      target: { value: '20' },
    });

    const body = flat(document.body.textContent);
    expect(body).not.toContain('Mutuelle et prévoyance ne sont pas comptées');
    expect(body).toContain('1,94 €');
    expect(body).toContain('2 352,85 €');
  });

  /** No withholding rate, no net after tax. Not the gross, not an estimate: nothing. */
  it('n affiche pas de net apres impot tant que le taux n est pas donne', () => {
    render();
    expect(flat(document.body.textContent)).not.toContain('Net à payer après impôt');
    open();
    fireEvent.change(screen.getByLabelText(/Taux de prélèvement à la source/), {
      target: { value: '7.5' },
    });
    expect(flat(document.body.textContent)).toContain('Net à payer après impôt');
  });
});

describe('NetSalary : le bulletin', () => {
  /**
   * The two lines a reform emptied are printed at zero rather than dropped. They left a
   * reader's payslip in 2018 and their silent absence is a question they will ask.
   */
  it('garde les lignes videes en 2018, a zero', () => {
    render();
    for (const label of ['Sécurité sociale, maladie et maternité', 'Assurance chômage']) {
      const row = screen.getAllByText(label).at(-1)!.closest('tr')!;
      expect(flat(row.textContent)).toContain('0,00 €');
    }
  });

  /**
   * A cadre's own two lines, and the one that is easy to miss: the employer's death cover,
   * which the employee never pays and which the CSG is charged on. It is listed apart from
   * the deductions, because adding it in would stop the column summing to the total.
   */
  it('montre ce que l employeur paie et qui entre dans l assiette CSG', () => {
    render();
    expect(screen.queryByText(/Payé par l'employeur/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cadre' }));

    const block = screen.getByText(/Payé par l'employeur/).parentElement!;
    // Tranche A is the salary up to the ceiling, so 1.5 % of 3 000 and not of the 4 005
    // a salary at or over the ceiling would carry.
    expect(
      flat(
        within(block)
          .getByText(/Prévoyance cadre/)
          .closest('p')!.textContent,
      ),
    ).toContain('45,00 €');
    // Still 3 000 EUR of gross, and 5.09 EUR less in the hand than a non-cadre: 4.37 of
    // CSG-CRDS on a cover the reader does not pay, and 0.72 of APEC.
    expect(flat(document.body.textContent)).toContain('2 369,71 €');
  });

  it('additionne ses propres lignes jusqu au total affiche', () => {
    render();
    const rows = [...document.querySelectorAll('tbody tr')]
      .map((tr) => flat(tr.textContent))
      .filter((text) => /€/.test(text));
    const sum = rows.reduce((total, text) => {
      const amount = text.match(/(-?[\d  ]+,\d\d) €$/);
      return total + (amount ? Number(amount[1]!.replace(/[  ]/g, '').replace(',', '.')) : 0);
    }, 0);
    expect(sum.toFixed(2)).toBe('625.21');
    expect(flat(screen.getByText(/Total des cotisations/).closest('tr')!.textContent)).toContain(
      '625,21 €',
    );
  });
});

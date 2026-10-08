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
 * right: that a reader it cannot compute for is told so instead of being handed a number,
 * and that a cost nobody has stated is shown unstated instead of being quietly taken as
 * zero. Both are refusals, and a refusal nothing tests is a refusal one careless render
 * removes.
 */
describe('NetSalary : le refus de calculer', () => {
  const pick = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: /Votre régime/ }));
    fireEvent.click(screen.getByRole('option', { name: label }));
  };

  it('ne montre aucun chiffre a un lecteur de la fonction publique', () => {
    render();
    expect(flat(document.body.textContent)).toContain('2 374,79 €');

    pick('Fonction publique');
    const body = flat(document.body.textContent);
    expect(body).toContain('ne calcule pas un traitement de la fonction publique');
    // Not the amount dimmed or footnoted: no amount at all, anywhere on the panel.
    expect(body).not.toMatch(/\d[\d  ]*,\d\d\s*€/);
  });

  it('ne montre aucun chiffre a un independant', () => {
    render();
    pick('Indépendant, micro-entreprise, libéral');
    const body = flat(document.body.textContent);
    expect(body).toContain("ne calcule pas un revenu d'indépendant");
    expect(body).not.toMatch(/\d[\d  ]*,\d\d\s*€/);
  });

  /**
   * The refusal is structural and not a branch of the rendering: the fields that would
   * produce a figure are not on the screen either, so there is nothing to type into and
   * no half-answer to misread.
   */
  it('retire aussi les champs qui produiraient ce chiffre', () => {
    render();
    expect(screen.getByLabelText(/Salaire brut mensuel/)).toBeTruthy();
    pick('Fonction publique');
    expect(screen.queryByLabelText(/Salaire brut mensuel/)).toBeNull();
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

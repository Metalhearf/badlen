import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import { cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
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
/**
 * What one of the screen's information marks says.
 *
 * `InfoDot` draws its card on hover and on focus and nowhere else, so a sentence folded
 * behind one is in no `textContent` at rest. It is in the mark's own accessible name,
 * which is both where a screen reader finds it and the only reading that proves the mark
 * is reachable at all: a mark with no name would not answer this query.
 */
const behindMark = (name: RegExp) =>
  flat(screen.getByRole('img', { name }).getAttribute('aria-label'));
/** The same, with runs of space collapsed: for an assertion that spans two nodes. */
const said = () => flat(document.body.textContent).replace(/ +/g, ' ');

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
describe('NetSalary: who the figure holds for', () => {
  /**
   * The scheme selector is gone and its reason is not: a reader of the public sector or a
   * self-employed reader must not hold their own payslip against this screen and find it
   * wrong with nothing having told them. The sentence sits with the amount, which is what
   * they are looking at, and it names the two readers it is not for.
   *
   * It is split and not folded, which is the whole of what this test is for. Every other
   * explanation on this screen is behind an information mark; this one is half in print,
   * because the reader it protects is exactly the reader who has no reason to hover — a
   * fonctionnaire does not know this figure is not theirs until something says so. What
   * is in print is who the figure is for; what is behind the mark is the qualification,
   * which only somebody already inside the private sector is checking.
   */
  it('says beside the amount who it holds for, and who it does not', () => {
    render();
    const body = flat(document.body.textContent);
    expect(body).toContain('2 374,79 €');
    // In print, never behind the mark: the reader this protects is the one who does not
    // know they should hover.
    expect(body).toContain('Pour un salarié du secteur privé');
    // The qualification is what the mark carries, and it still names the two readers the
    // figure is not for.
    expect(behindMark(/Régime général/)).toContain(
      'La fonction publique et les indépendants ne sont pas couverts',
    );
  });

  /** And nothing asks the question any more, in either of the two shapes it had. */
  it('no longer asks for the regime', () => {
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
describe('NetSalary: gross per hour, per month and per year', () => {
  const box = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
  // A box out of focus shows its figure the way the page prints one, narrow space included.
  const shown = (label: RegExp) => box(label).value.replace(/\s/g, ' ');
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Cas particuliers' }));

  it('shows the same gross in the three units', () => {
    render();
    // 3 000 a month on a full time: 3 000 / 151.6667 = 19.78 an hour, 36 000 a year.
    expect(shown(/Brut par heure/)).toBe('19,78');
    expect(shown(/Brut par mois/)).toBe('3 000');
    expect(shown(/Brut par an/)).toBe('36 000');
    expect(behindMark(/durée légale/)).toContain('151,67 h par mois');
  });

  it('updates the other two when the reader types the yearly figure', () => {
    render();
    fireEvent.change(box(/Brut par an/), { target: { value: '60000' } });
    expect(shown(/Brut par mois/)).toBe('5 000');
    expect(shown(/Brut par heure/)).toBe('32,97');
  });

  it('updates the other two when the reader types the hourly figure', () => {
    render();
    fireEvent.change(box(/Brut par heure/), { target: { value: '20' } });
    // 20 x 151.6667 = 3 033.33 a month, and the year follows the month and not the hour.
    expect(shown(/Brut par mois/)).toBe('3 033,33');
    expect(shown(/Brut par an/)).toBe('36 400');
  });

  /**
   * The whole trap of this field. A half time's hourly rate is an ordinary hourly rate —
   * what is halved is the hours, so the month is halved with them. The contractual share
   * is applied once to the hours; `payrollBreakdown` applies it again, but to the ceiling,
   * which is a different rule on a different quantity.
   */
  it('does not apply the working time twice to the amount', () => {
    render();
    open();
    fireEvent.change(screen.getByLabelText(/Quotité de travail/), { target: { value: '50' } });
    expect(behindMark(/durée légale/)).toContain('75,83 h par mois');

    // The month the reader typed does not move when the contract does: 3 000 EUR for a
    // half time is simply a higher rate per hour.
    expect(shown(/Brut par mois/)).toBe('3 000');
    expect(shown(/Brut par heure/)).toBe('39,56');

    // And an hourly rate typed under a half time makes half the month, not a quarter.
    fireEvent.change(box(/Brut par heure/), { target: { value: '20' } });
    expect(shown(/Brut par mois/)).toBe('1 516,67');
  });

  /** The net is read in the same three units as the gross it came from. */
  it('gives the net in the three units too', () => {
    render();
    const body = flat(document.body.textContent);
    expect(body).toContain('2 374,79 €');
    expect(body).toContain("de l'heure");
    expect(body).toContain('28 497,48 € sur douze mois');
  });
});

describe('NetSalary: what is unknown', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Cas particuliers' }));

  it('shows the health cover as unstated rather than zero', () => {
    render();
    open();
    const field = screen.getByLabelText(/Mutuelle, part salariale/) as HTMLInputElement;
    expect(field.value).toBe('');
    expect(field.placeholder).toBe('non renseigné');
    // And the sentence under the result says the net is a net without it.
    expect(flat(document.body.textContent)).toContain(
      'La mutuelle et la prévoyance ne sont pas prises en compte',
    );
  });

  /**
   * Filled in, the unknown goes away and is replaced by the amount — including the part
   * the reader does not pay, which lowers their net through the CSG all the same. The
   * 1.94 EUR below is the whole reason the screen asks for the employer's share.
   */
  it('replaces the unknown with the amount once both shares are typed', () => {
    render();
    open();
    fireEvent.change(screen.getByLabelText(/Mutuelle, part salariale/), {
      target: { value: '20' },
    });
    fireEvent.change(screen.getByLabelText(/Mutuelle, part employeur/), {
      target: { value: '20' },
    });

    const body = flat(document.body.textContent);
    expect(body).not.toContain('La mutuelle et la prévoyance ne sont pas prises en compte');
    expect(body).toContain('1,94 €');
    expect(body).toContain('2 352,85 €');
  });

  /** No withholding rate, no net after tax. Not the gross, not an estimate: nothing. */
  it('shows no net after tax until the rate is given', () => {
    render();
    expect(flat(document.body.textContent)).not.toContain('Net à payer après impôt');
    open();
    fireEvent.change(screen.getByLabelText(/Taux de prélèvement à la source/), {
      target: { value: '7.5' },
    });
    expect(flat(document.body.textContent)).toContain('Net à payer après impôt');
  });
});

/**
 * The one sentence the screen keeps, and the table it replaced.
 *
 * The payslip this tool used to print under the two columns was thirteen of the lines a
 * bulletin de paie carries and not all of them: a reader holding their own beside it
 * found lines missing and concluded the figure was wrong, which is the opposite of what a
 * breakdown is for. `packages/shared/src/payroll.test.ts` still pins every one of those
 * lines against the Urssaf's own model — the arithmetic did not move, the rendering did.
 *
 * What is left on screen is the sum, said in words, and these tests are what keeps it
 * saying the four figures it is a sum of.
 */
describe('NetSalary: the sentence that remains', () => {
  it('says the gross, the contributions, the net and the share, in one sentence', () => {
    render();
    expect(said()).toContain(
      'Sur 3 000,00 € brut par mois, 625,21 € partent en cotisations salariales et il ' +
        'vous reste 2 374,79 € net avant impôt, soit 79,2 % du brut. La mutuelle et la ' +
        'prévoyance ne sont pas prises en compte : elles ne figurent dans aucun barème ' +
        'publié, seulement sur votre bulletin de paie.',
    );
  });

  /** And the table itself is gone, along with the thirteen labels it was built of. */
  it('no longer redraws the payslip line by line', () => {
    render();
    // The chart's own table is for screen readers and drawn nowhere.
    expect(document.querySelector(':not(.sr-only) > table')).toBeNull();
    expect(screen.queryByText('CEG tranche 1')).toBeNull();
    expect(screen.queryByText(/Total des cotisations/)).toBeNull();
    expect(screen.queryByText(/Payé par l'employeur/)).toBeNull();
  });

  /**
   * A cadre pays two things a non-cadre does not, and one of them is paid by somebody
   * else: the employer's death cover, which the employee never sees leave their hand and
   * which the CSG is charged on all the same. The table used to list it; the sentence
   * under the status chips says it now, and the net is where it is proved.
   */
  it('lowers the net of an executive, employer-paid provident cover included', () => {
    render();
    expect(behindMark(/retraite complémentaire/)).toContain(
      'la prévoyance de 1,5 % sur la tranche A, payée par ',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cadre' }));
    // Still 3 000 EUR of gross, and 5.09 EUR less in the hand than a non-cadre: 4.37 of
    // CSG-CRDS on a cover the reader does not pay, and 0.72 of APEC.
    expect(said()).toContain('2 369,71 €');
  });
});

/**
 * Everything else on this screen, folded.
 *
 * The explanations were six paragraphs printed under the controls they explain, which is
 * a form a reader has to read rather than fill. They are behind `InfoDot` now, the one
 * information mark the rest of the application explains things with — which means two
 * things have to hold at once and neither is visible at rest: the sentence is no longer
 * in print, and it is still reachable. A sentence folded behind a mark with no accessible
 * name would pass the first half and have been deleted as far as a screen reader, or a
 * keyboard, is concerned.
 */
describe('NetSalary: what is folded behind a mark', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Cas particuliers' }));

  it('no longer leaves the explanations in the open on the page', () => {
    render();
    open();
    const body = said();
    for (const sentence of [
      'heure est comptée sur la durée légale',
      'Depuis 2019 les deux statuts cotisent',
      'Alsace-Moselle, temps partiel, mutuelle',
      'cotisation maladie salariale',
      'Ce taux est imprimé sur votre bulletin',
      'La fonction publique et les indépendants ne sont pas couverts',
    ]) {
      expect(body).not.toContain(sentence);
    }
  });

  it('keeps them behind a named mark reachable by keyboard', () => {
    render();
    open();
    for (const name of [
      /durée légale/,
      /retraite complémentaire/,
      /Alsace-Moselle, temps partiel/,
      /cotisation maladie salariale/,
      /barème par défaut est voté/,
      /Régime général/,
    ]) {
      // `getByRole` fails on its own when no mark carries the name; the tab stop is the
      // other half, a named thing nothing can reach being no better than an unnamed one.
      expect(screen.getByRole('img', { name }).getAttribute('tabindex')).toBe('0');
    }
  });
});

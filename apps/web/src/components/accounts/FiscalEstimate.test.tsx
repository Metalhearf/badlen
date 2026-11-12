import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readerInZone } from '../../test/timeZone';

const { FiscalEstimate } = await import('./FiscalEstimate');
const i18n = (await import('../../i18n')).default;

/**
 * The latent tax, at the scale of the account that decides its rate.
 *
 * What is checked here is what belonging to one account buys: the same gain does not
 * produce the same tax under two envelopes, and the card says which of the four situations
 * this account is in.
 *
 * THE RULE OF THIS FILE, AND OF THE RATES CARD'S BESIDE IT:
 *
 * where a test covers a sentence shown conditionally, it has to render the state in which
 * that sentence would be FALSE if it were served. Checking that it appears where it is
 * true proves nothing: the condition is what is being tested, not the sentence.
 */
beforeAll(async () => {
  await i18n.changeLanguage('fr');
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** A line reduced to what the computation asks of it: its latent gain. */
function line(gainAbs: number | null) {
  return { id: 'h1', gainAbs } as never;
}

/** A fixed instant, so an envelope's maturity is a date and not the clock. */
const NOW = new Date('2026-08-15T12:00:00Z').getTime();

function draw(over: {
  gains?: (number | null)[];
  type?: string;
  openedAt?: string | null;
  /** What the reader corrected on this account. Absent means the ordinary case. */
  rates?: {
    taxSocialPct?: string | null;
    taxIncomePct?: string | null;
    taxMaturedIncomePct?: string | null;
  };
  /** A closed account: read and no longer written. */
  archived?: boolean;
}) {
  const { gains = [10000], type = 'pea', openedAt = null, rates, archived } = over;
  return render(
    <FiscalEstimate
      lines={gains.map(line)}
      type={type}
      openedAt={openedAt}
      rates={rates}
      archived={archived}
      now={NOW}
    />,
  );
}

/**
 * What the card says, whether it is printed or folded behind an information mark: the
 * caveats of this card live in both places and the reader reaches either.
 */
function said(container: HTMLElement) {
  const marks = [...container.querySelectorAll('[aria-label]')]
    .map((el) => el.getAttribute('aria-label') ?? '')
    .join(' ');
  return `${container.textContent ?? ''} ${marks}`.replace(/\s+/g, ' ');
}

describe('the latent tax of an account', () => {
  it('draws nothing when no line of the account shows a gain', () => {
    const { container } = draw({ gains: [null, -400, 0] });
    expect(container.innerHTML).toBe('');
  });

  it('applies the full rate to a PEA that has not reached its threshold', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01', gains: [10000] });

    // Income tax plus social levies, at their full rates.
    expect(said(container)).toContain('3 140,00');
    // At maturity only the social levies are left, and the gap is the argument.
    expect(said(container)).toContain('1 860,00');
    expect(said(container)).toContain('1 280,00');
    expect(said(container)).toContain('Le seuil des 5 ans est atteint le 01 janv. 2029');
  });

  it('keeps to the social levies on a matured PEA, and says so', () => {
    const { container } = draw({ type: 'pea', openedAt: '2018-03-04', gains: [10000] });

    expect(said(container)).toContain('1 860,00');
    // The date of the threshold and the reduced rate are two separate claims, and only the
    // state where the rate really fell earns the second.
    expect(said(container)).toContain(
      "Le seuil des 5 ans est passé. Le taux réduit s'applique déjà : attendre davantage n'apporte plus rien.",
    );
    // Nothing left to wait for: the figure at maturity is today's and the saving a zero, so
    // both tiles go rather than repeat it.
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie si vous attendez');
  });

  it('keeps a life-insurance contract its own social rate and its own threshold', () => {
    const { container } = draw({ type: 'av', openedAt: '2025-06-30', gains: [10000] });

    // The full rates before the threshold.
    expect(said(container)).toContain('3 000,00');
    // And the reduced pair after it: the income tax falls past the allowance, it does not
    // disappear.
    expect(said(container)).toContain('2 470,00');
    expect(said(container)).not.toContain('1 720,00');
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
  });

  /**
   * The ordinary case is a default and not a rule: three nullable columns on the account
   * replace it and nothing else. A household whose allowance covers the whole gain puts the
   * income tax at zero and keeps its social levies.
   */
  it('applies the rates the reader corrected on that account', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      gains: [10000],
      rates: { taxMaturedIncomePct: '0' },
    });

    // Matured: the social levies and nothing else.
    expect(said(container)).toContain('1 720,00');
    expect(said(container)).toContain('Le seuil des 8 ans est passé');
  });

  /**
   * A threshold is a lever only if the rate past it is really lower, and nothing guarantees
   * that once the three rates are settable. The case the law names: past a certain level of
   * premiums, the income tax of a matured contract stays where it was, so the threshold buys
   * nothing. The card must stop drawing a saving of zero in green under a sentence about
   * what patience is worth.
   */
  it('draws no saving when the rate past the threshold is no lower', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2025-06-30',
      gains: [10000],
      rates: { taxMaturedIncomePct: '12.8' },
    });

    // The full rate, once.
    expect(said(container)).toContain('3 000,00');
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie si vous attendez');
    expect(said(container)).toContain("le taux après le seuil n'est pas plus bas");
    // But the date of the threshold stays written: it is the day this contract's annual
    // allowance opens, whatever the rate on the other side.
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
    expect(said(container)).not.toContain('ne change rien à cet impôt');
    // And no allowance caveat: the two tiles past the threshold are not drawn, and the
    // figure left is today's, at the full rate.
    expect(said(container)).not.toContain('abattement');
  });

  it('promises nothing either when the rate past the threshold is higher', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2025-06-30',
      gains: [10000],
      rates: { taxMaturedIncomePct: '30' },
    });

    // The figure past the threshold would be the higher one, and the difference a negative
    // "saving" drawn in green. Neither belongs here.
    expect(said(container)).not.toContain('4 720,00');
    expect(said(container)).not.toContain('1 720,00');
    expect(said(container)).toContain("le taux après le seuil n'est pas plus bas");
    expect(said(container)).toContain('Le seuil des 8 ans est atteint le 30 juin 2033');
  });

  /**
   * The same finding once the threshold is passed: "the reduced rate already applies"
   * assumes a reduced rate, and two equal rates are not one.
   */
  it('speaks of no reduced rate on a matured account whose rate did not fall', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      gains: [10000],
      rates: { taxMaturedIncomePct: '12.8' },
    });

    expect(said(container)).toContain('3 000,00');
    // The threshold is dated as on any matured contract, and the sentence that follows says
    // the one thing that was checked: the rate past it is no lower.
    expect(said(container)).toContain('Le seuil des 8 ans est passé.');
    expect(said(container)).toContain("le taux après le seuil n'est pas plus bas");
    // And above all: no promise of a reduced rate, in any form.
    expect(said(container)).not.toContain('taux réduit');
  });

  it('says the same thing in English on a matured account whose rate did not fall', async () => {
    await i18n.changeLanguage('en');
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      gains: [10000],
      rates: { taxMaturedIncomePct: '12.8' },
    });

    expect(said(container)).toContain('The 8-year threshold is behind you.');
    expect(said(container)).toContain('the rate past the threshold is no lower');
    expect(said(container)).not.toContain('reduced rate');
  });

  it('touches only what the reader corrected', () => {
    const { container } = draw({
      type: 'cto',
      gains: [10000],
      rates: { taxSocialPct: '10', taxIncomePct: null, taxMaturedIncomePct: null },
    });

    // A corrected social rate, with the ordinary income tax left as it was.
    expect(said(container)).toContain('2 280,00');
  });

  /**
   * The card says what it rests on. An estimate that applies a table in silence asks to be
   * trusted; this one names its rates and says they are settable.
   */
  it('writes its assumption under the figures', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    expect(said(container)).toContain('Hypothèse : 31,4 % sur toute la plus-value.');
    // The rates card is on the account's Réglages tab, with everything else that is set
    // there, so the sentence names that tab rather than the foot of this one.
    expect(said(container)).toContain("Ces taux se règlent sur l'onglet Réglages");
    // And not a word about an allowance: a PEA carries none, and announcing a lighter bill
    // would invent a relief this reader does not have.
    expect(said(container)).not.toContain('abattement');
  });

  /**
   * The allowance caveat qualifies a FIGURE and not an account: it is owed wherever the card
   * shows an amount computed at the rate past the threshold. On a matured contract there is
   * one figure left, today's, so that is the one it qualifies, once.
   */
  it('serves the allowance caveat to a matured contract that still bears income tax', () => {
    const { container } = draw({ type: 'av', openedAt: '2015-01-01' });

    expect(said(container)).toContain("Aucun abattement n'en est déduit");
    // And not the sentence about the figures past the threshold: the tiles it names are not
    // drawn here, and qualifying an absent amount would say nothing.
    expect(said(container)).not.toContain('du montant à maturité');
    expect(said(container).match(/Aucun abattement/g)?.length).toBe(1);
  });

  /**
   * On a contract that has not reached its threshold, the caveat qualifies a different
   * figure.
   *
   * The allowance only opens at the threshold, so today's figure must promise nothing. The
   * other two tiles are by construction amounts from PAST it, computed without the
   * allowance, so without a caveat the card overstates the future tax and understates the
   * saving, which weakens the very argument those tiles exist to carry.
   *
   * And the caveat qualifies, it does not promise: the annual allowance is counted across
   * every contract of the household, which this application does not know. A reader whose
   * household already used it will pay exactly what is shown, so the sentence says the
   * figure may be lower rather than announcing the relief as settled.
   */
  it('holds the allowance back on the figures past the threshold of a young contract', () => {
    const { container } = draw({ type: 'av', openedAt: '2025-06-30' });

    expect(said(container)).toContain('Hypothèse : 30,0 % sur toute la plus-value');
    expect(said(container)).toContain('2 470,00');
    expect(said(container)).toContain('530,00');
    // The matured contract's caveat, the one qualifying today's figure, has no business
    // here: nothing is lower today.
    expect(said(container)).not.toContain("Aucun abattement n'en est déduit");
    // The one about the figures past the threshold is owed.
    expect(said(container)).toContain("Aucun abattement n'est déduit");
    // And it is put conditionally: the relief depends on what allowance the household has
    // left, which this application does not know.
    expect(said(container)).toContain("il peut être plus bas s'il vous en reste un");
    expect(said(container)).not.toContain("l'impôt sera plus bas");
    // And only one of the two: a figure qualified twice is the duplicate again.
    expect(said(container).match(/Aucun abattement/g)?.length).toBe(1);
  });

  /**
   * And on a matured contract whose reader stated no income tax at all, the allowance names
   * nothing: it bears on the income tax and not on the social levies, which are owed on the
   * whole of the gain.
   */
  it('promises no allowance when the stated income tax is nil', () => {
    const { container } = draw({
      type: 'av',
      openedAt: '2015-01-01',
      rates: { taxMaturedIncomePct: '0' },
    });

    expect(said(container)).toContain('1 720,00');
    expect(said(container)).not.toContain('abattement');
  });

  /** None of the three other envelopes carries an allowance, at any age. */
  it('keeps the allowance to the account that carries one', () => {
    const flat = draw({ type: 'cto' });
    expect(said(flat.container)).toContain('Hypothèse : 31,4 % sur toute la plus-value');
    expect(said(flat.container)).not.toContain('abattement');
    cleanup();

    const plan = draw({ type: 'pea', openedAt: '2015-01-01' });
    expect(said(plan.container)).not.toContain('abattement');
    cleanup();

    const wallet = draw({ type: 'crypto_wallet' });
    expect(said(wallet.container)).not.toContain('abattement');
  });

  /**
   * An archived account is read and no longer written, so the rates card below it shows no
   * button and the assumption line must not send the reader there.
   *
   * What is left is what is true of a closed account as of an open one: the rate applied and
   * the base it is applied to.
   */
  it('promises no unreachable setting on an archived account', () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01', archived: true });

    expect(said(container)).toContain('Hypothèse : 31,4 % sur toute la plus-value.');
    expect(said(container)).not.toContain('Ces taux se règlent sur ce compte');
  });

  /**
   * The other gesture this card offered, which does not exist: a sheet to state the date in.
   * The card is only drawn inside an account that holds lines, and there `AccountContents`
   * draws no sheet. The finding, why the threshold is not dated, stays written, and the
   * invitation goes, in both states.
   */
  it('points at no card that does not exist', () => {
    const open = draw({ type: 'pea', openedAt: null });
    expect(said(open.container)).toContain("Date d'ouverture inconnue");
    expect(said(open.container)).not.toContain('Renseignez-la');
    expect(said(open.container)).not.toContain('fiche de ce compte');
    cleanup();

    const closed = draw({ type: 'pea', openedAt: null, archived: true });
    expect(said(closed.container)).toContain("Date d'ouverture inconnue");
    expect(said(closed.container)).not.toContain('Renseignez-la');
  });

  it('offers no maturity on an account that has none', () => {
    const { container } = draw({ type: 'cto', gains: [10000] });

    expect(said(container)).toContain('3 140,00');
    // Neither a second tile nor a third: the same figure repeated and a zero as a lever.
    expect(said(container)).not.toContain('À maturité');
    expect(said(container)).not.toContain('Économie si vous attendez');
    expect(said(container)).toContain("Cette enveloppe n'a aucun seuil de durée");
  });

  it('says the opening date is missing rather than dating the threshold at random', () => {
    const { container } = draw({ type: 'pea', openedAt: null, gains: [10000] });

    // The full rate applies, which is the cautious figure, and the reason is said.
    expect(said(container)).toContain('3 140,00');
    expect(said(container)).toContain("Date d'ouverture inconnue");
  });

  it('counts only the positive gains of the account', () => {
    const { container } = draw({ type: 'cto', gains: [10000, -50000, null] });

    // A loss does not refund the tax of another line in this estimate.
    expect(said(container)).toContain('3 140,00');
  });

  /**
   * The rates behind today's figure are written once, and in the open.
   *
   * Carried both behind the first tile's mark and in the assumption line, they were the same
   * values served twice. The visible line is what stays, because a reader who never opens a
   * tooltip still has to be told at what rate and on what base the amount was computed. The
   * second tile's mark explains a DIFFERENT figure, the rate past the threshold, which
   * nothing else cites, and stays in place.
   */
  it("writes the rates behind today's figure only once", () => {
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    // The visible line says the three rates and the base, with nothing to open: that is the
    // one that stays.
    expect(screen.getByText(/Hypothèse : 31,4 % sur toute la plus-value/)).toBeTruthy();
    // And the second copy of the same figures is gone, text and mark alike.
    expect(said(container)).not.toContain('Estimation simplifiée sur les plus-values latentes');
    expect(screen.queryByRole('img', { name: /Estimation simplifiée/ })).toBeNull();
    // No mark on today's tile, whose figure is explained by the line
    // visible.
    const today = screen.getByText("En cas de vente aujourd'hui");
    expect(today.parentElement?.querySelector('[role="img"]')).toBeNull();
    // The maturity tile's mark stays: it explains another figure, the rate past the
    // threshold, which nothing else on the card cites.
    expect(screen.getByRole('img', { name: /passé le seuil des 5 ans/ })).toBeTruthy();
  });

  it('says the same thing in English', async () => {
    await i18n.changeLanguage('en');
    const { container } = draw({ type: 'pea', openedAt: '2024-01-01' });

    expect(said(container)).toContain('Tax (estimate)');
    expect(said(container)).toContain('At maturity (5 years)');
    expect(said(container)).toContain('The 5-year threshold is reached on');
  });
});

describe('the threshold of an envelope read west of Greenwich', () => {
  readerInZone('America/Martinique');

  // Opened on 1 March 2024, the evening of 29 February there: five local years on, that day
  // does not exist and the threshold slipped to 2 March.
  it('falls on the day the server dates it', () => {
    const before = draw({ type: 'pea', openedAt: '2024-03-01', gains: [10000] });
    expect(said(before.container)).toContain('Le seuil des 5 ans est atteint le 01 mars 2029');
    cleanup();

    const { container } = render(
      <FiscalEstimate
        lines={[line(10000)]}
        type="pea"
        openedAt="2024-03-01"
        now={Date.parse('2029-03-01T12:00:00Z')}
      />,
    );
    expect(said(container)).toContain('Le seuil des 5 ans est passé.');
  });
});

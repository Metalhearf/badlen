import { afterEach, beforeAll, beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import {
  aggregatePricing,
  PriceFreshnessMark,
  PriceFreshnessNote,
  priceAgeDays,
  PRICE_STALE_AFTER_DAYS,
  PRICE_STALE_AFTER_DAYS_DEFAULT,
  SeriesGapNote,
  staleAfterDays,
  stalestQuote,
} from './PriceFreshness';

// A fixed "today" so an age is asserted rather than observed.
const TODAY = new Date('2026-08-01T10:00:00.000Z');

describe('PriceFreshnessNote', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('reste muet quand tout est cote et frais', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-07-31' }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('ne crie pas pour un cours de vendredi lu le lundi', () => {
    // 2026-07-29 is three days back: a normal market close, not a fault. A note
    // here would be a permanent one, and a permanent note stops being read.
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-07-29' }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('dit combien de lignes manquent au total', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 2, asOf: '2026-07-31' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 lignes sans cours connu');
    expect(note.textContent).toContain('ne sont pas comptées dans ce total');
  });

  it('accorde la phrase au singulier', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 1, asOf: '2026-07-31' }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain("1 ligne sans cours connu n'est pas");
  });

  it('date le plus ancien cours retenu quand il a vieilli', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 0, asOf: '2026-03-02' }}
      />,
    );
    const note = screen.getByRole('status');
    // The reader's own date format (default: locale), not an ISO string.
    expect(note.textContent).toContain('02 mars 2026');
    expect(note.textContent).toContain('152 jours');
  });

  it('cumule les deux faits en une seule phrase', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 1, asOf: '2026-03-02' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 ligne sans cours connu');
    expect(note.textContent).toContain('02 mars 2026');
  });

  it('rien a dire tant que la reponse n est pas la', () => {
    render(<PriceFreshnessNote pricing={undefined} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('nomme la devise quand la ligne manquante est cotee ailleurs', () => {
    // "Sans cours" alone sends the reader back to the refresh button forever: the
    // quote exists, and no refresh will ever make it readable here.
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 3,
          unpricedHoldings: 1,
          asOf: '2026-07-31',
          foreignCurrency: ['USD'],
        }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 ligne sans cours connu');
    expect(note.textContent).toContain('1 ligne cotée en USD');
    expect(note.textContent).toContain("aucune conversion de devise n'est faite ici");
  });

  it('enumere les devises et accorde au pluriel', () => {
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 0,
          unpricedHoldings: 3,
          asOf: null,
          foreignCurrency: ['GBp', 'USD'],
        }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain('2 lignes cotées en GBp, USD');
  });

  it('ne dit rien de la devise quand aucune ligne n est cotee ailleurs', () => {
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 3,
          unpricedHoldings: 1,
          asOf: '2026-07-31',
          foreignCurrency: [],
        }}
      />,
    );
    expect(screen.getByRole('status').textContent).not.toContain('conversion');
  });
});

describe('priceAgeDays', () => {
  it('compte des jours entiers, sans se laisser decaler par l heure', () => {
    expect(priceAgeDays('2026-08-01', TODAY)).toBe(0);
    expect(priceAgeDays('2026-07-31', TODAY)).toBe(1);
    expect(priceAgeDays('2026-07-27', TODAY)).toBe(5);
  });

  it('ne rend jamais un age negatif pour un cours date de demain', () => {
    expect(priceAgeDays('2026-08-02', TODAY)).toBe(0);
  });

  it('le seuil des titres laisse passer un long week-end', () => {
    // Four days would fire every Tuesday after a Monday bank holiday, and a
    // caveat that fires for nothing is one the reader stops seeing.
    expect(PRICE_STALE_AFTER_DAYS.etf).toBeGreaterThan(4);
    expect(PRICE_STALE_AFTER_DAYS.stock).toBeGreaterThan(4);
  });

  it('la crypto est tenue plus court que les titres, et le fonds plus long', () => {
    // The whole point of the table: a coin quotes around the clock, a fund
    // publishes one net asset value per business day and often a day late.
    expect(PRICE_STALE_AFTER_DAYS.crypto).toBeLessThan(PRICE_STALE_AFTER_DAYS.etf);
    expect(PRICE_STALE_AFTER_DAYS.fund).toBeGreaterThan(PRICE_STALE_AFTER_DAYS.etf);
  });

  it('une classe inconnue retombe sur le seuil par defaut', () => {
    expect(staleAfterDays('crypto')).toBe(PRICE_STALE_AFTER_DAYS.crypto);
    expect(staleAfterDays('scpi')).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
    expect(staleAfterDays(null)).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
    expect(staleAfterDays(undefined)).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
    expect(staleAfterDays('')).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
  });
});

describe('aggregatePricing', () => {
  it('retient le cours le plus ancien et non le plus recent', () => {
    // A portfolio refreshed this morning except for one line stuck in March is a
    // portfolio whose total is, in part, from March. Taking the newest date would
    // make the whole table claim a freshness one of its rows does not have.
    expect(
      aggregatePricing([
        { priceAsOf: '2026-07-31', unpricedHoldings: 0, pricedHoldings: 3 },
        { priceAsOf: '2026-03-02', unpricedHoldings: 0, pricedHoldings: 1 },
      ]),
    ).toEqual({
      pricedHoldings: 4,
      unpricedHoldings: 0,
      asOf: '2026-03-02',
      asOfByKind: {},
      foreignCurrency: [],
    });
  });

  it('additionne les lignes cotees et celles qui ne le sont pas', () => {
    expect(
      aggregatePricing([
        { priceAsOf: '2026-07-31', unpricedHoldings: 2, pricedHoldings: 3 },
        { priceAsOf: null, unpricedHoldings: 1, pricedHoldings: 0 },
      ]),
    ).toEqual({
      pricedHoldings: 3,
      unpricedHoldings: 3,
      asOf: '2026-07-31',
      asOfByKind: {},
      foreignCurrency: [],
    });
  });

  it('rend une date nulle quand aucune ligne n est cotee', () => {
    expect(aggregatePricing([{ priceAsOf: null, unpricedHoldings: 1, pricedHoldings: 0 }])).toEqual(
      {
        pricedHoldings: 0,
        unpricedHoldings: 1,
        asOf: null,
        asOfByKind: {},
        foreignCurrency: [],
      },
    );
  });

  it('reunit les devises des comptes sans les repeter, et les trie', () => {
    expect(
      aggregatePricing([
        { priceAsOf: null, unpricedHoldings: 2, pricedHoldings: 0, foreignCurrency: ['USD'] },
        {
          priceAsOf: null,
          unpricedHoldings: 1,
          pricedHoldings: 0,
          foreignCurrency: ['GBp', 'USD'],
        },
        { priceAsOf: null, unpricedHoldings: 1, pricedHoldings: 0 },
      ]).foreignCurrency,
    ).toEqual(['GBp', 'USD']);
  });

  it('n invente rien sur une liste vide', () => {
    expect(aggregatePricing([])).toEqual({
      pricedHoldings: 0,
      unpricedHoldings: 0,
      asOf: null,
      asOfByKind: {},
      foreignCurrency: [],
    });
  });
});

describe('PriceFreshnessMark', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('reste muet a cote d une valeur complete et fraiche', () => {
    const { container } = render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 0, asOf: '2026-07-31' }}
      />,
    );
    expect(container.textContent).toBe('');
  });

  it('marque une valeur a laquelle il manque une ligne', () => {
    const { container } = render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 1, asOf: '2026-07-31' }}
      />,
    );
    // The sentence is in the flow for whoever hears the page, the asterisk is for
    // whoever sees it, and neither is a colour: red is only the asterisk's voice.
    const said = screen.getByText('Valeur incomplète : 1 ligne sans cours connu.');
    expect(said.className).toContain('sr-only');
    const mark = said.parentElement!;
    expect(mark.querySelector('[aria-hidden="true"]')!.textContent).toBe('*');
    expect(mark.className).toContain('text-negative');
    expect(mark.getAttribute('title')).toBe('Valeur incomplète : 1 ligne sans cours connu.');
    expect(container.querySelector('[aria-label]')).toBeNull();
  });

  it('accorde le pluriel de la valeur incomplete', () => {
    render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 3, asOf: '2026-07-31' }}
      />,
    );
    expect(screen.getByText('Valeur incomplète : 3 lignes sans cours connu.')).toBeTruthy();
  });

  it('porte la date quand le cours a vieilli, en encre douce', () => {
    render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 0, asOf: '2026-03-02' }}
      />,
    );
    const mark = screen.getByText('Cours du 02 mars 2026').parentElement!;
    expect(mark.querySelector('[aria-hidden="true"]')!.textContent).toBe('(02 mars 2026)');
    expect(mark.className).toContain('text-ink-faint');
  });

  it('la ligne manquante l emporte sur la date, une seule voix a la fois', () => {
    render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 1, asOf: '2026-03-02' }}
      />,
    );
    expect(screen.getByText('Valeur incomplète : 1 ligne sans cours connu.')).toBeTruthy();
    expect(screen.queryByText('Cours du 02 mars 2026')).toBeNull();
  });

  it('ne crie pas pour un cours de vendredi lu le lundi', () => {
    const { container } = render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 0, asOf: '2026-07-29' }}
      />,
    );
    expect(container.textContent).toBe('');
  });

  it('rien a dire tant que la reponse n est pas la', () => {
    const { container } = render(<PriceFreshnessMark pricing={undefined} />);
    expect(container.textContent).toBe('');
  });
});

describe('PriceFreshnessNote en anglais', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('en');
  });
  afterAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('dit la meme chose dans l autre langue', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 2, asOf: '2026-03-02' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 lines have no known price');
    expect(note.textContent).toContain('152 days ago');
  });

  it('nomme la devise dans l autre langue aussi', () => {
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 3,
          unpricedHoldings: 1,
          asOf: '2026-07-31',
          foreignCurrency: ['USD'],
        }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 line quoted in USD');
    expect(note.textContent).toContain('no currency conversion happens here');
  });
});

describe('SeriesGapNote', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  afterEach(cleanup);

  it('reste muet quand aucun point dessine n est incomplet', () => {
    render(<SeriesGapNote gap={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('dit combien de points ont ete releves sans cours, et sur quelle plage', () => {
    render(
      <SeriesGapNote
        gap={{ incompletePoints: 3, firstDate: '2026-03-02', lastDate: '2026-03-06' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('3 points de cette courbe');
    expect(note.textContent).toContain('02 mars 2026');
    expect(note.textContent).toContain('06 mars 2026');
    // The point of the sentence: the reader must not read the trough as a loss.
    expect(note.textContent).toContain("peut n'avoir jamais eu lieu");
  });

  it('accorde la phrase au singulier et ne nomme alors qu une date', () => {
    render(
      <SeriesGapNote
        gap={{ incompletePoints: 1, firstDate: '2026-03-02', lastDate: '2026-03-02' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 point de cette courbe a été relevé le 02 mars 2026');
    // The plural form names a stretch; the singular one must not read "from X to X".
    expect(note.textContent).not.toContain('au 02 mars 2026');
  });

  it('parle la langue du lecteur', async () => {
    await i18n.changeLanguage('en');
    render(
      <SeriesGapNote
        gap={{ incompletePoints: 2, firstDate: '2026-03-02', lastDate: '2026-03-03' }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain(
      '2 points on this curve were recorded while at least one line had no price',
    );
    await i18n.changeLanguage('fr');
  });
});

/**
 * The judgement itself, kept on this side on purpose: the API reports one date
 * per asset kind and never says "this is old". These tests hold the rule that
 * turns those dates into at most one sentence, and hold it against a fixed
 * "today" so the ages asserted are exact and not plausible.
 */
describe('stalestQuote', () => {
  const base = { pricedHoldings: 2, unpricedHoldings: 0, asOf: null as string | null };

  it('signale une crypto de trois jours, que le seuil unique laissait passer', () => {
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-29', asOfByKind: { crypto: '2026-07-29' } },
      TODAY,
    );
    expect(stale).toEqual({ kind: 'crypto', date: '2026-07-29', ageDays: 3, threshold: 2 });
  });

  it('se tait sur un fonds de six jours, que le seuil unique faisait crier', () => {
    expect(
      stalestQuote({ ...base, asOf: '2026-07-26', asOfByKind: { fund: '2026-07-26' } }, TODAY),
    ).toBeNull();
  });

  it('ignore la classe la plus ancienne quand elle suit sa propre cadence', () => {
    // The fund is the older date (6 days vs 3) and the coin is the fault (1 day
    // late against its 2, where the fund is 2 days early against its 8). Naming
    // the oldest would point the reader at the line that is behaving.
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-26', asOfByKind: { fund: '2026-07-26', crypto: '2026-07-29' } },
      TODAY,
    );
    expect(stale?.kind).toBe('crypto');
    expect(stale?.date).toBe('2026-07-29');
  });

  it('entre deux classes en retard, nomme la plus en retard et non la plus ancienne', () => {
    // Both are overdue, so both are candidates and the ranking is what decides.
    // The ETF is the older date (7 days) but only 2 days past its 5; the coin is
    // 5 days old and 3 days past its 2. The reader must be sent to the coin.
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-25', asOfByKind: { etf: '2026-07-25', crypto: '2026-07-27' } },
      TODAY,
    );
    expect(stale).toEqual({ kind: 'crypto', date: '2026-07-27', ageDays: 5, threshold: 2 });
  });

  it('a egalite de retard, retient la date la plus ancienne', () => {
    // etf 6 days against 5, fund 9 days against 8: both one day late. Without a
    // tie-break the sentence would flip between the two from one render to the next.
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-23', asOfByKind: { etf: '2026-07-26', fund: '2026-07-23' } },
      TODAY,
    );
    expect(stale?.kind).toBe('fund');
  });

  it('sans ventilation, juge la date unique au seuil par defaut', () => {
    // An aggregate rolled up from account rows, or a response from a build that
    // predates the breakdown: it must keep behaving exactly as it used to.
    expect(stalestQuote({ ...base, asOf: '2026-07-29' }, TODAY)).toBeNull();
    expect(stalestQuote({ ...base, asOf: '2026-07-27' }, TODAY)).toEqual({
      kind: null,
      date: '2026-07-27',
      ageDays: 5,
      threshold: PRICE_STALE_AFTER_DAYS_DEFAULT,
    });
  });

  it('une ventilation vide ne retombe pas sur la date unique', () => {
    // Empty means "nothing is priced", and `asOf` is then null anyway; an empty
    // object must not be read as "no breakdown came".
    expect(stalestQuote({ ...base, asOf: null, asOfByKind: {} }, TODAY)).toBeNull();
  });

  it('se tait quand rien n est cote du tout', () => {
    expect(stalestQuote({ ...base, asOf: null }, TODAY)).toBeNull();
  });
});

describe('PriceFreshnessNote: la phrase nomme la classe en retard', () => {
  beforeAll(async () => {
    await i18n.changeLanguage('fr');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('dit quelle classe et quel seuil, pour une regle qui ne se devine pas', () => {
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 2,
          unpricedHoldings: 0,
          asOf: '2026-07-29',
          asOfByKind: { crypto: '2026-07-29' },
        }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('Crypto');
    expect(note.textContent).toContain('29 juil. 2026');
    expect(note.textContent).toContain('3 jours');
    expect(note.textContent).toContain('2 jours admis');
  });

  it('reste muet sur un fonds qui suit sa cadence normale', () => {
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 2,
          unpricedHoldings: 0,
          asOf: '2026-07-26',
          asOfByKind: { fund: '2026-07-26' },
        }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('parle la langue du lecteur', async () => {
    await i18n.changeLanguage('en');
    render(
      <PriceFreshnessNote
        pricing={{
          pricedHoldings: 2,
          unpricedHoldings: 0,
          asOf: '2026-07-29',
          asOfByKind: { crypto: '2026-07-29' },
        }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('The overdue price (Crypto)');
    expect(note.textContent).toContain('3 days ago');
    await i18n.changeLanguage('fr');
  });
});

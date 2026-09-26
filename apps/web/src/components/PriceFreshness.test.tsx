import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import {
  aggregatePricing,
  PriceFreshnessMark,
  PriceFreshnessNote,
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

  it('stays quiet when everything is quoted and current', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-07-31' }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('does not cry out over a Friday price read on a Monday', () => {
    // 2026-07-29 is three days back: a normal market close, not a fault. A note
    // here would be a permanent one, and a permanent note stops being read.
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 4, unpricedHoldings: 0, asOf: '2026-07-29' }}
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says how many lines are missing in all', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 2, asOf: '2026-07-31' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 lignes sans cours connu');
    expect(note.textContent).toContain('ne sont pas comptées dans ce total');
  });

  it('agrees the sentence in the singular', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 1, asOf: '2026-07-31' }}
      />,
    );
    expect(screen.getByRole('status').textContent).toContain("1 ligne sans cours connu n'est pas");
  });

  it('dates the oldest price it kept once that price has aged', () => {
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

  it('gathers both facts into one sentence', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 1, asOf: '2026-03-02' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('1 ligne sans cours connu');
    expect(note.textContent).toContain('02 mars 2026');
  });

  it('has nothing to say while the answer is not in', () => {
    render(<PriceFreshnessNote pricing={undefined} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names the currency when the missing line is quoted in another one', () => {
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

  it('lists the currencies and agrees in the plural', () => {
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

  it('says nothing about a currency when no line is quoted in another one', () => {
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

describe('the freshness thresholds', () => {
  it('lets a long weekend pass on the threshold for shares', () => {
    // Four days would fire every Tuesday after a Monday bank holiday, and a
    // caveat that fires for nothing is one the reader stops seeing.
    expect(PRICE_STALE_AFTER_DAYS.etf).toBeGreaterThan(4);
    expect(PRICE_STALE_AFTER_DAYS.stock).toBeGreaterThan(4);
  });

  it('holds crypto to less than shares, and a fund to more', () => {
    // The whole point of the table: a coin quotes around the clock, a fund
    // publishes one net asset value per business day and often a day late.
    expect(PRICE_STALE_AFTER_DAYS.crypto).toBeLessThan(PRICE_STALE_AFTER_DAYS.etf);
    expect(PRICE_STALE_AFTER_DAYS.fund).toBeGreaterThan(PRICE_STALE_AFTER_DAYS.etf);
  });

  it('falls back to the default threshold for an unknown class', () => {
    expect(staleAfterDays('crypto')).toBe(PRICE_STALE_AFTER_DAYS.crypto);
    expect(staleAfterDays('scpi')).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
    expect(staleAfterDays(null)).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
    expect(staleAfterDays(undefined)).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
    expect(staleAfterDays('')).toBe(PRICE_STALE_AFTER_DAYS_DEFAULT);
  });
});

describe('aggregatePricing', () => {
  it('keeps the oldest price and not the newest', () => {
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

  it('sums the quoted lines and the unquoted ones', () => {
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

  it('answers a null date when no line is quoted at all', () => {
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

  it('gathers the currencies of the accounts without repeating them, and sorts them', () => {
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

  it('invents nothing on an empty list', () => {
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

  it('stays quiet beside a value that is complete and current', () => {
    const { container } = render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 0, asOf: '2026-07-31' }}
      />,
    );
    expect(container.textContent).toBe('');
  });

  it('marks a value that is missing a line', () => {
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

  it('agrees in the plural for the incomplete value', () => {
    render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 3, asOf: '2026-07-31' }}
      />,
    );
    expect(screen.getByText('Valeur incomplète : 3 lignes sans cours connu.')).toBeTruthy();
  });

  it('carries the date in the quiet ink once the price has aged', () => {
    render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 0, asOf: '2026-03-02' }}
      />,
    );
    const mark = screen.getByText('Cours du 02 mars 2026').parentElement!;
    expect(mark.querySelector('[aria-hidden="true"]')!.textContent).toBe('(02 mars 2026)');
    expect(mark.className).toContain('text-ink-faint');
  });

  it('lets the missing line win over the date, one voice at a time', () => {
    render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 1, asOf: '2026-03-02' }}
      />,
    );
    expect(screen.getByText('Valeur incomplète : 1 ligne sans cours connu.')).toBeTruthy();
    expect(screen.queryByText('Cours du 02 mars 2026')).toBeNull();
  });

  it('does not cry out over a Friday price read on a Monday', () => {
    const { container } = render(
      <PriceFreshnessMark
        pricing={{ pricedHoldings: 2, unpricedHoldings: 0, asOf: '2026-07-29' }}
      />,
    );
    expect(container.textContent).toBe('');
  });

  it('has nothing to say while the answer is not in', () => {
    const { container } = render(<PriceFreshnessMark pricing={undefined} />);
    expect(container.textContent).toBe('');
  });
});

describe('PriceFreshnessNote in English', () => {
  // Per test rather than once for the block: the language is put back to French after
  // every test, so that it is the one thing a file cannot leave behind.
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
  });
  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it('says the same thing in the other language', () => {
    render(
      <PriceFreshnessNote
        pricing={{ pricedHoldings: 3, unpricedHoldings: 2, asOf: '2026-03-02' }}
      />,
    );
    const note = screen.getByRole('status');
    expect(note.textContent).toContain('2 lines have no known price');
    expect(note.textContent).toContain('152 days ago');
  });

  it('names the currency in the other language too', () => {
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

  it('stays quiet when no drawn point is incomplete', () => {
    render(<SeriesGapNote gap={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says how many points were taken with no price, and over what span', () => {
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

  it('agrees the sentence in the singular and names only one date', () => {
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

  it("speaks the reader's language", async () => {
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

  it('flags a three-day-old coin, which a single threshold let through', () => {
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-29', asOfByKind: { crypto: '2026-07-29' } },
      TODAY,
    );
    expect(stale).toEqual({ kind: 'crypto', date: '2026-07-29', ageDays: 3, threshold: 2 });
  });

  it('stays quiet about a six-day-old fund, which a single threshold cried out over', () => {
    expect(
      stalestQuote({ ...base, asOf: '2026-07-26', asOfByKind: { fund: '2026-07-26' } }, TODAY),
    ).toBeNull();
  });

  it('ignores the oldest class when it is following its own cadence', () => {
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

  it('names the latest of two late classes, and not the oldest', () => {
    // Both are overdue, so both are candidates and the ranking is what decides.
    // The ETF is the older date (7 days) but only 2 days past its 5; the coin is
    // 5 days old and 3 days past its 2. The reader must be sent to the coin.
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-25', asOfByKind: { etf: '2026-07-25', crypto: '2026-07-27' } },
      TODAY,
    );
    expect(stale).toEqual({ kind: 'crypto', date: '2026-07-27', ageDays: 5, threshold: 2 });
  });

  it('keeps the older date when two are equally late', () => {
    // etf 6 days against 5, fund 9 days against 8: both one day late. Without a
    // tie-break the sentence would flip between the two from one render to the next.
    const stale = stalestQuote(
      { ...base, asOf: '2026-07-23', asOfByKind: { etf: '2026-07-26', fund: '2026-07-23' } },
      TODAY,
    );
    expect(stale?.kind).toBe('fund');
  });

  it('judges the single date against the default threshold with no breakdown', () => {
    // An aggregate rolled up from account rows, or a response from a build that predates
    // the breakdown: the single date has to go on being judged on its own.
    expect(stalestQuote({ ...base, asOf: '2026-07-29' }, TODAY)).toBeNull();
    expect(stalestQuote({ ...base, asOf: '2026-07-27' }, TODAY)).toEqual({
      kind: null,
      date: '2026-07-27',
      ageDays: 5,
      threshold: PRICE_STALE_AFTER_DAYS_DEFAULT,
    });
  });

  it('does not fall back on the single date for an empty breakdown', () => {
    // Empty means "nothing is priced", and `asOf` is then null anyway; an empty
    // object must not be read as "no breakdown came".
    expect(stalestQuote({ ...base, asOf: null, asOfByKind: {} }, TODAY)).toBeNull();
  });

  it('stays quiet when nothing is quoted at all', () => {
    expect(stalestQuote({ ...base, asOf: null }, TODAY)).toBeNull();
  });
});

describe('PriceFreshnessNote: the sentence names the late class', () => {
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

  it('says which class and which threshold, for a rule nobody can guess', () => {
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

  it('stays quiet about a fund following its normal cadence', () => {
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

  it("speaks the reader's language", async () => {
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

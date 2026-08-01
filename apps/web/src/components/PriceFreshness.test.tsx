import { afterEach, beforeAll, beforeEach, afterAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '../i18n';
import { PriceFreshnessNote, priceAgeDays, PRICE_STALE_AFTER_DAYS } from './PriceFreshness';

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

  it('le seuil laisse passer un long week-end', () => {
    expect(PRICE_STALE_AFTER_DAYS).toBeGreaterThan(4);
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
});

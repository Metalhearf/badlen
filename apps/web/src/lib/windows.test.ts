import { describe, it, expect } from 'vitest';
import { WINDOW_LABELS_SHORT, WINDOW_LABELS_LONG } from './windows';

describe('WINDOW_LABELS_SHORT', () => {
  it('maps each time window to its short badge label', () => {
    expect(WINDOW_LABELS_SHORT['24h']).toBe('24h');
    expect(WINDOW_LABELS_SHORT['7d']).toBe('7J');
    expect(WINDOW_LABELS_SHORT['1m']).toBe('1M');
    expect(WINDOW_LABELS_SHORT['3m']).toBe('3M');
    expect(WINDOW_LABELS_SHORT.ytd).toBe('YTD');
    expect(WINDOW_LABELS_SHORT['1y']).toBe('1A');
    expect(WINDOW_LABELS_SHORT.all).toBe('Tout');
  });
});

describe('WINDOW_LABELS_LONG', () => {
  it('maps each time window to its long preference label', () => {
    expect(WINDOW_LABELS_LONG['24h']).toBe('24 heures');
    expect(WINDOW_LABELS_LONG['7d']).toBe('7 jours');
    expect(WINDOW_LABELS_LONG['1m']).toBe('1 mois');
    expect(WINDOW_LABELS_LONG['3m']).toBe('3 mois');
    expect(WINDOW_LABELS_LONG.ytd).toBe('Depuis janvier');
    expect(WINDOW_LABELS_LONG['1y']).toBe('1 an');
    expect(WINDOW_LABELS_LONG.all).toBe('Tout');
  });

  it('covers exactly the same keys as the short labels', () => {
    expect(Object.keys(WINDOW_LABELS_LONG).sort()).toEqual(
      Object.keys(WINDOW_LABELS_SHORT).sort(),
    );
  });
});

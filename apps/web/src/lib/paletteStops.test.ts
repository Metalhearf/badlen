import { afterEach, describe, expect, it } from 'vitest';
import { paletteStops } from './paletteStops';

// Tokyo Night's own tokens, as apps/web/src/index.css declares them for each mode.
const TOKENS = {
  dark: {
    paper: '#1a1b26',
    brand: '#7aa2f7',
    ink: '#c0caf5',
    crypto: '#ff9e64',
    negative: '#f7768e',
  },
  light: {
    paper: '#e1e2e7',
    brand: '#005bc2',
    ink: '#343b58',
    crypto: '#b15c00',
    negative: '#bd0147',
  },
} as const;

function declare(mode: 'dark' | 'light') {
  const t = TOKENS[mode];
  const style = document.documentElement.style;
  style.setProperty('--paper', t.paper);
  style.setProperty('--brand', t.brand);
  style.setProperty('--ink', t.ink);
  style.setProperty('--c-crypto', t.crypto);
  style.setProperty('--negative', t.negative);
}

afterEach(() => document.documentElement.removeAttribute('style'));

describe('the sign-in gradient stops, read from the active palette', () => {
  it('at night runs paper, brand, ink, crypto, negative, paper', () => {
    declare('dark');
    expect(paletteStops('dark')).toEqual([
      '#1a1b26',
      '#7aa2f7',
      '#c0caf5',
      '#ff9e64',
      '#f7768e',
      '#1a1b26',
    ]);
  });

  it('by day mixes brand half and crypto 35% toward paper, keeping the fringe light', () => {
    declare('light');
    // brand #005bc2 and paper #e1e2e7 halfway: (0+225)/2, (91+226)/2, (194+231)/2.
    // crypto #b15c00 with 35% paper: 177+0.35*(225-177), 92+0.35*(226-92), 0+0.35*231.
    expect(paletteStops('light')).toEqual([
      '#e1e2e7',
      '#719fd5',
      '#005bc2',
      '#c28b51',
      '#b15c00',
      '#e1e2e7',
    ]);
  });

  // High contrast ships `#fff` and `#000` after minification, not six digits.
  it('reads the three-digit hex the minified high-contrast tokens use', () => {
    const style = document.documentElement.style;
    style.setProperty('--paper', '#fff');
    style.setProperty('--brand', '#000');
    style.setProperty('--ink', '#000');
    style.setProperty('--c-crypto', '#f80');
    style.setProperty('--negative', '#c00');
    expect(paletteStops('dark')).toEqual([
      '#ffffff',
      '#000000',
      '#000000',
      '#ff8800',
      '#cc0000',
      '#ffffff',
    ]);
  });
});

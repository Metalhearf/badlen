import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AssetMark } from './AssetMark';
import { CRYPTO_LOGOS } from '../lib/cryptoLogos';

afterEach(cleanup);

const tile = (props: Parameters<typeof AssetMark>[0]) =>
  render(<AssetMark {...props} />).container.firstElementChild as HTMLElement;

describe('AssetMark', () => {
  it('draws a shipped coin logo, decorative, from the app itself, in the common tile', () => {
    const el = tile({ kind: 'crypto', ticker: 'btc', name: 'Bitcoin' });
    const img = el.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/logos/crypto/BTC.svg');
    expect(img.getAttribute('alt')).toBe('');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.className).toBe(
      tile({ kind: 'etf', ticker: null, name: 'Monde' }).className.replace(' text-ink-soft', ''),
    );
    expect(img.className).not.toMatch(/invert/);
  });

  it('never lends a coin logo to a chain token that took its ticker', () => {
    const el = tile({
      kind: 'crypto',
      ticker: 'BTC',
      contract: `ETH:0x${'d'.repeat(40)}`,
      name: 'Bitcoin',
    });
    expect(el.querySelector('img')).toBeNull();
    expect(el.textContent).toBe('BTC');
  });

  it('gives a logo drawn only in black or only in white the ink of the theme', () => {
    expect(
      tile({ kind: 'crypto', ticker: 'XLM', name: 'Stellar' }).querySelector('img')!.className,
    ).toMatch(/\[\[data-theme=dark\]_&\]:invert/);
    expect(
      tile({ kind: 'crypto', ticker: 'XRP', name: 'XRP' }).querySelector('img')!.className,
    ).toMatch(/brightness-0/);
  });

  it('falls back to the ticker when the logo does not load, or does not exist', () => {
    const { container } = render(<AssetMark kind="crypto" ticker="ETH" name="Ethereum" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('ETH');
    expect(tile({ kind: 'crypto', ticker: 'PIMGXX', name: 'Pièce' }).textContent).toBe('PIMG');
  });

  it('gives a share its initials, and a fund, an ETF or the cash pocket its glyph', () => {
    expect(tile({ kind: 'stock', ticker: 'ASOL', name: 'Air Solide SA' }).textContent).toBe('AS');
    expect(tile({ kind: 'stock', ticker: null, name: 'Holding Zéphyr' }).textContent).toBe('ZÉ');
    for (const kind of ['etf', 'fund', 'cash']) {
      const el = tile({ kind, ticker: 'MAPM.ZZ', name: 'Mappemonde' });
      expect(el.querySelector('svg')).not.toBeNull();
      expect(el.querySelector('img')).toBeNull();
    }
  });

  it('lists exactly the logos public/logos/crypto holds', () => {
    const files = readdirSync(join(__dirname, '../../public/logos/crypto'))
      .filter((f) => f.endsWith('.svg'))
      .map((f) => f.slice(0, -4));
    expect([...CRYPTO_LOGOS].sort()).toEqual(files.sort());
  });
});

import { clsx } from 'clsx';
import { useState } from 'react';
import { CRYPTO_LOGOS } from '../lib/cryptoLogos';
import { IconCoins, IconLayers, IconPie } from './icons';

/*
 * Logos drawn in one flat colour that a theme's ground would swallow: they take the ink of
 * the theme instead, white on a dark one, black on a light one. `pnpm logos` names newcomers.
 */
const DARK_ONLY: ReadonlySet<string> = new Set([
  'ALGO',
  'AR',
  'ATOM',
  'FET',
  'GLM',
  'IOTA',
  'QNT',
  'XLM',
]);
const WHITE_ONLY: ReadonlySet<string> = new Set(['XRP']);

const COMPANY_WORDS = /\b(inc|corp|co|se|sa|nv|ag|plc|ltd|holding|holdings|group|the|de|of)\b/gi;

/** Two letters from the first two words that carry the name: "Air Solide SA" gives "AS". */
function initials(name: string): string {
  const words = name.replace(COMPANY_WORDS, ' ').match(/[\p{L}\p{N}]+/gu) ?? [];
  const [first = '?', second] = words;
  return (second ? first[0]! + second[0]! : first.slice(0, 2)).toUpperCase();
}

const TILE =
  'grid size-8 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-sm)] shadow-[inset_0_0_0_1px_var(--line)] select-none';

/**
 * The tile in front of a held line or a cash pocket: the coin's logo when the app ships
 * one, otherwise what kind of line it is. One frame for both, so the list lines up. Decorative, since the name beside it is what a screen reader reads.
 */
export function AssetMark({
  kind,
  ticker,
  contract,
  name,
}: {
  kind: string;
  ticker: string | null;
  /** A chain token names itself: one calling itself BTC does not get bitcoin's logo. */
  contract?: string | null;
  name: string;
}) {
  const symbol = ticker?.toUpperCase() ?? '';
  // A logo the offline app has never fetched fails to load: the tile falls back to the ticker.
  const [failed, setFailed] = useState(false);
  if (kind === 'crypto' && !contract && CRYPTO_LOGOS.has(symbol) && !failed) {
    return (
      <span aria-hidden className={clsx(TILE, 'bg-surface-2')}>
        <img
          src={`/logos/crypto/${symbol}.svg`}
          alt=""
          width={20}
          height={20}
          loading="lazy"
          onError={() => setFailed(true)}
          className={clsx(
            DARK_ONLY.has(symbol) &&
              '[[data-theme=dark]_&]:brightness-0 [[data-theme=dark]_&]:invert',
            WHITE_ONLY.has(symbol) && 'brightness-0 [[data-theme=dark]_&]:invert',
          )}
        />
      </span>
    );
  }
  return (
    <span aria-hidden className={clsx(TILE, 'bg-surface-2 text-ink-soft')}>
      {kind === 'etf' ? (
        <IconPie width={16} height={16} />
      ) : kind === 'fund' ? (
        <IconLayers width={16} height={16} />
      ) : kind === 'cash' ? (
        <IconCoins width={16} height={16} />
      ) : kind === 'crypto' ? (
        <span className="text-[0.625rem] font-semibold tracking-tight">
          {symbol.slice(0, 4) || '?'}
        </span>
      ) : (
        <span className="text-xs font-semibold">{initials(name)}</span>
      )}
    </span>
  );
}

import clsx from 'clsx';
import { signAtPrecision } from '@badlen/shared';
import { formatEur, formatPct, signClass } from '../lib/format';
import { Money } from '../lib/privacy';
import { IconCaretUp } from './icons';

/**
 * How every screen writes a signed figure, decided once:
 *
 * 1. The sign is written out (`+`, the formatter's `-`, nothing when flat), with a caret
 *    beside a percentage for readers who cannot separate the two colours.
 * 2. Each figure takes `signClass` from its own value, never from the euros beside it.
 * 3. Zero is neutral and unsigned.
 * 4. Zero is decided at the written precision (`signAtPrecision`).
 * 5. Null is not zero: a dash alone, nothing in a row of pills.
 * 6. Two decimals throughout, so two screens cannot disagree by a rounding.
 *
 * The number itself comes from `computeWindowChange`, the one definition of performance.
 */
type SignedTone = 'up' | 'down' | 'flat' | 'unknown';

/** The wire's decimal string or a chart's number, neither converted to the other. */
type Amount = string | number;

/** Rule 6, spelled once. */
const EUR_DECIMALS = 2;
const PCT_DECIMALS = 2;

/** What an absent figure is written as where something has to stand in its place. */
const ABSENT = '—';

/** The three inks, from the app's one rule; `unknown` is neutral, claiming no direction. */
const TONE_CLASS: Record<SignedTone, string> = {
  up: signClass(1),
  down: signClass(-1),
  flat: signClass(0),
  unknown: signClass(0),
};

/** Which of the four a value is, decided at the precision it will be written in. */
function toneOf(value: Amount | null, decimals: number): SignedTone {
  if (value === null || value === undefined) return 'unknown';
  const sign = signAtPrecision(value, decimals);
  return sign > 0 ? 'up' : sign < 0 ? 'down' : 'flat';
}

/** A signed euro amount as text, for the tiles that take a string rather than a node. */
export function signedEurText(value: Amount | null): string {
  if (value === null) return ABSENT;
  const plus = toneOf(value, EUR_DECIMALS) === 'up' ? '+' : '';
  return `${plus}${formatEur(value, { decimals: EUR_DECIMALS })}`;
}

/** The ink that amount is written in. */
export function signedEurClass(value: Amount | null): string {
  return TONE_CLASS[toneOf(value, EUR_DECIMALS)];
}

/**
 * A signed percentage as text, flattened to zero when it rounds to one: `formatPct`
 * decides its `+` on the raw value, and would write `+0,00 %` for 0.001.
 */
export function signedPctText(value: number | null): string {
  if (value === null) return ABSENT;
  const tone = toneOf(value, PCT_DECIMALS);
  return formatPct(tone === 'flat' ? 0 : value, PCT_DECIMALS);
}

/** The ink that percentage is written in. */
export function signedPctClass(value: number | null): string {
  return TONE_CLASS[toneOf(value, PCT_DECIMALS)];
}

/**
 * A signed euro amount, drawn. The `+` sits outside `Money`: privacy hides how much, not
 * which way.
 */
export function SignedEur({
  value,
  className,
  neutral = false,
}: {
  value: Amount | null;
  className?: string;
  /** In the body ink, for a move that includes money paid in and so is no gain or loss. */
  neutral?: boolean;
}) {
  const tone = toneOf(value, EUR_DECIMALS);
  return (
    <span className={clsx('tnum', neutral ? 'text-ink' : TONE_CLASS[tone], className)}>
      {value === null ? (
        ABSENT
      ) : (
        <>
          {tone === 'up' ? '+' : ''}
          <Money>{formatEur(value, { decimals: EUR_DECIMALS })}</Money>
        </>
      )}
    </span>
  );
}

/**
 * The same move as a rate, in the app's pill; nothing at all when there is no rate (the
 * caller decides about the euros). Neutral ground, coloured words: a 10 % wash of the
 * accent reads 3.87:1 on thirteen of the twenty-four palettes, at any share.
 */
export function SignedPct({
  value,
  caret = true,
  dense = false,
  className,
}: {
  value: number | null;
  /** The direction as a shape as well as a colour. Off only where it does not fit. */
  caret?: boolean;
  /** The table's size: 11px and tighter padding, for a pill inside a dense row. */
  dense?: boolean;
  className?: string;
}) {
  const tone = toneOf(value, PCT_DECIMALS);
  if (tone === 'unknown') return null;
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full bg-surface-2 font-medium tnum',
        dense ? 'px-1.5 py-0.5 text-[11px] max-md:text-xs' : 'px-2 py-0.5 text-xs',
        TONE_CLASS[tone],
        className,
      )}
    >
      {/* No caret on a flat figure: there is no direction. */}
      {caret && tone !== 'flat' && (
        <IconCaretUp className={tone === 'down' ? 'rotate-180' : undefined} />
      )}
      {signedPctText(value)}
    </span>
  );
}

import clsx from 'clsx';
import { signAtPrecision } from '@badlen/shared';
import { formatEur, formatPct, signClass } from '../lib/format';
import { Money } from '../lib/privacy';
import { IconCaretUp } from './icons';

/**
 * "This amount went up or down, and here is how to write that." One module, because it
 * was five.
 *
 * The wealth curve's pill, the Performance tab's headline, the assets table's move
 * column, the held-lines gain tiles and the evolution page's summary all drew the same
 * sentence, and each of them had decided the six questions below for itself. They
 * disagreed on all six: whether a gain carries a `+` or a rotating caret, whether the
 * euros take the colour or stay neutral, whether the percentage is coloured by its own
 * sign or by the euros', what an exact zero looks like, what an absent figure looks
 * like, and how many decimals a percentage gets. Two screens showing the same number in
 * two drawings is a reader wondering which one to believe.
 *
 * The six rules, each decided once and here:
 *
 * 1. The sign is written out: `+` on a rise, `-` on a fall (the formatter's own), and
 *    nothing at all on a flat figure. A caret rides beside the percentage as well, so
 *    the direction survives a reader who cannot separate the two colours -- but only
 *    where there is room for it, which is why `caret` can be turned off and why the one
 *    place that does it says what it measured.
 * 2. The colour is `signClass`, the app's one ink rule for a signed figure, and each
 *    figure takes it from its own value. Colouring a percentage by the euros beside it
 *    is how green ends up on a negative number the day the two disagree.
 * 3. Zero is neutral and unsigned. A flat period is not a gain, and `+0,00 €` in green
 *    tells a reader they made money.
 * 4. Zero is decided at the precision the figure is written in (`signAtPrecision`), not
 *    on the raw value: four tenths of a cent is a rise that prints as `0,00 €`, and the
 *    sign a reader sees has to come from the figure a reader sees.
 * 5. Null is not zero. It is a dash where the figure stands alone and nothing at all
 *    where it is a pill in a row of pills, but it is never a `0` and never a colour:
 *    "nobody knows" and "it did not move" are two different sentences.
 * 6. Two decimals, on the euros and on the percentage alike. A tenth of a point of
 *    difference between two screens describing the same period reads as a
 *    disagreement between them, and the reader has no way to find out it was rounding.
 *
 * What this module does *not* decide is which number arrives: there is one definition of
 * performance in this application (`computeWindowChange` in the shared package, and the
 * note at the top of `account-performance.service.ts`), and a caller that recomputes a
 * variation of its own is a defect this module cannot see.
 */
type SignedTone = 'up' | 'down' | 'flat' | 'unknown';

/**
 * The two shapes an amount reaches a screen in: the decimal string it travelled the
 * wire as, and the number a chart coordinate or a local sum already turned it into.
 * Both are accepted and neither is converted to the other here -- `signAtPrecision`
 * reads them in Decimal, so a string amount never passes through a float on its way
 * to a sign.
 */
type Amount = string | number;

/** Cents on the euros, hundredths on the percentage: rule 6, spelled once. */
const EUR_DECIMALS = 2;
const PCT_DECIMALS = 2;

/** What an absent figure is written as where something has to stand in its place. */
const ABSENT = '—';

/**
 * The three inks, taken from the app's one rule rather than restated.
 *
 * `unknown` borrows the neutral: the dash is not an amount, and the two coloured inks
 * are claims about a direction nobody measured.
 */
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
 * A signed percentage as text.
 *
 * The value is flattened to a plain zero when it rounds to one, because `formatPct`
 * decides its `+` on the value handed in and not on the digits it is about to print:
 * handed a raw 0.001 it writes `+0,00 %`, which is rule 3 broken by the formatter.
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
 * A signed euro amount, drawn.
 *
 * The `+` sits outside `Money` on purpose: privacy mode hides how much, not which way,
 * and the colour on this very span says the direction anyway -- a masked amount whose
 * sign was also masked would read as a figure nobody could place at all.
 */
export function SignedEur({ value, className }: { value: Amount | null; className?: string }) {
  const tone = toneOf(value, EUR_DECIMALS);
  return (
    <span className={clsx('tnum', TONE_CLASS[tone], className)}>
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
 * The same move as a rate, in the pill the app draws it in.
 *
 * Nothing at all when there is no rate: a pill is a claim, and an empty one is a drawn
 * box saying nothing. The caller decides whether the euros beside it still appear,
 * because "its value moved but its return cannot be stated" is an ordinary thing to
 * say about a passbook and a nonsense thing to say about a line.
 *
 * Neutral ground, coloured words. A wash of ten percent of the very accent the figure
 * is written in reads at 3.87:1 on thirteen of the twenty-four palettes, and no share
 * saves it: an accent already sits at its own floor against `--surface-2`.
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
      {/* No caret on a flat figure: the mark is a direction, and there is none. */}
      {caret && tone !== 'flat' && (
        <IconCaretUp className={tone === 'down' ? 'rotate-180' : undefined} />
      )}
      {signedPctText(value)}
    </span>
  );
}

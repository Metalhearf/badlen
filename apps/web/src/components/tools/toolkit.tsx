import clsx from 'clsx';
import { useId, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { IconCaretUp } from '../icons';
import { activeLocale } from '../../lib/format';
import { MoneyText } from '../../lib/privacy';
import { Card, DecimalInput, Select } from '../ui';
import { InfoDot } from '../HoverCard';

interface NumberFieldShape {
  label: string;
  /**
   * The sentence that explains the field, folded behind the house information mark
   * beside its label rather than printed under the box. A calculator that answers every
   * question a field could raise in plain text underneath it ends up more explanation
   * than form; the mark keeps the answer one hover or one tab stop away.
   */
  hint?: string;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  decimals?: number;
}

/**
 * The two shapes a number field comes in. They are two types and not one optional flag so
 * the compiler, and not a convention, keeps a field that can be empty apart from one that
 * cannot: only the `optional` form ever reports `null`, and only it accepts a setter that
 * can take one.
 */
type NumberFieldProps =
  | (NumberFieldShape & {
      value: number;
      onChange: (v: number) => void;
      optional?: false;
      placeholder?: never;
    })
  | (NumberFieldShape & {
      value: number | null;
      onChange: (v: number | null) => void;
      /**
       * An empty box means "not stated" and is reported as `null`, never folded onto
       * `min`. A cost nobody has told this application is shown unknown, which is the same
       * habit the holdings screens keep for a position with no price.
       */
      optional: true;
      /** What the empty box says instead of a figure. */
      placeholder?: string;
    });

/** Big editorial number input with unit and up/down steppers (used across calculators). */
export function NumberField(props: NumberFieldProps) {
  const { label, hint, value, onChange, step = 1, min = 0, max, unit, decimals = 0 } = props;
  const { t } = useTranslation('tools');
  const fieldId = useId();
  const clamp = (v: number) => {
    if (Number.isNaN(v)) return min;
    let n = v;
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return Math.round(n * 10 ** decimals) / 10 ** decimals;
  };
  // A stepper pressed on an empty optional field starts from the floor rather than from
  // nothing, which is the only reading that gives both arrows somewhere to go.
  const stepFrom = (delta: number) => onChange(clamp((value ?? min) + delta));
  return (
    <div className="block">
      {/* The label is its own element beside the mark rather than around it, and the
          field is named through `htmlFor`: an `InfoDot` inside a wrapping `<label>` is
          part of that label's text alternative, so the whole explanation would be read
          out as the field's own name. Same shape, and the same reason, as `Field`. */}
      <span className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-ink-faint">
        <label htmlFor={fieldId} className="min-w-0">
          {label}
        </label>
        {hint && <InfoDot text={hint} title={label} />}
      </span>
      <div className="flex items-center gap-2 border-b py-1">
        <DecimalInput
          id={fieldId}
          value={value}
          maxDecimals={decimals}
          placeholder={props.optional ? props.placeholder : undefined}
          onValue={(v) => {
            if (props.optional && v === null) return props.onChange(null);
            onChange(clamp(v ?? 0));
          }}
          className="tnum w-full bg-transparent font-display text-2xl tracking-tight text-ink placeholder:font-sans placeholder:text-base placeholder:tracking-normal placeholder:text-ink-faint pointer-coarse:min-h-9"
        />
        {unit && <span className="shrink-0 text-sm text-ink-soft">{unit}</span>}
        {/* 12 by 12 each, stacked: two of them at the touch floor would be 88px of column
            beside a field 36px tall, on every simulator. They are exempt instead, and by
            the criterion's own words: WCAG 2.5.5 excuses a small control whose function
            another control on the same page offers at full size, which here is the number
            field they step, carrying `pointer-coarse:min-h-9` right beside them. The
            claim is on the element so `tools/touch.mjs` prints it in its own section
            rather than the app going quiet on 136 targets across seven pages. */}
        <div className="flex shrink-0 flex-col">
          <button
            type="button"
            aria-label={t('common.increment')}
            onClick={() => stepFrom(step)}
            className="inline-flex items-center justify-center text-ink-faint hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <IconCaretUp width={12} height={12} />
          </button>
          <button
            type="button"
            aria-label={t('common.decrement')}
            onClick={() => stepFrom(-step)}
            className="inline-flex items-center justify-center text-ink-faint hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <IconCaretUp width={12} height={12} className="rotate-180" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * A month, picked from two lists.
 *
 * Nothing else in the app picks a month: `DateField` picks a day, and a tool whose
 * question is "since when" would be asking for a precision the index does not have, the
 * consumer price index being monthly. Two `Select`s instead of a `<input type="month">`,
 * because that control is Chrome's and Firefox's in two different shapes and neither is
 * this app's; `Select` already carries the 36px floor on its trigger and on every entry.
 *
 * `min` and `max` are months too, and they are the whole answer to "what happens when the
 * reader asks for a month the series does not reach": the month is not offered. The years
 * list is clipped to the bounds, and so is the months list of the first and last year, so
 * no pair outside them can be assembled.
 *
 * The month names come from `Intl` in the reader's own language, through `activeLocale`
 * rather than through i18next, which is what every other figure on screen does.
 */
export function MonthField({
  label,
  labelHidden = false,
  inline = false,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  /** Keeps the label for a screen reader and takes it off screen: for a row in a list. */
  labelHidden?: boolean;
  /**
   * The field as one cell of a row rather than a block of its own.
   *
   * Two things change, and both are about the width a row leaves: the month is named
   * short, "sept." and not "septembre", and the field becomes a flex item with a 10rem
   * basis instead of a block filling a line. It is the one shape in which a month, a
   * year, an amount and a button fit on a single line of this app's narrow left column —
   * see the history rows of `SalaryInflation`, which is the whole reason this exists.
   *
   * The basis is load-bearing twice over: it is what the field asks for on a line it
   * shares, and, in a `flex-wrap` row, the width below which the row folds rather than
   * squeezing "sept." into an ellipsis.
   *
   * The lists themselves are unchanged: an open list is 176px wide whatever the trigger
   * is, so nothing is shortened where a reader is choosing.
   */
  inline?: boolean;
  value: string;
  onChange: (month: string) => void;
  min: string;
  max: string;
}) {
  const { t } = useTranslation('tools');
  const locale = activeLocale();
  const [minYear, minMonth] = min.split('-').map(Number) as [number, number];
  const [maxYear, maxMonth] = max.split('-').map(Number) as [number, number];
  const [year, month] = value.split('-').map(Number) as [number, number];

  const years = [];
  for (let y = minYear; y <= maxYear; y += 1) years.push(String(y));
  const firstOfYear = year === minYear ? minMonth : 1;
  const lastOfYear = year === maxYear ? maxMonth : 12;
  const months = [];
  for (let m = firstOfYear; m <= lastOfYear; m += 1) {
    months.push({
      value: String(m).padStart(2, '0'),
      label: new Intl.DateTimeFormat(locale, {
        month: inline ? 'short' : 'long',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(2000, m - 1, 1))),
    });
  }

  /** A year picked first can leave the month outside the bounds; it comes back inside. */
  const pickYear = (y: string) => {
    const n = Number(y);
    const low = n === minYear ? minMonth : 1;
    const high = n === maxYear ? maxMonth : 12;
    onChange(`${n}-${String(Math.min(high, Math.max(low, month))).padStart(2, '0')}`);
  };

  return (
    <div className={clsx('min-w-0', inline && 'flex-[1_1_10rem]')}>
      <span
        className={clsx(
          'mb-1 block text-xs font-medium uppercase tracking-wider text-ink-faint',
          labelHidden && 'sr-only',
        )}
      >
        {label}
      </span>
      {/* The month takes the room and the year takes what four digits need: left to
          share it equally, "septembre" truncates to an ellipsis on a phone while the
          year keeps half the line to say "2019". Inline, both lists are `dense` and the
          year is given the 76px four digits and a dense trigger's own chrome come to,
          because every pixel it does not use is one the amount beside it does. */}
      <div className={clsx('flex', inline ? 'gap-1.5' : 'gap-2')}>
        <div className="min-w-0 flex-1">
          <Select
            value={String(month).padStart(2, '0')}
            onChange={(m) => onChange(`${year}-${m}`)}
            options={months}
            ariaLabel={t('common.month', { field: label })}
            fullWidth
            dense={inline}
          />
        </div>
        <div className={clsx('shrink-0', inline ? 'w-[4.75rem]' : 'w-24')}>
          <Select
            value={String(year)}
            onChange={pickYear}
            options={years.map((y) => ({ value: y, label: y }))}
            ariaLabel={t('common.year', { field: label })}
            fullWidth
            dense={inline}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * The foot of a card that says which published figures it computed with, and when they
 * were published.
 *
 * Three cards already carried a line of this shape, each writing it its own way: the tax
 * glossary, the HCSF tile and the SMIC card. A figure taken from a publisher is only
 * checkable if the reader can see which publisher and which edition, and a simulator that
 * does not say it is asking to be believed.
 */
export function SourceNote({ text, detail }: { text: string; detail?: string }) {
  return (
    <p className="mt-4 flex items-start gap-1.5 text-xs text-ink-faint">
      <span>{text}</span>
      {detail && <InfoDot text={detail} align="right" />}
    </p>
  );
}

/** A 0-100 split slider with a label on each side (e.g. equities 50 % / other 50 %). */
export function SplitSlider({
  label,
  leftLabel,
  rightLabel,
  value,
  onChange,
}: {
  label: string;
  leftLabel: string;
  rightLabel: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        // A range input is 16px tall in this browser, thumb included, and every one of
        // them in this app read 308 by 16 under a finger. The floor grows the box, and
        // the track and the thumb stay where and how big they were: the extra height is
        // room around them, on a coarse pointer only.
        className="w-full accent-[var(--brand)] pointer-coarse:min-h-9"
      />
      <div className="mt-1 flex justify-between text-sm text-ink-soft">
        <span>
          {leftLabel} <b className="tnum text-ink">{value}&#8239;%</b>
        </span>
        <span>
          {rightLabel} <b className="tnum text-ink">{100 - value}&#8239;%</b>
        </span>
      </div>
    </div>
  );
}

export function Pill({ color, label, value }: { color: string; label: string; value: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      <span className="text-ink-soft">{label}</span>
      <span className="tnum text-ink">{value}</span>
    </span>
  );
}

/**
 * One line of a calculator's tooltip: coloured dot, label, amount pushed right.
 *
 * The three calculators that break a total down into its parts (compound interest,
 * mortgage, wealth simulation) draw this same line, so a decimal or a gap changed in
 * one of them alone would be a hover that no longer matches the two others.
 *
 * It is close to Pill above without being it: a pill is a standalone badge with its
 * own background, this is a row inside a card that fills its width.
 */
export function TooltipRow({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <p className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      <span className="text-ink-soft">{label}</span>
      <span className="tnum ml-auto text-ink">
        <MoneyText>{value}</MoneyText>
      </span>
    </p>
  );
}

/**
 * Two-column layout shared by the projection calculators: inputs left, result right.
 * Stacked, the result comes first: with the inputs above it, a phone showed the headline
 * a screen and a half down, so the figure a reader came for was off screen.
 */
export function ToolShell({ inputs, result }: { inputs: ReactNode; result: ReactNode }) {
  return (
    <Card className="animate-rise overflow-hidden !p-0">
      <div className="grid grid-cols-2 max-lg:grid-cols-1">
        <div className="@container flex flex-col gap-5 border-r border-line p-6 max-lg:order-2 max-lg:border-t max-lg:border-r-0">
          {inputs}
        </div>
        <div className="@container flex flex-col p-6 max-lg:order-1">{result}</div>
      </div>
    </Card>
  );
}

/** The x-axis of a projection counted in years from today, for `seriesData`. */
export const yearsAhead = (t: TFunction<'tools'>) => ({
  name: t('common:chart.horizon'),
  label: ({ year }: { year: number }) =>
    year === 0 ? t('common.today') : t('common.inYears', { count: year }),
});

// On-brand palette: pine green (the accent), terracotta and a neutral taupe.
export const TOOL_COLORS = {
  initial: 'var(--c-other)',
  contributions: 'var(--c-crypto)',
  interest: 'var(--brand)',
  capital: 'var(--brand)',
  insurance: 'var(--c-other)',
  interestLoan: 'var(--c-crypto)',
};

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCaretUp } from '../icons';
import { MoneyText } from '../../lib/privacy';
import { Card } from '../ui';

/** Big editorial number input with unit and up/down steppers (used across calculators). */
export function NumberField({
  label,
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  unit,
  decimals = 0,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  decimals?: number;
}) {
  const { t } = useTranslation('tools');
  const clamp = (v: number) => {
    if (Number.isNaN(v)) return min;
    let n = v;
    if (min !== undefined) n = Math.max(min, n);
    if (max !== undefined) n = Math.min(max, n);
    return Math.round(n * 10 ** decimals) / 10 ** decimals;
  };
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <div className="flex items-center gap-2 border-b border-line-strong py-1 focus-within:border-brand">
        <input
          type="number"
          value={value}
          step={step}
          onChange={(e) => onChange(clamp(Number(e.target.value)))}
          className="no-spinner tnum w-full bg-transparent font-display text-2xl tracking-tight text-ink pointer-coarse:min-h-11"
        />
        {unit && <span className="shrink-0 text-sm text-ink-soft">{unit}</span>}
        {/* 12 by 12 each, stacked: two of them at the touch floor would be 88px of column
            beside a field 44px tall, on every simulator. They are exempt instead, and by
            the criterion's own words: WCAG 2.5.5 excuses a small control whose function
            another control on the same page offers at full size, which here is the number
            field they step, carrying `pointer-coarse:min-h-11` right beside them. The
            claim is on the element so `tools/touch.mjs` prints it in its own section
            rather than the app going quiet on 136 targets across seven pages. */}
        <div
          data-touch-exempt="equivalent: the number field beside them, 44px under a coarse pointer, takes the same figure typed"
          className="flex shrink-0 flex-col"
        >
          <button
            type="button"
            aria-label={t('common.increment')}
            onClick={() => onChange(clamp(value + step))}
            className="text-ink-faint hover:text-ink"
          >
            <IconCaretUp width={12} height={12} />
          </button>
          <button
            type="button"
            aria-label={t('common.decrement')}
            onClick={() => onChange(clamp(value - step))}
            className="text-ink-faint hover:text-ink"
          >
            <IconCaretUp width={12} height={12} className="rotate-180" />
          </button>
        </div>
      </div>
    </label>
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
        className="w-full accent-[var(--brand)] pointer-coarse:min-h-11"
      />
      <div className="mt-1 flex justify-between text-sm text-ink-soft">
        <span>
          {leftLabel} <b className="tnum text-ink">{value} %</b>
        </span>
        <span>
          {rightLabel} <b className="tnum text-ink">{100 - value} %</b>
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

/** Two-column layout shared by the projection calculators: inputs left, result right. */
export function ToolShell({ inputs, result }: { inputs: ReactNode; result: ReactNode }) {
  return (
    <Card className="animate-rise overflow-hidden !p-0">
      <div className="grid grid-cols-2 max-lg:grid-cols-1">
        <div className="flex flex-col gap-5 border-r border-line p-6 max-lg:border-r-0 max-lg:border-b">
          {inputs}
        </div>
        <div className="flex flex-col p-6">{result}</div>
      </div>
    </Card>
  );
}

// On-brand palette: pine green (the accent), terracotta and a neutral taupe.
export const TOOL_COLORS = {
  initial: 'var(--c-other)',
  contributions: 'var(--c-crypto)',
  interest: 'var(--brand)',
  capital: 'var(--brand)',
  insurance: 'var(--c-other)',
  interestLoan: 'var(--c-crypto)',
};

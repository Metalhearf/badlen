import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEur, formatNumber, formatPct, formatPercent } from '../../lib/format';
import { EXAMPLES, FLAT_TAX_PCT, LIFE_SOCIAL_PCT, type Unit } from './examples';

/** A lesson's worked example: move a slider, read what it changes. */
export function LessonExample({ kind }: { kind: string }) {
  const { t, i18n } = useTranslation('course');
  const def = EXAMPLES[kind];
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries((def?.inputs ?? []).map((i) => [i.key, i.value])),
  );
  const id = useId();
  if (!def) return null;

  const show = (unit: Unit, v: number, decimals?: number) => {
    if (!Number.isFinite(v)) return '—';
    if (unit === 'eur') return formatEur(v, { decimals: decimals ?? 0 });
    if (unit === 'pct') return formatPercent(v, decimals ?? 1);
    if (unit === 'signedPct') return formatPct(v, decimals ?? 1);
    if (unit === 'number') return formatNumber(v, { maxDecimals: decimals ?? 0 });
    const value = formatNumber(v, { maxDecimals: unit === 'years' ? 1 : 2 });
    return unit === 'years' ? t('yearsValue', { count: v, value }) : t('timesValue', { value });
  };
  const label = (key: string) => t(`examples.${kind}.${key}`);
  const noteKey = `examples.${kind}.note`;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="@container flex flex-col gap-4 rounded-card border border-line p-5 max-sm:p-4"
    >
      <h2 id={`${id}-title`} className="font-mono text-xs tracking-wide text-ink-faint uppercase">
        {t('exampleLabel')}
      </h2>
      <div className="grid gap-5 @lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          {def.inputs.map((input) => {
            const shown = show(input.unit, values[input.key]!, input.decimals);
            return (
              <div key={input.key} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <label htmlFor={`${id}-${input.key}`} className="text-ink-soft">
                    {label(input.key)}
                  </label>
                  <span className="tnum font-medium text-ink">{shown}</span>
                </div>
                <input
                  id={`${id}-${input.key}`}
                  type="range"
                  min={input.min}
                  max={input.max}
                  step={input.step}
                  value={values[input.key]}
                  aria-valuetext={shown}
                  onChange={(e) =>
                    setValues((was) => ({ ...was, [input.key]: Number(e.target.value) }))
                  }
                  className="w-full accent-brand pointer-coarse:min-h-9"
                />
              </div>
            );
          })}
        </div>
        <dl className="flex flex-col gap-3 border-line @lg:border-l @lg:pl-5 @max-lg:border-t @max-lg:pt-4">
          {def.outputs.map((output) => (
            <div key={output.key} className="flex flex-col">
              <dt className="text-xs text-ink-faint">{label(output.key)}</dt>
              <dd className="tnum font-display text-2xl tracking-tight text-ink">
                {show(output.unit, output.of(values), output.decimals)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {i18n.exists(noteKey, { ns: 'course' }) && (
        <p className="text-xs text-ink-faint">
          {t(noteKey, {
            rate: formatPercent(FLAT_TAX_PCT, 1),
            social: formatPercent(LIFE_SOCIAL_PCT, 1),
          })}
        </p>
      )}
    </section>
  );
}

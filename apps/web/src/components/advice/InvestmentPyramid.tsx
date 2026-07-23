import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card } from '../ui';

// Wealth pyramid: safest, most essential layers at the base; speculative ones at
// the top. Each tier is selectable and drives the detail panel on the right.
type LevelId = 'base' | 'precaution' | 'fonds' | 'stocks' | 'property' | 'exotic';

const COLOR: Record<LevelId, string> = {
  base: 'var(--c-other)',
  precaution: 'var(--c-cash)',
  fonds: 'var(--c-bonds)',
  stocks: 'var(--c-equities)',
  property: 'var(--c-real-estate)',
  exotic: 'var(--c-crypto)',
};

// Rows from the top of the pyramid down; the growth row holds two segments.
const ROWS: { seg: LevelId[]; width: number }[] = [
  { seg: ['exotic'], width: 34 },
  { seg: ['stocks', 'property'], width: 58 },
  { seg: ['fonds'], width: 74 },
  { seg: ['precaution'], width: 88 },
  { seg: ['base'], width: 100 },
];

export function InvestmentPyramid() {
  const { t } = useTranslation('advice');
  const [sel, setSel] = useState<LevelId>('base');
  const examples = t(`pyramid.levels.${sel}.examples`, { returnObjects: true }) as string[];

  return (
    <Card>
      <div>
        <h2 className="font-display text-lg tracking-tight">{t('pyramid.title')}</h2>
        <p className="mt-0.5 text-sm text-ink-soft">{t('pyramid.subtitle')}</p>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Pyramid */}
        <div className="flex flex-col items-center gap-2">
          {ROWS.map((row, i) => (
            <div key={i} className="flex justify-center gap-2" style={{ width: `${row.width}%` }}>
              {row.seg.map((id) => {
                const active = sel === id;
                const color = COLOR[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSel(id)}
                    aria-pressed={active}
                    className={clsx(
                      'flex h-14 flex-1 items-center justify-center rounded-[var(--radius-sm)] px-2 text-center text-xs font-medium leading-tight transition-all',
                      active ? 'text-ink' : 'text-ink-soft hover:text-ink',
                    )}
                    style={{
                      background: `color-mix(in srgb, ${color} ${active ? 42 : 16}%, var(--surface))`,
                      boxShadow: active ? `inset 0 0 0 2px ${color}` : undefined,
                    }}
                  >
                    {t(`pyramid.levels.${id}.short`)}
                  </button>
                );
              })}
            </div>
          ))}
          <p className="mt-1 text-xs text-ink-faint">{t('pyramid.hint')}</p>
        </div>

        {/* Detail panel for the selected tier */}
        <div className="flex flex-col gap-3 rounded-card border border-line bg-surface-2/40 p-4">
          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: COLOR[sel] }} />
            <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">
              {t(`pyramid.levels.${sel}.tag`)}
            </span>
          </div>
          <h3 className="font-display text-xl tracking-tight">{t(`pyramid.levels.${sel}.name`)}</h3>
          <p className="text-sm text-ink-soft">{t(`pyramid.levels.${sel}.desc`)}</p>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-faint">
            <span>
              {t('pyramid.risk')} · <span className="font-medium text-ink-soft">{t(`pyramid.levels.${sel}.risk`)}</span>
            </span>
            <span>
              {t('pyramid.liquidity')} ·{' '}
              <span className="font-medium text-ink-soft">{t(`pyramid.levels.${sel}.liquidity`)}</span>
            </span>
            <span>
              {t('pyramid.horizon')} ·{' '}
              <span className="font-medium text-ink-soft">{t(`pyramid.levels.${sel}.horizon`)}</span>
            </span>
          </div>

          <ul className="mt-1 flex flex-col gap-1.5">
            {examples.map((ex, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-ink-soft">
                <span className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: COLOR[sel] }} />
                {ex}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}

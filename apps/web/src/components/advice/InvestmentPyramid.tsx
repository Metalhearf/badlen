import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '../ui';
import { CrossRefs } from '../learn/CrossRefs';
import { PYRAMID_CROSS_REFS } from '../learn/crossRefs';

// Wealth pyramid: the reserve and the clearing of dear debt at the base (the order the
// course teaches), speculative layers at the top. The main residence is a choice made
// beside the pyramid, not a tier. Each entry is selectable and drives the detail panel.
type LevelId = 'home' | 'precaution' | 'funds' | 'stocks' | 'property' | 'exotic';

const COLOR: Record<LevelId, string> = {
  home: 'var(--c-other)',
  precaution: 'var(--c-cash)',
  funds: 'var(--c-bonds)',
  stocks: 'var(--c-equities)',
  property: 'var(--c-real-estate)',
  exotic: 'var(--c-crypto)',
};

// Semantic ratings per tier, driving the metric colors. 0..4 scales; 'var' for
// the exotic tier whose liquidity/horizon genuinely vary.
const RATING: Record<LevelId, { risk: number; liq: number | 'var'; hor: number | 'var' }> = {
  home: { risk: 1, liq: 1, hor: 4 },
  precaution: { risk: 0, liq: 4, hor: 0 },
  funds: { risk: 1, liq: 2, hor: 2 },
  stocks: { risk: 3, liq: 4, hor: 3 },
  property: { risk: 2, liq: 1, hor: 3 },
  exotic: { risk: 4, liq: 'var', hor: 'var' },
};
// Ramps: risk green->red (low is good), liquidity red->green (high is good),
// horizon a neutral short->long time ramp. 'var' reads as a muted grey.
const RISK_RAMP = [
  'var(--positive)',
  'var(--positive)',
  'var(--c-bonds)',
  'var(--c-crypto)',
  'var(--negative)',
];
const LIQ_RAMP = [
  'var(--negative)',
  'var(--c-crypto)',
  'var(--c-bonds)',
  'var(--positive)',
  'var(--positive)',
];
const HOR_RAMP = [
  'var(--c-cash)',
  'var(--c-cash)',
  'var(--c-bonds)',
  'var(--c-real-estate)',
  'var(--c-real-estate)',
];
const VAR_COLOR = 'var(--c-other)';
const rampColor = (ramp: string[], v: number | 'var') => (v === 'var' ? VAR_COLOR : ramp[v]!);

// Rows from the apex down. `top`/`bottom` are the trapezoid edge widths (as a
// fraction of the full base). The top row starts at zero width, so the pyramid
// ends in a real point rather than a flat roof.
const ROWS: { seg: LevelId[]; top: number; bottom: number }[] = [
  { seg: ['exotic'], top: 0, bottom: 0.3 },
  { seg: ['stocks', 'property'], top: 0.3, bottom: 0.52 },
  { seg: ['funds'], top: 0.52, bottom: 0.76 },
  { seg: ['precaution'], top: 0.76, bottom: 1 },
];

/**
 * A tier's fill, and how strong it is allowed to be.
 *
 * The label of every tier is written on top of its own fill in `--ink`, and mixing a vivid
 * hue into `--surface` walks the ground towards the middle of the luminance scale, which
 * is exactly where ink holds least. The ceiling is the palette's own `--tint-max`, taken
 * down by the share below because that token is calibrated on the accents and the chart
 * hues need a little more room. `pyramidTint.test.ts` holds the whole grid at 4.5:1.
 */
const ACTIVE_SHARE = 0.76;
const RESTING_SHARE = 0.2;
const tint = (color: string, active: boolean) =>
  `color-mix(in srgb, ${color} calc(var(--tint-max) * ${active ? ACTIVE_SHARE : RESTING_SHARE}), var(--surface))`;

// Precompute each tier as an SVG polygon (viewBox 0 0 100 100) plus a label
// anchor at its centroid, so a real triangular pyramid renders with centered,
// never-clipped labels. The growth row is split into two half-trapezoids.
interface Tier {
  id: LevelId;
  split: boolean;
  points: string;
  lx: number;
  ly: number;
}
const GAP = 1.2;
const SPLIT_GAP = 0.8;
// A row sits at the height where the triangle reaches its own width, so the
// sides stay perfectly straight from the apex down and the top row is a real
// triangle. Rows therefore differ in height: the spire is the tallest.
const TIERS: Tier[] = ROWS.flatMap((row): Tier[] => {
  const y0 = row.top * 100 + GAP / 2;
  const y1 = row.bottom * 100 - GAP / 2;
  const tl = 50 - row.top * 50;
  const tr = 50 + row.top * 50;
  const bl = 50 - row.bottom * 50;
  const br = 50 + row.bottom * 50;
  if (row.seg.length === 1) {
    // In the spire the label sits low, where the triangle is wide enough for it.
    const ly = row.top === 0 ? y0 + (y1 - y0) * 0.72 : (y0 + y1) / 2;
    return [
      {
        id: row.seg[0]!,
        split: false,
        points: `${tl},${y0} ${tr},${y0} ${br},${y1} ${bl},${y1}`,
        lx: 50,
        ly,
      },
    ];
  }
  const cl = 50 - SPLIT_GAP;
  const cr = 50 + SPLIT_GAP;
  return [
    {
      id: row.seg[0]!,
      split: true,
      points: `${tl},${y0} ${cl},${y0} ${cl},${y1} ${bl},${y1}`,
      lx: (tl + cl + cl + bl) / 4,
      ly: (y0 + y1) / 2,
    },
    {
      id: row.seg[1]!,
      split: true,
      points: `${cr},${y0} ${tr},${y0} ${br},${y1} ${cr},${y1}`,
      lx: (cr + tr + br + cr) / 4,
      ly: (y0 + y1) / 2,
    },
  ];
});

export function InvestmentPyramid() {
  const { t } = useTranslation('advice');
  const [sel, setSel] = useState<LevelId>('precaution');
  const examples = t(`pyramid.levels.${sel}.examples`, { returnObjects: true }) as string[];
  const r = RATING[sel];
  const metrics = [
    {
      label: t('pyramid.risk'),
      value: t(`pyramid.levels.${sel}.risk`),
      color: rampColor(RISK_RAMP, r.risk),
    },
    {
      label: t('pyramid.liquidity'),
      value: t(`pyramid.levels.${sel}.liquidity`),
      color: rampColor(LIQ_RAMP, r.liq),
    },
    {
      label: t('pyramid.horizon'),
      value: t(`pyramid.levels.${sel}.horizon`),
      color: rampColor(HOR_RAMP, r.hor),
    },
  ];

  return (
    <Card>
      <div>
        <h2 className="font-display text-lg tracking-tight">{t('pyramid.title')}</h2>
        <p className="mt-0.5 text-sm text-ink-soft">{t('pyramid.subtitle')}</p>
      </div>

      {/* Pyramid on the left, detail of the selected tier on the right, so the
          two read side by side on a wide screen and stack on a narrow one. */}
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(280px,420px)_minmax(0,1fr)] lg:items-start">
        <div className="mx-auto w-full max-w-[420px]">
          <svg viewBox="0 0 100 100" className="block w-full">
            {TIERS.map((tier) => {
              const active = sel === tier.id;
              return (
                <g
                  key={tier.id}
                  onClick={() => setSel(tier.id)}
                  role="button"
                  aria-pressed={active}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSel(tier.id);
                    }
                  }}
                  className="cursor-pointer"
                >
                  <polygon
                    points={tier.points}
                    style={{
                      fill: tint(COLOR[tier.id], active),
                      stroke: active ? COLOR[tier.id] : 'transparent',
                      strokeWidth: 1.1,
                      transition: 'fill .15s',
                    }}
                  />
                  <text
                    x={tier.lx}
                    y={tier.ly}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={tier.id === 'exotic' ? 3.6 : tier.split ? 3.4 : 4.2}
                    style={{
                      fill: 'var(--ink)',
                      fontWeight: active ? 600 : 400,
                      pointerEvents: 'none',
                    }}
                  >
                    {t(`pyramid.levels.${tier.id}.short`)}
                  </text>
                </g>
              );
            })}
          </svg>
          {/* The residence is a choice, not a tier: it sits beside the pyramid so no one reads
              it as a rung to climb before the reserve. */}
          <button
            type="button"
            aria-pressed={sel === 'home'}
            onClick={() => setSel('home')}
            className="mt-3 w-full rounded-card border border-line px-3 py-2 text-left text-sm transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand"
            style={sel === 'home' ? { background: tint(COLOR.home, true) } : undefined}
          >
            <span className="block text-xs tracking-wider text-ink-faint uppercase">
              {t('pyramid.aside')}
            </span>
            <span className={sel === 'home' ? 'font-medium' : ''}>
              {t('pyramid.levels.home.short')}
            </span>
          </button>
        </div>

        {/* Detail panel for the selected tier */}
        <div className="@container flex h-full flex-col gap-3 rounded-card border border-line bg-surface-2/40 p-4">
          <div className="flex items-center gap-2">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ background: COLOR[sel] }}
            />
            <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t(`pyramid.levels.${sel}.tag`)}
            </span>
          </div>
          <h2 className="font-display text-xl tracking-tight">{t(`pyramid.levels.${sel}.name`)}</h2>
          <p className="text-sm text-ink-soft">{t(`pyramid.levels.${sel}.desc`)}</p>

          <div className="flex flex-wrap gap-2">
            {/* The rating is carried by the dot, not by the word. These ramps are made of
                chart hues, and a chart hue is a fill: painted as 12px text on the panel
                they read from 2.04:1 up. The dot keeps the reading at a glance, the word
                is body ink, and the pair says the same thing it said before. */}
            {metrics.map((m) => (
              <span
                key={m.label}
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs"
              >
                <span className="text-ink-faint">{m.label}</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <span
                    aria-hidden="true"
                    className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: m.color }}
                  />
                  {m.value}
                </span>
              </span>
            ))}
          </div>

          <ul className="mt-1 flex flex-col gap-1.5">
            {examples.map((ex, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-ink-soft">
                <span
                  className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ background: COLOR[sel] }}
                />
                {ex}
              </li>
            ))}
          </ul>

          {/* What the tier is for, what has to come first, and the usual mistake:
            the panel is the reading matter, the pyramid is only the index. */}
          <dl className="mt-2 grid gap-4 border-t border-line pt-4 @xl:grid-cols-3">
            {(
              [
                ['roleLabel', 'role'],
                ['beforeLabel', 'before'],
                ['watchLabel', 'watch'],
              ] as const
            ).map(([labelKey, field]) => (
              <div key={field} className="flex flex-col gap-1">
                <dt className="font-medium text-xs tracking-wider text-ink-faint uppercase">
                  {t(`pyramid.${labelKey}`)}
                </dt>
                <dd className="text-sm leading-relaxed text-ink-soft">
                  {t(`pyramid.levels.${sel}.${field}`)}
                </dd>
              </div>
            ))}
          </dl>
          <CrossRefs refs={PYRAMID_CROSS_REFS[sel] ?? []} className="mt-1" />
        </div>
      </div>
    </Card>
  );
}

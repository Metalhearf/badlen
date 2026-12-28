import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, Tooltip, Treemap } from 'recharts';
import { ChartFrame } from './ChartFrame';
import { partsData } from '../lib/chartData';
import {
  accountCategoryOf,
  apportionPercents,
  isLiabilityAccount,
  splitAllocation,
  type AssetClass,
} from '@badlen/shared';
import { Card, Chip, ScrollingLegend, Select } from './ui';
import { DonutTooltip } from './DonutTooltip';
import { InfoDot } from './HoverCard';
import { IconPie, IconGrid } from './icons';
import { formatEur, formatPercent } from '../lib/format';
import { useLabelInk, type LabelInk } from '../lib/labelInk';
import { useInGhost } from './ghost/GhostPage';
import { Money, usePrivacyFormat } from '../lib/privacy';
import { useActiveSegment } from '../lib/useActiveSegment';
import { useUrlChoice } from '../lib/urlState';
import {
  ASSET_CLASS_COLOR,
  assetClassLabel,
  categoryLabel,
  CATEGORY_COLOR,
  PALETTE,
} from '../lib/assetClasses';

interface AllocAccount {
  id: string;
  name: string;
  type: string;
  assetClass: AssetClass;
  valueEur: string;
  /** Read only by the "type" grouping; see `keyOf`. */
  realEstateKind?: string | null;
}
interface Segment {
  key: string;
  label: string;
  value: number;
  pct: number;
  color: string;
}
type Grouping = 'actif' | 'type' | 'classe';

const GROUP_LABEL_KEY: Record<Grouping, string> = {
  actif: 'allocation.groupByAsset',
  type: 'allocation.groupByType',
  classe: 'allocation.groupByClass',
};

/**
 * Ring segments plus what the ring cannot draw, for one grouping.
 *
 * The rule, what an asset is, what the shares divide by, what happens to a balance in the
 * red, comes from `splitAllocation`, the same call the API makes. A second implementation
 * here would be free to disagree with it.
 */
function buildSegments(
  accounts: AllocAccount[],
  group: Grouping,
): { grossAssets: number; segments: Segment[]; overdrawn: Segment[] } {
  const keyOf = (a: AllocAccount) => {
    if (group === 'actif') return a.id;
    // The same filing the wealth list uses, and for the reason written on it: this ring
    // and that list are on one screen, and a share of paper real estate cannot be its own
    // category in one and a house in the other.
    return group === 'type' ? accountCategoryOf(a) : a.assetClass;
  };
  const split = splitAllocation(
    accounts.map((a) => ({
      key: keyOf(a),
      valueEur: a.valueEur,
      liability: isLiabilityAccount(a.type),
    })),
  );

  const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
  const label = (key: string) => {
    if (group === 'actif') return nameOf.get(key) ?? key;
    return group === 'type' ? categoryLabel(key) : assetClassLabel(key);
  };
  // The legend is a column of shares under a ring that is all of the assets, so they have
  // to add up to a hundred, which rounding each on its own does not guarantee.
  // `apportionPercents` is the one rule for that, applied to the drawn shares only. The
  // arcs are drawn from `value`, so what the ring shows is untouched by this.
  const decorate = (
    shares: { key: string; valueEur: string; pct: number }[],
    color: (key: string, index: number) => string,
    apportion = false,
  ): Segment[] => {
    const shown = apportion ? apportionPercents(shares.map((s) => s.pct)) : null;
    return shares.map((s, i) => ({
      key: s.key,
      label: label(s.key),
      value: Number(s.valueEur),
      pct: shown ? shown[i]! : s.pct,
      color: color(s.key, i),
    }));
  };

  return {
    grossAssets: Number(split.grossAssets),
    segments: decorate(
      split.assets,
      (key, i) => {
        if (group === 'actif') return PALETTE[i % PALETTE.length]!;
        return group === 'type'
          ? (CATEGORY_COLOR[key] ?? 'var(--c-other)')
          : ASSET_CLASS_COLOR[key as AssetClass];
      },
      true,
    ),
    overdrawn: decorate(split.overdrawn, () => 'var(--negative)'),
  };
}

export function AllocationCard({
  accounts,
  netWorth,
  className,
}: {
  accounts: AllocAccount[];
  /** Current valuation, for the one line naming the gap with net worth. */
  netWorth?: { gross: string; liabilities: string; net: string };
  className?: string;
}) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const [group, setGroup] = useState<Grouping>('classe');
  const [view, setView] = useUrlChoice('vue', { pie: 'anneau', treemap: 'mosaique' }, 'pie');
  const inGhost = useInGhost();
  const { active, dim, highlight } = useActiveSegment();
  const labelInk = useLabelInk();

  const { grossAssets, segments, overdrawn } = useMemo(
    () => buildSegments(accounts, group),
    [accounts, group],
  );
  // The gap the ring does not show: everything net worth deducts from the assets.
  const gap = netWorth ? Number(netWorth.gross) - Number(netWorth.net) : 0;
  // The blocks are painted in the hue itself, so the label is written on the hue itself.
  const hueOf = new Map(segments.map((s) => [s.key, s.color]));
  // Past six entries the legend takes as many columns as fit at 340px each, so a name keeps
  // room to be read; a row too narrow for amount and name alike gives up the amount first.
  const twoCols = segments.length > 6;

  return (
    <Card className={`@container flex animate-rise flex-col ${className ?? ''}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {/* The title and its mark are one item of the wrapping row, not two: the row
            below still has to be able to drop under them whole at a narrow width,
            which it cannot do if the mark is a third item free to wrap on its own.
            The note the mark carries only exists when there is a gap to explain --
            without a debt there is no difference between the ring and net worth, and
            a permanent mark would open on an explanation of nothing. */}
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="font-display text-lg tracking-tight">{t('allocation.title')}</h2>
          {gap > 0 && (
            <InfoDot
              text={t('allocation.gapNote', {
                amount: pf.amount(formatEur(gap, { decimals: 0 })),
              })}
              title={t('allocation.title')}
            />
          )}
        </div>
        {/* The row wraps under its title when it must, but wrapping alone left the
            pair at the width of its contents: half the dashboard is narrower than
            that, and the two view buttons sat past the right edge of the page. */}
        <div className="flex min-w-0 items-center gap-2">
          <Select
            value={group}
            onChange={setGroup}
            ariaLabel={t('allocation.groupLabel')}
            options={(Object.keys(GROUP_LABEL_KEY) as Grouping[]).map((g) => ({
              value: g,
              label: t(GROUP_LABEL_KEY[g]),
            }))}
          />
          {/* 28px square each, and the two of them 4px apart: the smallest pair of
              targets on Synthèse. Same 36px floor as the rest of the shell, for a
              coarse pointer only, so the pair keeps its compact look beside the
              grouping select wherever a pointer is the tool.

              The frame is this card's own and the chips inside it are the app's, which
              is the whole point: this pair and the wealth curve's two controls sit on
              one screen asking the same kind of question, and drawing each by hand makes
              three drawings of it. A hand-written pair names its choice with a
              `--surface-2` fill, which is 1.06:1 against the card it sits on and so says
              nothing at all; `Chip` says what it does instead and why.

              The frame goes under a coarse pointer, as `ViewToggle`'s does and for the
              same reason: its border and its `p-0.5` sit outside the chips' floor and
              would make this pair six taller than the select it shares a row with. */}
          <div
            className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5 pointer-coarse:border-0 pointer-coarse:bg-transparent pointer-coarse:bg-none pointer-coarse:p-0"
            role="group"
            aria-label={t('allocation.viewLabel')}
          >
            <Chip
              icon
              active={view === 'pie'}
              aria-pressed={view === 'pie'}
              onClick={() => setView('pie')}
              aria-label={t('allocation.viewPie')}
            >
              <IconPie width={16} height={16} />
            </Chip>
            <Chip
              icon
              active={view === 'treemap'}
              aria-pressed={view === 'treemap'}
              onClick={() => setView('treemap')}
              aria-label={t('allocation.viewTreemap')}
            >
              <IconGrid width={16} height={16} />
            </Chip>
          </div>
        </div>
      </div>

      <div className="relative h-44">
        {view === 'pie' && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            {/* Not "total": this is the assets only, and the net worth shown next to
                it is a different, smaller number.

                It is the sum of the arcs drawn below and not `netWorth.gross`, which is
                the same figure counted over positions rather than over accounts. The two
                differ by the rounding of each account to the cent (a cent, measured on a
                whole portfolio) and, on an account that nets an asset against a debt of
                its own, by the whole of that debt. The centre of a ring has to be the
                total of the ring. */}
            <span className="text-[0.6rem] max-md:text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('allocation.assets')}
            </span>
            <span className="tnum font-display text-base leading-none tracking-tight">
              <Money>{formatEur(grossAssets, { compact: true })}</Money>
            </span>
          </div>
        )}
        {inGhost ? (
          // The ring where recharts draws it, without recharts: see ChartFrame.
          <svg className="size-full" aria-hidden>
            <circle cx="50%" cy="50%" r={63} fill="none" stroke="var(--ink)" strokeWidth={22} />
          </svg>
        ) : (
          <ChartFrame
            className="h-full"
            name={t('allocation.title')}
            data={partsData(
              segments.map((s) => ({ label: s.label, value: s.value })),
              [t('common:chart.category'), t('common:chart.amount')],
              (v) => formatEur(v),
            )}
          >
            {view === 'pie' ? (
              <PieChart>
                <Pie
                  data={segments}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={74}
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={false}
                  /* recharts hands the group holding the slices a `tabindex="0"` of its
                   own, on top of the one it puts on the `<svg>`: a second stop on the
                   same drawing, announced "group" with no name, since the reader has
                   no way into the slices from it (they carry `tabindex="-1"`). The
                   ring is named on the `<svg>` above, so this one is only a stop to
                   press `Tab` out of. */
                  rootTabIndex={-1}
                >
                  {segments.map((s) => (
                    <Cell
                      key={s.key}
                      fill={s.color}
                      fillOpacity={dim(s.key)}
                      {...highlight(s.key)}
                    />
                  ))}
                </Pie>
                <Tooltip isAnimationActive={false} content={<DonutTooltip />} />
              </PieChart>
            ) : (
              /* `segKey`, not `key`: React eats a prop of that name before any content
               element can read it, so every block compared its own name to
               `undefined`, decided it was not the hovered one, and the whole treemap
               greyed out together instead of lighting one block. */
              <Treemap
                data={segments.map((s) => ({ ...s, segKey: s.key, size: s.value }))}
                dataKey="size"
                isAnimationActive={false}
                /* No `stroke`: recharts hands it to the content element, which draws the
                 rectangles itself and never read it, so what separated two blocks was
                 nothing at all. `CELL_GAP` is the separation now, and it is a gap
                 rather than a line, so it holds on any ground. */
                content={
                  <TreeCell
                    dim={dim}
                    money={(v) => pf.amount(formatEur(v, { compact: true }))}
                    ink={(key) => labelInk(hueOf.get(key) ?? '')}
                  />
                }
              >
                <Tooltip isAnimationActive={false} content={<DonutTooltip />} />
              </Treemap>
            )}
          </ChartFrame>
        )}
      </div>

      {/* Repeated legend, always readable even when blocks are tiny */}
      <ScrollingLegend className="mt-4">
        <ul
          className={
            twoCols
              ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,21.25rem),1fr))] gap-x-5 gap-y-1.5'
              : 'space-y-1.5'
          }
        >
          {segments.map((s) => (
            <li
              key={s.key}
              {...highlight(s.key)}
              className={`@container/row flex items-center gap-2 rounded px-1 py-0.5 text-sm transition-colors pointer-coarse:min-h-9 ${
                active === s.key ? 'bg-surface-2' : ''
              }`}
              style={{ opacity: dim(s.key) }}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              {/* This card is a narrow column, so the row cannot hold a long class
                name, a share and a full amount at once. The share is what an
                allocation is read for, the amount is abbreviated, and the name
                keeps its full form one hover away (and in the chart tooltip). */}
              <span className="min-w-0 flex-1 truncate text-ink-soft" title={s.label}>
                {s.label}
              </span>
              {/* A minimum, not a width, and that is the whole fix. Both columns hold
                figures whose length is not bounded by the class that sizes
                them: `290,3 k€` in the old mono figures ran past 64px at 14px,
                and a fixed 64px box clipped the euro sign clean off at 390px and at
                768px alike. As minima they still line the two columns up down the
                list, which is what the fixed widths were for, and give way to the
                figure when one runs long. The name is the flexible column and
                already truncates with its full form in a `title`, so the row cannot
                grow past the card either way. */}
              <span className="min-w-14 shrink-0 whitespace-nowrap text-right tnum text-ink-faint">
                {formatPercent(s.pct)}
              </span>
              <span className="min-w-16 shrink-0 whitespace-nowrap text-right tnum text-ink @max-[15rem]/row:hidden">
                <Money>{formatEur(s.value, { compact: true })}</Money>
              </span>
            </li>
          ))}

          {/* An account in the red cannot be an arc, but it is not dropped either:
            it keeps its real amount and its negative share of the assets, below
            the ring's own rows. */}
          {overdrawn.map((s) => (
            <li
              key={s.key}
              title={t('allocation.overdrawnHint')}
              className="flex items-center gap-2 rounded border-t border-line px-1 pb-0.5 pt-1.5 text-sm"
            >
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full border"
                style={{ borderColor: s.color }}
              />
              <span className="min-w-0 flex-1 truncate text-ink-soft" title={s.label}>
                {s.label}
              </span>
              <span className="min-w-14 shrink-0 whitespace-nowrap text-right tnum text-negative">
                {formatPercent(s.pct)}
              </span>
              <span className="min-w-16 shrink-0 whitespace-nowrap text-right tnum text-negative">
                <Money>{formatEur(s.value, { compact: true })}</Money>
              </span>
            </li>
          ))}
        </ul>
      </ScrollingLegend>
    </Card>
  );
}

/**
 * The gutter between two blocks, and the one place it is written.
 *
 * Recharts lays its rectangles edge to edge, so the separation is drawn here, by
 * insetting every block by half of this on each of its sides. One number is then the
 * whole answer, between two blocks and at the outer edge of the chart alike, and
 * moving it is an edit of this line and of nothing else. 4px is a starting point the
 * owner chose, not a measurement.
 */
const CELL_GAP = 4;

/** Room between a block's edge and the words written inside it. */
const CELL_PAD = 6;

const NAME_SIZE = 11;
const FIGURES_SIZE = 10;
/**
 * Baselines from the top of the block, for an ascent of about 0.78 of the size.
 *
 * Fifteen apart rather than the twelve a line of this size would take: the pair is read
 * over a colour, where two lines set solid run together.
 */
const NAME_BASELINE = 15;
const FIGURES_BASELINE = 30;
/** The shortest block each line can be written in, descender, halo and a little air included. */
const NAME_MIN_HEIGHT = 21;
const FIGURES_MIN_HEIGHT = 36;

/**
 * The air kept around a label, which is also the padding of the veil under it.
 *
 * It was a halo until 2026-10-20: a stroke of `--ink` painted under every glyph, which
 * gave the pair a ground the palette owned but read as an outline rather than as a
 * label. The ink is chosen against the block instead (`useLabelInk`), and this is what
 * is left of it.
 */
const LABEL_PAD = 3;

/** The top of the veil, just above the name's ascender at `NAME_BASELINE`. */
const VEIL_TOP = 4;

/**
 * How wide a glyph of IBM Plex Sans is, as a share of its type size.
 *
 * An estimate, because SVG has no `text-overflow` and nothing here may measure text at
 * layout time: it decides what a block can hold, and never places anything.
 *
 * `getComputedTextLength` on the names this actually draws, at 11px semibold, on
 * 2026-09-20: 0.456 (`Liquidités`) to 0.537 (`Crowdlending`) for the mixed-case names,
 * and 0.638 for `PEA`, which is three capitals. 0.58 therefore cuts a mixed-case name
 * a glyph or two early, the safe direction, and a name in capitals long enough to
 * run past its block meets the clip rather than the block next door.
 */
const GLYPH_WIDTH = 0.58;

/** Under this many kept glyphs an ellipsis is all there is left to read, so nothing is drawn. */
const MIN_GLYPHS = 4;

const textWidth = (text: string, size: number) => text.length * size * GLYPH_WIDTH + LABEL_PAD;

/**
 * The name as it fits in `room` pixels: whole, cut with an ellipsis, or not at all.
 *
 * A label that does not fit has to behave deliberately rather than run over its block
 * and into its neighbour's.
 */
function fitName(name: string, room: number): string | null {
  if (textWidth(name, NAME_SIZE) <= room) return name;
  let kept = name;
  while (kept.length > 0 && textWidth(`${kept}…`, NAME_SIZE) > room) kept = kept.slice(0, -1);
  // Without this a cut lands on the separator of a composed name and writes
  // `Actions /…` or `Compte-…`, which reads as a mistake rather than as a name cut short.
  kept = kept.replace(/[\s\p{P}]+$/u, '');
  return kept.length >= MIN_GLYPHS ? `${kept}…` : null;
}

/**
 * What a block of this inner size can hold, in the order the owner asked for: the
 * category, then its amount and its share.
 *
 * Exported for `AllocationCard.test.tsx`: recharts draws nothing under jsdom, where a
 * `ResponsiveContainer` measures zero, so the one testable form of this decision is the
 * decision itself.
 *
 * Two rules hold the pair together. A block with no room for the category shows no
 * label at all, because the second line without the first is an amount belonging to
 * nothing. And the figures line is dropped rather than cut: a truncated amount is a
 * wrong amount, where a truncated name is still a name.
 *
 * `name` is allowed to be missing because recharts draws the root of the tree through
 * the same content element as the blocks, and that node carries neither a name nor a
 * share. Reading its name crashed the whole dashboard.
 */
export function cellLabel(
  inner: { width: number; height: number },
  name: string | undefined,
  figures: string | null,
): { name: string; figures: string | null } | null {
  const room = inner.width - 2 * CELL_PAD;
  if (!name || inner.height < NAME_MIN_HEIGHT) return null;
  const fitted = fitName(name, room);
  if (fitted === null) return null;
  const roomForFigures =
    figures !== null &&
    inner.height >= FIGURES_MIN_HEIGHT &&
    textWidth(figures, FIGURES_SIZE) <= room;
  return { name: fitted, figures: roomForFigures ? figures : null };
}

interface CellProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  label?: string;
  pct?: number;
  color?: string;
  root?: unknown;
  /** The one dimming rule, handed down rather than recomputed from `active`. */
  dim?: (key: string) => number;
  /** The amount as the reader is allowed to see it, handed down for the same reason. */
  money?: (value: number) => string;
  /** What to write the label with on this block's own hue; see `useLabelInk`. */
  ink?: (key: string) => LabelInk;
  payload?: Segment;
}

/**
 * One block of a treemap, wherever the app draws one.
 *
 * Shared rather than copied because what is hard here is the label: the hue under it is
 * whichever `--c-*` the reader's own holdings land on, and no fixed ink clears 4.5:1
 * against all of them. The caller's `ink` is the answer, and `treemapLabel.test.ts`
 * measures it; a second drawing of a block would be a second answer nobody measured.
 *
 * Recharts passes node fields at the top level; `dim` comes from our closure element.
 */
function TreeCell(props: CellProps) {
  const { x = 0, y = 0, width = 0, height = 0, dim } = props;
  const seg = props as unknown as Segment & { segKey?: string };
  const clip = useId();
  const opacity = dim?.(seg.segKey ?? '') ?? 1;
  const inset = CELL_GAP / 2;
  const box = {
    x: x + inset,
    y: y + inset,
    width: Math.max(0, width - CELL_GAP),
    height: Math.max(0, height - CELL_GAP),
  };
  // The share is written to the unit and the amount abbreviated: a block is not the
  // place the allocation is read to the tenth, the legend under it and the bubble on
  // hover both carry the full figures.
  const figures =
    props.pct === undefined
      ? null
      : `${props.money?.(seg.value) ?? ''} · ${formatPercent(props.pct, 0)}`;
  const label = cellLabel(box, seg.label, figures);
  const written = props.ink?.(seg.segKey ?? '') ?? { fill: 'var(--ink)', veil: true };
  return (
    <g>
      {/* The block clips its own label. The fit above cuts a name to an estimate of its
          width, and an estimate that is off by a glyph would otherwise put a letter in
          the gutter or in the neighbouring block. */}
      <clipPath id={clip}>
        <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={4} />
      </clipPath>
      {/* `'none'` and not the missing fill: recharts draws the root of the tree through
          this same element and that node carries no colour, so an absent `fill` left a
          black rectangle the whole size of the chart under every block. Opaque blocks hid
          it; a block painted in a tint of its hue composited over it and came out dark. */}
      <rect {...box} rx={4} fill={seg.color ?? 'none'} fillOpacity={opacity} />
      {label && (
        // Left under the 12px floor, with the chart axes and for the same reason: these
        // lines are drawn inside a treemap cell, and `cellLabel` above only lets them
        // out once the block is tall and wide enough to hold them whole. Raising the
        // sizes would raise those thresholds with them, which hides labels rather than
        // enlarging them, and that is a decision about the chart, not about the text
        // floor. Figures in the sans rather than the mono, as every axis tick of the app
        // already is.
        <g clipPath={`url(#${clip})`} fill={written.fill}>
          {/* Only where the hue leaves neither ink above 4.5:1, which is a mid-luminance
              block: there the label is given a ground of its own rather than an outline. */}
          {written.veil && (
            <rect
              x={box.x + CELL_PAD - LABEL_PAD}
              y={box.y + VEIL_TOP}
              width={
                Math.max(
                  textWidth(label.name, NAME_SIZE),
                  label.figures ? textWidth(label.figures, FIGURES_SIZE) : 0,
                ) + LABEL_PAD
              }
              height={(label.figures ? FIGURES_BASELINE : NAME_BASELINE) + LABEL_PAD - VEIL_TOP}
              rx={3}
              fill="var(--surface)"
            />
          )}
          <text
            x={box.x + CELL_PAD}
            y={box.y + NAME_BASELINE}
            fontSize={NAME_SIZE}
            fontWeight={600}
          >
            {label.name}
          </text>
          {label.figures && (
            <text x={box.x + CELL_PAD} y={box.y + FIGURES_BASELINE} fontSize={FIGURES_SIZE}>
              {label.figures}
            </text>
          )}
        </g>
      )}
    </g>
  );
}

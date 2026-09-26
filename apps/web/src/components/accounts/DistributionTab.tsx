import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Cell, Pie, PieChart, Tooltip } from 'recharts';
import {
  apportionPercents,
  hasCashPocket,
  isLiabilityCategory,
  splitAllocation,
  subtractAmounts,
} from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { LoadError } from '../LoadError';
import type { AccountRow } from '../../lib/accounts';
import type { PositionRow, PositionsData } from '../../lib/positions';
import { formatEur, formatPercent } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { ASSET_CLASS_COLOR, CATEGORY_COLOR } from '../../lib/assetClasses';
import { Card, Loading } from '../ui';
import { DonutTooltip } from '../DonutTooltip';
import type { AccountCategoryGroup } from './categories';
import { ChartFrame } from '../ChartFrame';

/**
 * The ring, at both levels: what the row under it lists, as shares of one whole.
 *
 * A category divides into its accounts, an account into the lines it holds. One ring
 * and one legend for the two, because they are one question a level apart, and the
 * ring is the product's ring: the same donut, the same hover and the same tooltip as
 * the allocation on Synthèse. A third pie drawn its own way would be an inconsistency
 * two clicks wide.
 *
 * The one place this legend parts from that one is the row, which puts the name on a
 * line of its own and the share and the amount under it. What it divides is what makes
 * the difference: the allocation on Synthèse names asset classes, a closed set of
 * translated labels that fit a single line at every width, while these are names the
 * reader typed -- and at 272 px of column, which is what `DETAIL_BAND` leaves this card
 * between 1030 and 1600 px of window, a one-line row left 56 px to a name needing 133.
 * See `DETAIL_BAND` in `DetailRows.tsx` for the two prices that were compared.
 *
 * A whole made of one part is still drawn, and the full disc is the answer: it says at
 * a glance that this reader has one account open in the category, which is a thing
 * worth knowing. A disc of one slice teaches that count, and a reader comparing
 * categories reads a full disc against a split one faster than they read two
 * paragraphs.
 *
 * What this row still refuses to draw is what would be a lie rather than a triviality:
 * a whole worth nothing has no shares to divide, and a share of a debt cannot be a
 * negative arc. Each of those is a sentence here, and each names the thing it is about.
 */

/** One thing to divide, before anything is known about whether it can be a slice. */
interface DistributionItem {
  key: string;
  label: string;
  /** A decimal string, or null when nothing values it at all. */
  amount: string | null;
  /** Why it can be no slice, when the caller already knows the reason. */
  reason?: string;
}

/** A drawable share: an arc, a legend row, and how solid both are drawn. */
interface Slice {
  key: string;
  label: string;
  value: number;
  pct: number;
  shade: number;
  /** The shares folded into this one, when it is the tail of the ring. */
  folded?: { count: number; names: string };
}

/** Something the ring could not draw, kept on screen with the reason it could not. */
interface Aside {
  key: string;
  label: string;
  amount: string | null;
  reason: string;
}

interface Distribution {
  slices: Slice[];
  aside: Aside[];
  /** What the ring divides: the sum of its own arcs, never the heading's figure. */
  total: number;
}

/**
 * How many arcs the ring draws before it folds the rest into one.
 *
 * The slices of one category are shades of that category's single colour (see
 * `shadeAt`), so the ramp has to span them: eight steps are still told apart at a
 * glance, twenty are one smear. Folding the tail is what the expenses donut already
 * does when it runs out of palette, for the same reason and with the same wording.
 */
const MAX_SLICES = 8;

/**
 * How solid the i-th slice is drawn, over the one hue its group already has.
 *
 * This is the whole colour rule of the ring, and it exists because the obvious
 * alternative is wrong here. The accounts of a category share an asset class, so
 * colouring them by class paints the three accounts of "Actions & Fonds" in one
 * green; colouring them from a rotating palette paints the CTO purple in the ring
 * and green in the list beside it, which is two colour systems for one account on
 * one screen. So the hue is the group's own, the same one its card carries on the
 * list and its dot carries in the table beside it, and the slices are shades of it,
 * darkest first, so the ramp falls the same way the legend is ordered.
 */
function shadeAt(index: number, count: number): number {
  const FAINTEST = 0.34;
  if (count <= 1) return 1;
  return 1 - (index / (count - 1)) * (1 - FAINTEST);
}

/**
 * The items sorted into what the ring can draw and what it cannot.
 *
 * `splitAllocation` decides which is which, and it is the same call the allocation on
 * Synthèse makes: one rule about what counts as a positive share and what its
 * denominator is, so two rings of the same wealth can never disagree. Debts pass
 * through it negated, which is what `owed` means below: their shares are shares of
 * what is owed, and every one of them is positive again in that frame.
 */
function buildDistribution(
  items: DistributionItem[],
  {
    owed,
    redReason,
    zeroReason,
    maxSlices,
  }: { owed: boolean; redReason: string; zeroReason: string; maxSlices?: number },
): Distribution {
  const known = items.filter((it) => it.amount !== null);
  const facing = (amount: string) => (owed ? subtractAmounts('0', amount) : amount);
  const split = splitAllocation(known.map((it) => ({ key: it.key, valueEur: facing(it.amount!) })));

  const byKey = new Map(items.map((it) => [it.key, it]));
  const labelOf = (key: string) => byKey.get(key)?.label ?? key;

  const drawn = split.assets.map((share, index) => ({
    key: share.key,
    label: labelOf(share.key),
    value: Number(share.valueEur),
    pct: share.pct,
    shade: shadeAt(index, Math.min(split.assets.length, MAX_SLICES)),
  }));

  // Everything a slice cannot say: the caller's own reason where it had one (a line
  // with no price, one declared worthless), and otherwise the two this function can
  // tell apart on its own. Ordered like the items were, so the reader finds them
  // where the list one row down puts them.
  const drawnKeys = new Set(split.assets.map((s) => s.key));
  const redKeys = new Set(split.overdrawn.map((s) => s.key));
  const aside = items
    .filter((it) => !drawnKeys.has(it.key))
    .map<Aside>((it) => ({
      key: it.key,
      label: it.label,
      amount: it.amount,
      reason: it.reason ?? (redKeys.has(it.key) ? redReason : zeroReason),
    }));

  return { slices: shown(fold(drawn, maxSlices)), aside, total: Number(split.grossAssets) };
}

/**
 * The shares as the legend prints them, adding up to what the ring is the whole of.
 *
 * Rounded here rather than at each `formatPercent` call, and after the tail has been
 * folded, so the arc that stands for several shares is one share as far as the
 * apportionment is concerned. Same rule as the allocation on Synthèse, and it has to
 * be: the two rings answer one question a level apart.
 */
function shown(slices: Slice[]): Slice[] {
  const pcts = apportionPercents(slices.map((s) => s.pct));
  return slices.map((s, i) => ({ ...s, pct: pcts[i]! }));
}

/** The tail of the ring as one arc, named by how many shares it holds. */
function fold(slices: Slice[], max = MAX_SLICES): Slice[] {
  if (slices.length <= max) return slices;
  const head = slices.slice(0, max - 1);
  const tail = slices.slice(max - 1);
  return [
    ...head,
    {
      key: '__tail__',
      label: '',
      value: tail.reduce((sum, s) => sum + s.value, 0),
      pct: tail.reduce((sum, s) => sum + s.pct, 0),
      shade: shadeAt(max - 1, max),
      folded: { count: tail.length, names: tail.map((s) => s.label).join(', ') },
    },
  ];
}

/**
 * One category divided into its accounts.
 *
 * The debts get their own frame rather than an empty tab: a loan's share of the
 * assets is a negative arc nothing can draw, but its share of what is owed is an
 * ordinary one, and that is the only question this row can answer under "Passifs".
 * The note under the ring says which of the two the reader is looking at.
 */
export function CategoryDistribution({
  group,
  headerAside,
}: {
  group: AccountCategoryGroup;
  /** The selector, when this card is one of two readings of the same question. */
  headerAside?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const owed = isLiabilityCategory(group.key);

  const items = useMemo(
    () => group.accounts.map((a) => ({ key: a.id, label: a.name, amount: a.valueEur })),
    [group.accounts],
  );

  return (
    <DistributionCard
      title={t('accounts.dist.accountsTitle')}
      base={CATEGORY_COLOR[group.key] ?? 'var(--c-other)'}
      headerAside={headerAside}
      items={items}
      owed={owed}
      empty={t('accounts.categoryEmpty')}
      nothing={t('accounts.dist.nothingAccounts')}
      note={owed ? t('accounts.dist.owedNote') : null}
    />
  );
}

/**
 * One account divided into the lines it holds.
 *
 * The lines come from the same `positions` answer the Lignes tab reads, filtered the
 * same way: one computation of what a line is worth, whichever tab is asking. The
 * ring divides the lines and says so, which matters on an account that also carries a
 * balance stated by hand, since that balance is part of the figure in the heading and
 * of none of the arcs.
 */
export function AccountDistribution({
  account,
  headerAside,
}: {
  account: AccountRow;
  /** The selector, when this card is one of two readings of the same question. */
  headerAside?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.positions(),
    queryFn: () => api.get<PositionsData>('/positions'),
  });

  const items = useMemo(() => {
    const lines = (data?.positions ?? [])
      .filter((p) => p.accountId === account.id)
      .map<DistributionItem>((p) => ({
        key: p.id,
        label: p.name,
        amount: p.value === null ? null : String(p.value),
        reason: lineReason(p, t),
      }));
    /* The cash is a share like any other. It used to be outside the ring and named in a
       footnote under it, which made this ring divide a whole nobody could add up on
       screen: the heading said one figure and the arcs another. */
    if (!hasCashPocket(account.type)) return lines;
    const cash = account.cashEur;
    if (!cash || Number(cash) === 0) return lines;
    return [...lines, { key: 'cash', label: t('accounts.cash.title'), amount: cash }];
  }, [data, account, t]);

  if (isError && !data) {
    return (
      <Card>
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      </Card>
    );
  }

  if (isLoading || !data) {
    return (
      <Card>
        <Loading label={t('loading')} />
      </Card>
    );
  }

  return (
    <DistributionCard
      title={t('accounts.dist.linesTitle')}
      base={ASSET_CLASS_COLOR[account.assetClass]}
      items={items}
      owed={false}
      empty={t('accounts.noLines')}
      nothing={t('accounts.dist.nothingLines')}
      // What the shares leave out, named as the account itself names it: cash on an
      // envelope that holds a pocket, a stated balance anywhere else.
      headerAside={headerAside}
      /* The footnote said what the shares left out. With the cash inside the ring there
         is nothing left out on an envelope that holds one, so it goes: a note about an
         omission that no longer happens is a note that teaches a false caveat. */
      note={
        account.balanceAsOf === null || hasCashPocket(account.type)
          ? null
          : t('accounts.dist.linesOnly')
      }
    />
  );
}

/**
 * Why a line weighs nothing, when that is already known about it: the same three
 * answers the Lignes tab gives beside the same line, in the same words.
 */
function lineReason(line: PositionRow, t: TFunction<'wealth'>): string | undefined {
  if (line.worthlessAt) return t('freshness.worthless');
  if (line.price !== null) return undefined;
  if (line.quoteCurrency) return t('freshness.quotedIn', { currency: line.quoteCurrency });
  return t('freshness.noPrice');
}

/**
 * The ring, its legend, and the sentences that replace them when a ring would lie.
 *
 * The heading stays whatever the answer is, so a reader who reached this row is told
 * what it is about before being told why it holds no circle.
 */
export function DistributionCard({
  title,
  base,
  items,
  owed,
  empty,
  nothing,
  note,
  headerAside,
  colorOf,
  maxSlices,
}: {
  title: string;
  /** The hue the group already has elsewhere on this screen; the slices are shades of it. */
  base: string;
  items: DistributionItem[];
  /** True when the whole is a debt, and the shares are shares of what is owed. */
  owed: boolean;
  /** Nothing to divide at all: no account, no line. */
  empty: string;
  /** Things to divide, none of which weighs anything. */
  nothing: string;
  note: string | null;
  /** The selector that swaps this reading of "how is it split" for the other one. */
  headerAside?: ReactNode;
  /**
   * A colour per slice, where the parts are not siblings inside one group.
   *
   * The shades of `base` are right for the accounts of a category and the lines of an
   * account: they share a class, and the ramp says so. Sectors do not — technology and
   * healthcare are not two shades of one thing — and the bars this view replaces gave
   * them the rotating palette. Passing that same palette keeps a reader's colour for a
   * sector the same before and after the change.
   */
  colorOf?: (key: string, index: number) => string;
  /**
   * How many arcs before the tail is folded into one, when the caller knows better than
   * the eight this card defaults to.
   *
   * The sector view passes four, which is the number the bars it replaces drew and for
   * the reason written where they were: three named sectors is what a reader holds, and
   * the fourth onward is what a fund is diversified into rather than what it is made of.
   * Folding here rather than before the call is what keeps "les autres" at the end of the
   * legend: this card sorts its parts by weight, and a tail worth 42 % handed in as an
   * ordinary item sorts to the top, where it reads as the largest sector.
   */
  maxSlices?: number;
}) {
  const { t } = useTranslation('wealth');
  const [active, setActive] = useState<string | null>(null);

  const dist = useMemo(
    () =>
      buildDistribution(items, {
        owed,
        redReason: t('accounts.dist.inTheRed'),
        zeroReason: t('accounts.dist.worthNothing'),
        maxSlices,
      }),
    [items, owed, t, maxSlices],
  );

  const opacityOf = (slice: Slice) => slice.shade * (active && active !== slice.key ? 0.35 : 1);

  const ring = dist.slices.length > 0;

  return (
    // A column when there is a ring, so the ring and its legend can be told to spend the
    // height the row hands this card rather than to sit at the top of it. This card shares
    // that height with the curve beside it (`DETAIL_BAND`), and which of the two asks for
    // more is not fixed: at 1280 the curve is the taller on all four perimeters measured,
    // at 1920 its text wraps less and the ring is the taller on the two holding securities.
    <Card className={ring ? '@container flex flex-col' : undefined}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-lg tracking-tight">{title}</h2>
        {headerAside}
      </div>

      {items.length === 0 ? (
        <p className="measure-line text-sm text-ink-soft">{empty}</p>
      ) : dist.slices.length === 0 ? (
        <p className="measure-line text-sm text-ink-soft">{nothing}</p>
      ) : (
        /* The width this row splits on is the card's own and not the viewport's: the
           tab panel is full width beside a sidebar that appears at 768px, so the same
           viewport hands this card two very different widths. Below the split the ring
           sits above its legend, which is what a phone needs anyway.

           `flex-1 justify-center` is what this card does with a height it did not ask for.
           Sharing the row with the curve means being handed, at 1280, 28 px more than the
           ring and its legend need on the securities category, 130 on the livrets, 162 on
           the current accounts and 10 on a securities account. The two answers to that are
           a hole under the legend or the pair sitting in the middle of the paper it was
           given, and the second reads as a measure. */
        <div className="flex flex-1 flex-col items-start justify-center gap-8 @[34rem]:flex-row @[34rem]:items-center">
          <div className="relative h-52 w-52 shrink-0 self-center @[34rem]:self-auto">
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {owed ? t('accounts.dist.owed') : t('accounts.dist.total')}
              </span>
              <span className="tnum font-display text-base leading-none tracking-tight">
                <Money>{formatEur(dist.total, { compact: true })}</Money>
              </span>
            </div>
            {/* The legend below states every share in words and figures, so the ring
                itself is the picture of what is already said. */}
            <ChartFrame aria-hidden className="h-full w-full">
              <PieChart>
                <Pie
                  data={dist.slices}
                  dataKey="value"
                  nameKey="label"
                  innerRadius={64}
                  outerRadius={96}
                  paddingAngle={2}
                  stroke="none"
                  isAnimationActive={false}
                  /* The ring is hidden from assistive technology just above, and recharts
                     gives the group holding the slices a `tabindex="0"` of its own, which
                     `ChartFrame` cannot reach: it hands the tab a second stop announcing
                     nothing. `<ChartFrame aria-hidden>` takes away the first one. */
                  rootTabIndex={-1}
                >
                  {dist.slices.map((slice, i) => (
                    <Cell
                      key={slice.key}
                      fill={colorOf ? colorOf(slice.key, i) : base}
                      fillOpacity={
                        colorOf ? (active && active !== slice.key ? 0.35 : 1) : opacityOf(slice)
                      }
                      onMouseEnter={() => setActive(slice.key)}
                      onMouseLeave={() => setActive(null)}
                    />
                  ))}
                </Pie>
                <Tooltip content={<DonutTooltip />} />
              </PieChart>
            </ChartFrame>
          </div>

          {/* Capped, and not simply `flex-1`: on a 1280px screen the panel is some
              1000px wide, and a row spread over all of it left the name at one edge
              and its share at the other, too far apart to be read as one line. The
              two are on separate lines now and the cap still holds: a name stretched
              over 800px of paper is a line the eye has to travel.

              And the growing is the wide orientation's alone. Below `34rem` this list is
              stacked under the ring, so a bare `flex-1` grew it *downwards*: it swallowed
              the whole of the height the row hands this card and pinned the ring to the top
              of it, which is the hole `justify-center` above exists to close. Measured on
              the current accounts category at 1280 before this line was qualified: 200 px
              of paper under a single legend row. */}
          <ul className="min-w-0 self-stretch @[34rem]:max-w-xl @[34rem]:flex-1">
            {dist.slices.map((slice, i) => {
              const label = slice.folded
                ? t('accounts.dist.others', { count: slice.folded.count })
                : slice.label;
              return (
                <li
                  key={slice.key}
                  onMouseEnter={() => setActive(slice.key)}
                  onMouseLeave={() => setActive(null)}
                  className={`flex items-start gap-3 rounded px-1 py-1.5 text-sm transition-colors ${
                    active === slice.key ? 'bg-surface-2' : ''
                  }`}
                >
                  {/* `mt-1.5` and not `items-center`: the row is two lines now, and a dot
                      centred on both of them sits beside the gap between them. This puts
                      it on the first line, where the name it stands for is. */}
                  <span
                    className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                    style={
                      colorOf
                        ? { background: colorOf(slice.key, i) }
                        : { background: base, opacity: slice.shade }
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span
                      className="block truncate text-ink-soft"
                      title={slice.folded?.names ?? label}
                    >
                      {label}
                    </span>
                    {/* The two figures under the name rather than beside it. `truncate`
                        stays above as a floor and not as an expectation: nothing bounds
                        an account's name, and a reader who does name one 300 characters
                        long gets an ellipsis and the `title` rather than a broken row. */}
                    <span className="flex items-baseline gap-3">
                      {/* A minimum and not a width on the share: it holds a mono figure
                          whose length the class does not bound, and a fixed box clips
                          the last digit off a long one. The amount takes what is left
                          and needs no minimum of its own, being last on its line. */}
                      <span className="min-w-14 whitespace-nowrap tnum text-xs text-ink-faint">
                        {formatPercent(slice.pct)}
                      </span>
                      <span className="whitespace-nowrap tnum text-xs font-medium">
                        <Money>{formatEur(slice.value, { compact: true })}</Money>
                      </span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {dist.aside.length > 0 && <AsideList rows={dist.aside} />}

      {note && <p className="mt-4 measure-line text-xs leading-snug text-ink-faint">{note}</p>}
    </Card>
  );
}

/**
 * What the ring left out, and why, one row each.
 *
 * Dropping them would leave a total the reader can add up to something else: a line
 * with no known price and an account in the red are exactly the two figures that make
 * the heading disagree with the sum of the arcs, so they are named here rather than
 * silently removed.
 */
function AsideList({ rows }: { rows: Aside[] }) {
  const { t } = useTranslation('wealth');

  return (
    <div className="mt-6 border-t border-line pt-4">
      <h3 className="text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('accounts.dist.asideTitle')}
      </h3>
      <ul className="mt-2">
        {rows.map((row) => (
          <li
            key={row.key}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1.5 text-sm"
          >
            <span className="min-w-0 flex-1 truncate text-ink-soft" title={row.label}>
              {row.label}
            </span>
            <span className="shrink-0 whitespace-nowrap tnum text-ink-faint">
              {/* The same placeholder the Lignes tab puts where an unvalued line's
                  amount would be, so an unknown reads as unknown in both places. */}
              {row.amount === null ? '—' : <Money>{formatEur(row.amount)}</Money>}
            </span>
            <span className="w-full text-xs text-ink-faint">{row.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

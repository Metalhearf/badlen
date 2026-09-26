import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { AssetClass, TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { WindowChips } from './WindowChips';
import { NetWorthChartCard } from './NetWorthChartCard';
import { PriceFreshnessNote, SeriesGapNote, type Pricing, type SeriesGap } from './PriceFreshness';
import { SeriesAssumptionNote, type SeriesAssumption } from './SeriesAssumptionNote';

/** What GET /dashboard answers. Read by every page that draws the wealth curve. */
export interface DashboardData {
  window: TimeWindow;
  /** The filter as it was asked for: the ticked categories joined, or `all`. */
  category: string;
  /**
   * The same answer as a set, and null for the whole wealth. What tells this block it
   * is describing a part of the portfolio rather than the portfolio, which is the
   * difference between a transfer that nets itself out and one that comes in from
   * somewhere the reader cannot see on this curve.
   */
  categories: string[] | null;
  netWorth: { gross: string; liabilities: string; net: string };
  // What that figure rests on: lines it could not value, and the age of the
  // oldest price behind it. The headline number says neither on its own.
  pricing: Pricing;
  // The payload also carries `allocation`, the split by asset class that the risk and
  // dominant-class tiles read. The allocation card is not fed from it: it needs three
  // groupings, only one of which is by asset class, so it applies the shared rule
  // (`splitAllocation`) to `accounts` instead.
  //
  // Same rule and same denominator, but not the same items, and the difference is a
  // decision rather than an accident. `allocation` is built from positions: one per line
  // held, classed by what the security is, and one per stated balance, classed by what
  // the account is. The ring is built from accounts: one per account, classed by what the
  // account is, whatever it holds. So a coin held inside a securities account counts as
  // equities on the ring and as crypto in `allocation`, and an account that holds shares
  // while its cash pocket is in the red is one netted asset on the ring where
  // `allocation` counts the shares in full and the overdraft as a debt. Neither reading
  // is wrong: one answers "what is my wealth made of", the other "where is my wealth".
  // Measured on two whole portfolios the two agree to the cent, because on both of them
  // every kind of asset sits in the account type made for it.
  accounts: {
    id: string;
    name: string;
    type: string;
    institution: string | null;
    assetClass: AssetClass;
    valueEur: string;
    gainPct: number | null;
    /* Which of the six sorts of property a `real_estate` account is, when it is one.
       The ring groups by category, and one category is decided by this rather than by
       the type: a share of paper real estate is not a set of walls (`accountCategoryOf`
       in the shared package). The route already answered it; only this contract had not
       named it. */
    realEstateKind: string | null;
  }[];
  // `incomplete` is what that point recorded about the day it was taken: false when
  // every line had a price, true when at least one did not and the figure is
  // understated for good. `seriesGap` counts them; this names which ones, which is
  // what the drawing needs to set them apart.
  // `byCat` is what that point was made of: gross assets per category, in euros, the
  // same reading of the same stored point the allocation drift divides into shares.
  // Absent when the curve is already filtered to one category, since a stack of one
  // band decomposes nothing.
  // `byAccount` is the other decomposition of the same point, one level finer: what each
  // account of the filtered categories was worth that day. Present only where a screen
  // asked for it (`composition=accounts`), because the whole wealth taken apart into
  // fourteen accounts is a chart nobody asked for and four table reads nobody needs.
  series: {
    date: string;
    net: string;
    gross: string;
    incomplete: boolean;
    byCat?: Record<string, string>;
    byAccount?: Record<string, string>;
  }[];
  /** Asset categories the drawn points hold something under, in stacking order. */
  stackCategories: string[] | null;
  /**
   * The accounts the drawn points come apart into, when `composition=accounts` was asked
   * for and there are at least two carrying something. Already folded to
   * `MAX_STACK_BANDS` by the API, the last band standing for the rest when it had to.
   */
  stackAccounts: StackAccount[] | null;
  /**
   * How far those bands fail to add up to the curve they decompose, when that is worth
   * saying, and null when they add up. See `mismatchOf` in the API's dashboard service for
   * the thresholds and what they were measured against.
   */
  stackMismatch: { points: number; of: number; worstEur: string } | null;
  // What the drawn curve rests on: points taken while a source was down are
  // understated for good. Null when every drawn point was complete.
  seriesGap: SeriesGap | null;
  // What the drawn curve was never really made of: its rebuilt stretch values a
  // line with no dated lot at the quantity held today, so the pill below can read
  // years of price rise on shares bought last month as growth of the wealth.
  seriesAssumption: SeriesAssumption | null;
  // One change per curve: the pill has to describe the curve on screen.
  change: WindowChange | null;
  changeGross: WindowChange | null;
  /**
   * Whether every movement of the period behind that change was handed to it. False
   * on a filter whose accounts hold typed balances -- a livret records no dated
   * deposit -- and the reason the two figures then describe the move of the value
   * rather than a gain. See `contributions` in the API's dashboard service.
   */
  flowsKnown: boolean;
}

/**
 * One band of a category's composition, as the API names it.
 *
 * `name` is null on the one band that stands for several accounts, and the institution
 * travels apart from the name on purpose: two accounts of one category carrying the same
 * name is ordinary -- two Livret A, two PEL -- so a legend that printed the name alone
 * would draw the same row twice.
 */
export interface StackAccount {
  /** The account's id, or `autres` for the band standing for the folded rest. */
  key: string;
  name: string | null;
  institution: string | null;
  /** How many accounts the band stands for: one, except on the fold. */
  accounts: number;
  archived: boolean;
  /**
   * The first drawn day from which the band rests on a figure nothing will ever update
   * again -- a closed account whose whole value was a typed balance that was not zero.
   * The drawing marks that stretch rather than leaving it as solid as a measurement.
   */
  staleFrom: string | null;
}

/** A value's move over a window, net of the flows the reader themselves made. */
export interface WindowChange {
  startValue: string;
  endValue: string;
  /**
   * The day the figures are really measured from, when the history does not reach back
   * to the start of the window asked for; null when it does. See `from` on the shared
   * `WindowChange`.
   */
  from: string | null;
  /** What the reader paid in over the window, already out of `abs` and `pct`. */
  contributions: string;
  abs: string;
  /**
   * The capital `pct` divides `abs` by. What makes two of these addable: a column of
   * returns totals as the sum of the gains over the sum of this, never as an average of
   * the percentages. See `computeWindowChange` in the shared package.
   */
  invested: string;
  pct: number;
}

/**
 * The one query behind the wealth curve, so that two pages drawing the same curve
 * ask for it the same way and share one cache entry rather than each holding their
 * own copy of the key.
 *
 * `enabled` is for the caller that has two possible sources and knows which one it
 * wants: a hook cannot be called conditionally, so the one that is not wanted is
 * declared and left idle rather than moved behind an `if`.
 */
export function useDashboardData(
  window: TimeWindow,
  category = 'all',
  enabled = true,
  /** Ask for the per-account decomposition of the drawn points as well. See `stackAccounts`. */
  composition = false,
) {
  return useQuery({
    // The flag is part of the key: two callers asking the same window and category for
    // two different answers must not share one cache entry, or whichever asked first
    // decides whether the other gets its bands.
    queryKey: qk.dashboard(window, category, composition),
    queryFn: () =>
      api.get<DashboardData>(
        `/dashboard?window=${window}&category=${category}${composition ? '&composition=accounts' : ''}`,
      ),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/**
 * Gross/net wealth over a window: the curve, the figure, the variation pill, the
 * notes that qualify all three, and the window chips that drive them.
 *
 * `NetWorthChartCard` one level down is the drawing; this is the whole block as a
 * reader meets it, wired to the answer above. It exists because a second page now
 * shows the same block: written twice, the day one of them learns to say something
 * about the figure it shows would be the day the two stop agreeing, and a reader
 * moving between them would have no way to tell which one to believe.
 *
 * `controls` is for what a page adds to the left of the chips (the dashboard's
 * category filter); the chips themselves are not negotiable, they are the block.
 */
export function NetWorthOverviewCard({
  data,
  window,
  onWindowChange,
  chartHeightClass,
  className,
  controls,
}: {
  data: DashboardData;
  window: TimeWindow;
  onWindowChange: (w: TimeWindow) => void;
  chartHeightClass: string;
  className?: string;
  controls?: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const [mode, setMode] = useState<'net' | 'gross'>('net');

  const change = mode === 'gross' ? data.changeGross : data.change;
  const chartData = data.series.map((s) => ({
    date: s.date,
    value: Number(s[mode]),
    incomplete: s.incomplete,
    // Chart coordinates, which is the one place a decimal string becomes a number in
    // this app: nothing downstream of here is paid, compared or totalled as money.
    byCat: s.byCat && Object.fromEntries(Object.entries(s.byCat).map(([k, v]) => [k, Number(v)])),
  }));

  return (
    <NetWorthChartCard
      mode={mode}
      onModeChange={setMode}
      netWorthValue={data.netWorth[mode]}
      changeAbs={change ? Number(change.abs) : null}
      /* The rate only where there is a capital to take it over. `pctChange` answers 0
         for a zero denominator, which is the one answer it can give a number-returning
         signature, and 0 here would be drawn as a flat period: a reader whose history
         opens on a snapshot of nothing was shown `+0,00 %` beside the whole of their
         first year's wealth. `invested` is that denominator and the answer carries it,
         so the question is asked of the answer rather than guessed from it. */
      changePct={change && Number(change.invested) !== 0 ? change.pct : null}
      changeContributions={Number(change?.contributions ?? 0)}
      changeFrom={change?.from ?? null}
      window={window}
      chartData={chartData}
      stackCategories={data.stackCategories}
      /* The filter, handed over whole for the card to draw its own conclusion from. Read
         off the answer rather than off the page's filter state, and that is what makes the
         two pages drawing this block behave identically without either of them saying
         anything: the reading the selection asks for arrives with the very curve it wants
         taken apart, instead of a render ahead of it. A page with no filter at all -- the
         wealth screen -- answers `all`, so this is null there and the reader's own choice
         stands. */
      selectedCategories={data.categories}
      // One such card per page by construction, so the gradient it points at can
      // carry a fixed id: two on one page would share one definition.
      gradientId="nw"
      chartHeightClass={chartHeightClass}
      showDots
      className={className}
      // A fragment and not a box: the card lays every control of its header out in one
      // wrapping row, and a box here would take that row for itself and put whatever
      // the card adds of its own on a line above it.
      controls={
        <>
          {controls}
          <WindowChips window={window} onChange={onWindowChange} />
        </>
      }
      note={
        <>
          {data.series.length < 2 && (
            <p className="mt-2 text-xs text-ink-faint">{t('dashboard.snapshotNote')}</p>
          )}
          {/* Only under a filter, and this is the whole of why. On the whole wealth a
              transfer is internal: the cash leaves one tracked account for another and
              the figure never moves, so nothing is missing from the variation. Filter to
              a part and the same transfer crosses the edge of what is drawn, arriving
              from accounts this curve does not show; when none of the categories in the
              pot dates its movements, the product cannot tell that arrival from a gain,
              and says so here rather than letting the pill above be read as a return. */}
          {data.categories && !data.flowsKnown && (
            <p className="mt-2 text-xs text-ink-soft">{t('netWorth.flowsUnknown')}</p>
          )}
          <PriceFreshnessNote pricing={data.pricing} />
          <SeriesGapNote gap={data.seriesGap} />
          <SeriesAssumptionNote assumption={data.seriesAssumption} />
        </>
      }
    />
  );
}

import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router';
import { DEFAULT_GROWTH_RATE_PCT, SAFE_WITHDRAWAL_RATE_PCT } from '@badlen/shared';
import { api } from '../lib/api';
import { AXIS, eurAxis } from '../lib/chart';
import { Button, Card, EmptyState, StatTile } from '../components/ui';
import { InfoDot } from '../components/HoverCard';
import { LoadError } from '../components/LoadError';
import { chartNumber, formatEur, formatNumber } from '../lib/format';
import { usePrivacyFormat } from '../lib/privacy';
import { dateLocale } from '../lib/prefs';
import { usePreference } from '../lib/preferences';
import { useNarrowerThan } from '../lib/useNarrowerThan';
import { ChartFrame } from '../components/ChartFrame';
import { ChartTooltip } from '../components/ChartTooltip';

// Small inline checkmark (no dedicated icon in the exported lucide set).
function CheckMark() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
  // Share of French households below this figure, per the Insee deciles the server's
  // ladder is read off. Null on a rung that stands for nothing but itself.
  share: number | null;
  custom: boolean;
}
interface AnalyticsResponse {
  rate: number;
  milestones: Milestone[];
  series: { date: string; total: number }[];
}

/**
 * "4 600 €", "148 100 €", "1 M€", "1,5 M€".
 *
 * Exact below the million, because the rungs are not round numbers: read through a
 * `Math.round(v / 1000) k€` the fourth decile at 77 900 € prints "78 k€", which is not
 * the figure the reader is compared against and not a figure they can look up.
 * Above it the short form is the honest one: a rung there is round by construction.
 */
function formatThreshold(v: number): string {
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${formatNumber(m, { maxDecimals: 1 })} M€`;
  }
  return formatEur(v, { decimals: Number.isInteger(v) ? 0 : 2 });
}

/**
 * What a rung stands for, in three words: the share of households it puts the reader
 * ahead of, or the fact that they set it themselves.
 *
 * This is the whole point of the ladder. "Vous avez atteint 25 000 €" is a round number
 * congratulating itself; "devant 30 % des ménages" is a place in a real distribution, and
 * it is what makes the low rungs worth drawing for the reader who has 8 000 €.
 */
function useMilestoneCaption(): (m: Milestone) => string {
  const { t } = useTranslation('analytics');
  return (m) => {
    if (m.custom) return t('projections.scale.own');
    // A missing share reads like a null one, and not like a percentage of nothing: an
    // older server answering this build would otherwise hand `formatNumber` an undefined,
    // and one caption would take the whole card down with it.
    if (m.share === null || m.share === undefined) return t('projections.scale.round');
    if (m.share === 50) return t('projections.scale.half');
    return t('projections.scale.share', { share: formatNumber(m.share) });
  };
}

/**
 * How far the reader has come between the rung behind them and the one ahead, as a share
 * of that leg. This is what colours the rail, and what the sentence above it says out loud.
 *
 * **The scale it is measured on.** The rail gives every rung the same slot: lying down, the
 * rule between two dots is one `w-28 grow` whatever the two amounts are; standing up, one
 * row per rung. So a pixel of rail is not a euro, and the ladder's own rungs say how far
 * from a euro it is -- ten of them from 4 600 to 1 000 000, with gaps running from 8 600
 * to 292 500 euros but ratios only from 1,33 to 2,87. A rank scale over rungs that grow by
 * ratio is a logarithmic axis, so the share inside one leg is read logarithmically too.
 *
 * That is not a preference between two roundings, it is the difference between agreeing
 * with the rest of the card and contradicting it. The server dates an unreached rung with
 * `t = log(rung / net) / log(1 + rate)`, and the same logarithm here means the share is
 * exactly the share of *time* already spent on the leg, at any constant rate -- the rate
 * cancels, which is also why moving the growth field does not move the colour. Filled to
 * 55 %, the rail says 45 % of the months still separate the reader from the date printed
 * under the next dot. Read in euros the same reader would be at 42 %, and the colour and
 * the date would be telling them two different things about one leg.
 *
 * Zero is not a rung, and on that scale it is infinitely far from the first one. So a leg
 * that starts from nothing is read in euros instead, which is the only honest reading of
 * "a fifth of 4 600 euros"; the rail draws no such leg (see `railShare` at the call site).
 */
export function legShare(from: number, to: number, net: number): number {
  if (!(to > from)) return 0;
  const raw =
    from > 0 && net > 0 ? Math.log(net / from) / Math.log(to / from) : (net - from) / (to - from);
  if (!Number.isFinite(raw)) return 0;
  return Math.min(Math.max(raw, 0), 1);
}

/** One year of the forward curve: the central line and the two dashed ones around it. */
export interface ProjectedYear {
  year: number;
  value: number;
  low: number;
  high: number;
}

/**
 * The forward curve, and the band the legend calls "±2 %".
 *
 * The three lines are the same model the ladder dates its rungs with -- today's net worth
 * compounded at a constant annual rate, no new contribution -- run at the chosen rate and
 * at two points either side of it.
 *
 * **Either side, and that is the fix this function exists for.** The prudent rate used to
 * be `max(rate - 2, 0)` while the optimistic one was left alone, so the band was ±2 only
 * above 2 %/year. At 1 % it was +2/-1. At any negative rate it was worse than lopsided: at
 * -3 %, prudent was clamped to 0 % and drew a flat line *above* both the central line
 * falling at -3 and the optimistic one falling at -1. The three scenarios came out in the
 * reverse of their names, on a field that accepts -100. What has to stay non-negative is
 * the growth *factor* and not the rate -- a factor below zero would flip the sign of the
 * whole portfolio every year -- so that is what is held at zero, and it only ever binds
 * below -98 %/year where every line is a portfolio wiped out anyway.
 */
export function projectionCurve(latestNet: number, rate: number, target: number): ProjectedYear[] {
  if (latestNet <= 0) return [];
  const startYear = new Date().getFullYear();
  const factor = (r: number) => Math.max(1 + r / 100, 0);
  const g = factor(rate);
  const gLow = factor(rate - 2);
  const gHigh = factor(rate + 2);
  let horizon = 30;
  if (rate > 0 && target > latestNet) {
    horizon = Math.min(40, Math.ceil(Math.log(target / latestNet) / Math.log(g)) + 2);
  }
  return Array.from({ length: horizon + 1 }, (_, y) => ({
    year: startYear + y,
    value: Math.round(latestNet * g ** y),
    low: Math.round(latestNet * gLow ** y),
    high: Math.round(latestNet * gHigh ** y),
  }));
}

/**
 * The background that draws one piece of rail: brand up to where the reader stands, the
 * untravelled line after it, both stops on the same percentage so the edge is hard and the
 * eye can read a position off it rather than a fade.
 *
 * A background and not a child element, deliberately: the rail's boxes are laid out to the
 * pixel either way (a fixed-width rule that shares out the card's slack lying down, a
 * `flex-1` half-rule standing up), and an absolutely positioned fill would need `relative`
 * on boxes whose class list is what the strip's own layout test reads.
 */
function legFill(share: number, vertical: boolean): CSSProperties {
  const at = `${(share * 100).toFixed(2)}%`;
  return {
    background: `linear-gradient(${vertical ? 'to bottom' : 'to right'}, var(--brand) ${at}, var(--line) ${at})`,
  };
}

// "2021-04" -> "avr. 2021" (or "Apr 2021" in English).
function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

/** The longest horizon the independence card will date. See the loop that reads it. */
const FIRE_SEARCH_YEARS = 60;

export function Projections() {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const [rate, setRate] = useState(DEFAULT_GROWTH_RATE_PCT);
  const [seeded, setSeeded] = useState(false);

  // The reader's own rung, as it is stored: a decimal string, empty when they have none.
  // The server is what puts it on the ladder, so it belongs in the query key rather than
  // in an invalidation somewhere: the answer really does depend on it, and saying so here
  // means a save redraws without anyone having to remember to ask.
  const [ownMilestone, setOwnMilestone] = usePreference('customMilestone', '');
  // The reader's own rung is asked for on demand rather than held open: a disclosure, so
  // `aria-expanded` and `aria-controls` say what the button beside the growth field opens.
  const [ownOpen, setOwnOpen] = useState(false);
  const ownPanelId = useId();
  const ownTriggerRef = useRef<HTMLButtonElement>(null);

  const { data, isError, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['analytics', 'projections', rate, ownMilestone],
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?rate=${rate}`),
    placeholderData: keepPreviousData,
  });
  const { data: budget } = useQuery({
    queryKey: ['budget', '1y', 'all', 'projections'],
    queryFn: () =>
      api.get<{ income: string; expenses: string; available: string }>('/budget?window=1y'),
  });

  // Picks up the default rate returned by the API on first load.
  useEffect(() => {
    if (data && !seeded) {
      setRate(data.rate);
      setSeeded(true);
    }
  }, [data, seeded]);

  const milestones = data?.milestones ?? [];
  const nextIdx = milestones.findIndex((m) => !m.reached);

  /**
   * The least the horizontal strip below needs, in pixels, for the milestones it holds.
   *
   * Its floor is arithmetic and not a guess: a dot is `w-4`, and the rule between two of
   * them has to be wide enough that two neighbouring texts do not touch. The widest of the
   * three each milestone hangs off its dot is the caption saying what the rung stands
   * for -- "devant la moitié des ménages" -- which measures about 128 px at `text-[10px]`,
   * so the rule is `w-28` and the dots sit 128 px apart. The two gutters are `px-16` for
   * the same measurement halved: the outermost caption overhangs its own dot by 64 px, and
   * at `px-10` the first one is drawn with its first two letters outside the scroller.
   * Ten milestones therefore ask for 1 296 px, which most windows of this app never give a
   * card: on the demonstration account the strip hid 900 px at 390px and was still hiding
   * some at 1440. The strip is kept where it fits and stands up where it does not, so a
   * reader with three milestones sees the same row they always saw.
   *
   * This is a floor and not the drawn width: the rules `grow`, so past this the strip
   * spreads into whatever the card gives it rather than stopping short of the right edge.
   *
   * Measured on the box the strip lives in and not on the card around it: that card
   * carries `p-5`, so its content has 40px less than it does.
   */
  const stripWidth = milestones.length * 128 + 16;
  const { ref: milestonesRef, narrow } = useNarrowerThan(stripWidth);
  const caption = useMilestoneCaption();

  // Forward projection of net worth: compound the latest value at the chosen
  // annual rate (mid), plus a prudent (rate-2) and optimistic (rate+2) band.
  // The mid line is the model the table dates its rungs with.
  const latestNet = data?.series?.length ? data.series[data.series.length - 1]!.total : 0;
  const projection = useMemo(
    () =>
      projectionCurve(
        latestNet,
        rate,
        milestones[milestones.length - 1]?.threshold ?? latestNet * 4,
      ),
    [latestNet, rate, milestones],
  );
  const endVal = projection.length ? projection[projection.length - 1]!.value : 0;
  const refLines = milestones.filter((m) => m.threshold > latestNet && m.threshold <= endVal);

  // The leg the reader is on: from the last rung behind them to the first one ahead.
  const nextRung = nextIdx >= 0 ? milestones[nextIdx] : undefined;
  const prevRung = nextIdx > 0 ? milestones[nextIdx - 1] : undefined;
  // Past the top of the ladder there is no leg at all. Said in one line rather than drawn
  // as a full rail, which would be a hundred percent of a path that does not exist.
  const allPassed = milestones.length > 0 && nextIdx === -1;
  const legDone = nextRung
    ? legShare(prevRung?.threshold ?? 0, nextRung.threshold, latestNet)
    : null;
  /**
   * The same share, when there is a piece of rail to paint it on.
   *
   * Below the first rung there is none, in either layout: the row draws a rule only
   * between two dots, and standing up the `flex-1` above the first dot is the spacing that
   * ends the rail rather than a leg with a rung at each end. Drawing one there would put a
   * rung at zero that the ladder does not have, and on the scale the rail is drawn on (see
   * `legShare`) zero is infinitely far away, so whatever share it painted would be
   * invented. The reader below 4 600 euros gets the figure in words above the rail
   * instead, and the first dot is already the one marked as next.
   */
  const railShare = prevRung ? legDone : null;

  /**
   * Where the reader stands in the distribution: the highest rung their net worth is at or
   * above that speaks for a share of it. A rung they set themselves says nothing about the
   * country, so it is skipped here even when it is the last one behind them.
   *
   * Read off today's figure and not off `reached`, which is a fact about the past: the
   * server marks a rung reached at the first month the history ever touched it and never
   * unmarks it, so a reader whose net worth has since fallen back below would be told, in
   * the present tense, that they stand ahead of half the country while they no longer do. The
   * check under each dot is the right place for "you crossed this in June 2025"; this
   * sentence says where they are now, so it has to ask today's figure.
   */
  const standing = [...milestones]
    .reverse()
    .flatMap((m) => (m.threshold <= latestNet && m.share !== null ? [m.share] : []))[0];

  // The empty-state sentence names the bottom rung of the ladder, which is Insee's first
  // decile of household net wealth: a survey figure, revised with every wave, and it was
  // typed out as "4 600 EUR" in both locale files beside a table that already carries it.
  // The first rung with a share is that decile -- the million and the reader's own rung
  // carry none -- so the sentence reads the ladder it is describing. The server always
  // sends the ten steps of that ladder, nine of them with a share.
  const firstRung = milestones.find((m) => m.share !== null)!;
  const own = milestones.find((m) => m.custom);
  // Progress towards their own rung, capped: a rung already behind them is said in words
  // below rather than drawn as a bar past its own end.
  const ownPassed = own !== undefined && own.threshold <= latestNet;
  const ownProgress =
    own !== undefined && own.threshold > 0 ? Math.min(latestNet / own.threshold, 1) : 0;

  // Financial independence, on the withdrawal rule the Learn area teaches and qualifies:
  // the rate is `SAFE_WITHDRAWAL_RATE_PCT`, held once for every screen that applies it.
  // Years to FI compound the net worth at the chosen rate plus the last 12 months of
  // savings.
  const SWR = SAFE_WITHDRAWAL_RATE_PCT / 100;
  // The card names the rate and the multiple it inverts to; both are read off the one
  // constant rather than spelled in the locale files, where "4 %" and "25x" sat as two
  // more copies of the rule -- the second with the division already done by hand.
  const swrRate = formatNumber(SAFE_WITHDRAWAL_RATE_PCT, { maxDecimals: 2 });
  const swrMultiple = formatNumber(1 / SWR, { maxDecimals: 1 });
  const annualExpenses = budget ? Number(budget.expenses) : 0;
  const annualSavings = budget ? Number(budget.available) : 0;
  const passiveIncome = latestNet * SWR;
  const fireNumber = annualExpenses > 0 ? annualExpenses / SWR : 0;
  const progress = fireNumber > 0 ? Math.min(latestNet / fireNumber, 1) : 0;
  let yearsToFire: number | null = null;
  if (fireNumber > 0 && latestNet < fireNumber) {
    let nw = latestNet;
    const g = 1 + rate / 100;
    // Sixty years and then the answer is "not from here": a horizon longer than a
    // working life dates nothing a reader can act on, and the search has to stop
    // somewhere or a zero rate with no savings never ends.
    for (let y = 1; y <= FIRE_SEARCH_YEARS; y++) {
      nw = nw * g + annualSavings;
      if (nw >= fireNumber) {
        yearsToFire = y;
        break;
      }
    }
  } else if (fireNumber > 0) {
    yearsToFire = 0;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('projections.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('projections.subtitle')}</p>
      </div>

      {/* Everything below compounds one answer, so without it the page is a heading
          and nothing else: every card is gated on a figure that is only there when
          the request landed. Said here, under the title, rather than left blank. */}
      {isError && !data && <LoadError onRetry={() => void refetch()} retrying={isFetching} />}

      {/* Nothing to project from. Every figure of this page compounds the latest net
          worth, and compounding zero is zero at any rate and any horizon: the card
          below drew eleven milestones whose date was a dash, one per line, which is a
          list that answers nothing and cannot be acted on from here. Said once, with
          the way out, instead.

          `data &&` is not decoration: with the request failed there is no net worth to
          read either, `latestNet` falls back to the same zero, and this card told a
          reader with a six-figure portfolio that they had nothing to project. The
          milestones block below says what actually happened, and offers to ask
          again. */}
      {!isLoading && data && latestNet <= 0 && (
        <EmptyState
          title={t('projections.nothing.title')}
          help={t('projections.nothing.help', { first: formatThreshold(firstRung.threshold) })}
          action={
            <Link to="/ajouter">
              <Button>{t('projections.nothing.cta')}</Button>
            </Link>
          }
          footnote={t('projections.nothing.footnote')}
        />
      )}

      {fireNumber > 0 && (
        <Card className="animate-rise">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="font-display text-lg tracking-tight">{t('projections.fire.title')}</h2>
            <span className="text-xs uppercase tracking-wider text-ink-faint">
              {t('projections.fire.subtitle', { rate: swrRate })}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
            <StatTile
              label={t('projections.fire.passive')}
              value={`${formatEur(passiveIncome)}`}
              sub={`${pf.amount(formatEur(passiveIncome / 12))}/${t('projections.fire.perMonth')}`}
              info={t('projections.fire.passiveInfo', { rate: swrRate })}
              money
            />
            <StatTile
              label={t('projections.fire.number')}
              value={formatEur(fireNumber)}
              info={t('projections.fire.numberInfo', { rate: swrRate, multiple: swrMultiple })}
              money
            />
            <StatTile
              label={t('projections.fire.progress')}
              value={`${Math.round(progress * 100)} %`}
              valueClass="text-brand"
            />
            <StatTile
              label={t('projections.fire.years')}
              value={
                yearsToFire === 0
                  ? t('projections.fire.reached')
                  : yearsToFire != null
                    ? `${yearsToFire} ${t('projections.fire.yearsUnit')}`
                    : '—'
              }
            />
          </div>
          <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${Math.max(progress * 100, 1)}%` }}
            />
          </div>
          <p className="mt-3 text-xs text-ink-faint">{t('projections.fire.note')}</p>
        </Card>
      )}

      {projection.length > 1 && (
        <Card className="animate-rise">
          <h2 className="mb-4 font-display text-lg tracking-tight">
            {t('projections.curveTitle')}
          </h2>
          <ChartFrame className="h-72" name={t('projections.curveTitle')}>
            <ComposedChart data={projection} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="pj" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.28} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <XAxis dataKey="year" {...AXIS} minTickGap={32} />
              <YAxis {...eurAxis(pf, 52)} />
              <Tooltip
                content={<ChartTooltip />}
                formatter={(v, name) => [pf.amount(formatEur(chartNumber(v))), name]}
                labelFormatter={(l) => String(chartNumber(l))}
              />
              {refLines.map((m) => (
                <ReferenceLine
                  key={m.threshold}
                  y={m.threshold}
                  stroke="var(--line-strong)"
                  strokeDasharray="3 3"
                  label={{
                    value: formatThreshold(m.threshold),
                    position: 'insideTopRight',
                    fill: 'var(--ink-faint)',
                    fontSize: 10,
                  }}
                />
              ))}
              <Area
                type="monotone"
                dataKey="value"
                name={t('projections.scenarioMid')}
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#pj)"
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="high"
                name={t('projections.scenarioHigh')}
                stroke="var(--ink-faint)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="low"
                name={t('projections.scenarioLow')}
                stroke="var(--ink-faint)"
                strokeWidth={1.5}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ChartFrame>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-ink-soft">
            <li className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: 'var(--brand)' }}
              />
              <span>
                {t('projections.scenarioMid')} ({formatNumber(rate, { maxDecimals: 2 })} %)
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="h-0.5 w-4 shrink-0" style={{ background: 'var(--ink-faint)' }} />
              <span>{t('projections.scenarioBand')}</span>
            </li>
          </ul>
          <p className="mt-3 text-xs text-ink-faint">{t('projections.curveNote')}</p>
        </Card>
      )}

      {(isLoading || latestNet > 0) && (
        <Card className="animate-rise overflow-hidden">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {/* The mark is beside the heading and not inside it. Inside, its name is part
                of the heading's own: a screen reader announcing the section would have
                read four paragraphs of method as the title of the card. */}
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-lg tracking-tight">{t('projections.milestones')}</h2>
              {/* Three paragraphs of method used to sit at the foot of this card: how an
                  unreached rung is dated, where the distribution comes from, and why a
                  household's wealth is not a reader's. All true, all read once. Behind the
                  mark they cost no room and stay one keystroke away. */}
              <InfoDot
                title={t('projections.milestones')}
                text={[
                  t('projections.note'),
                  t('projections.leg.method'),
                  t('projections.scale.source'),
                  t('projections.scale.caveat'),
                ].join('\n\n')}
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                {t('projections.growth')}
                <input
                  type="number"
                  value={rate}
                  min={-100}
                  max={1000}
                  step={0.5}
                  onChange={(e) => setRate(Number(e.target.value))}
                  className="no-spinner w-20 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink pointer-coarse:min-h-11"
                />
                <span>{t('projections.perYear')}</span>
              </label>
              {/* The way in to the reader's own rung, beside the other setting of this
                  ladder. A permanent field, a label and a sentence of help held that place
                  for a gesture most readers make once or never; a named button holds it
                  for the width of its own words, and says what it will open. When a rung
                  is already set the button carries the figure, so nobody has to remember
                  where they typed it to change it. */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={ownOpen}
                aria-controls={ownOpen ? ownPanelId : undefined}
                ref={ownTriggerRef}
                onClick={() => setOwnOpen((it) => !it)}
              >
                {ownMilestone === ''
                  ? t('projections.own.add')
                  : t('projections.own.edit', {
                      amount: formatThreshold(Number(ownMilestone)),
                    })}
              </Button>
            </div>
          </div>

          {ownOpen && (
            <OwnMilestone
              id={ownPanelId}
              stored={ownMilestone}
              onChange={setOwnMilestone}
              onClose={() => {
                setOwnOpen(false);
                ownTriggerRef.current?.focus();
              }}
              passed={ownPassed}
              progress={ownProgress}
            />
          )}

          {/* Where they stand and how far the next rung is, in two clauses above a ladder
              that otherwise only shows figures. The standing clause only when a rung with a
              share is behind them: told they are ahead of nobody, a reader starting out
              learns nothing they wanted to know. The share of the leg always, because it is
              the one figure the colour below cannot spell out on its own. */}
          {(standing !== undefined || legDone !== null || allPassed) && (
            <p className="mb-4 text-sm text-ink-soft">
              {standing !== undefined &&
                (standing === 50
                  ? t('projections.scale.standingHalf')
                  : t('projections.scale.standing', { share: formatNumber(standing) }))}{' '}
              {nextRung && legDone !== null
                ? t('projections.leg.toNext', {
                    pct: formatNumber(legDone * 100),
                    amount: formatThreshold(nextRung.threshold),
                  })
                : allPassed
                  ? t('projections.leg.allPassed')
                  : null}
            </p>
          )}

          <div ref={milestonesRef}>
            {isLoading && !data ? (
              <p className="py-8 text-sm text-ink-faint">{t('projections.loading')}</p>
            ) : milestones.length === 0 ? (
              <p className="py-8 text-ink-soft">{t('projections.empty')}</p>
            ) : narrow ? (
              /* The same milestones, standing up, when the row of them does not fit. Lying
             down it hid 900 px of itself at 390 px: sixteen of its twenty-two texts were
             drawn outside the card, thresholds and dates alike, and nothing on screen
             said a sideways swipe was needed. The dot, its rule to the one above and the
             three states they carry all survive the turn, so the shape a reader learned
             on a desktop is the shape they meet on a phone. */
              <ol className="py-2" aria-label={t('projections.milestones')}>
                {milestones.map((m, i) => {
                  const isNext = i === nextIdx;
                  const reached = Boolean(m.reached);
                  /* The leg the reader is on is cut in two by the dot it runs into: its
                     first half is the rule under the rung behind them, its second the rule
                     over the rung ahead. So a share of the whole leg is a share of twice
                     the half it lands in, and the half it does not reach draws nothing.
                     The two halves are each `flex-1` of a row, and the rows hold the same
                     three lines, so they measure the same to within a pixel or two; that
                     is the one approximation in the figure, and it is smaller than the
                     rounding the sentence above the rail already does.
                     Colour says which of the three states a piece of rail is in: the house
                     green for a leg entirely behind them, brand for the leg in progress --
                     the colour the next dot is already ringed in -- and the plain line
                     ahead. */
                  const above =
                    i === nextIdx ? Math.min(Math.max((railShare ?? 0) * 2 - 1, 0), 1) : null;
                  const below =
                    i === nextIdx - 1 ? Math.min(Math.max((railShare ?? 0) * 2, 0), 1) : null;
                  // A rule carries the state of the rung it climbs to, never of the one it
                  // leaves: read the other way round, the half under a reached rung stayed
                  // green all the way to an unreached one, and every reader on the ladder
                  // was shown a leg exactly half done whatever their real position.
                  const aboveDone = reached;
                  const belowDone = Boolean(milestones[i + 1]?.reached);
                  return (
                    <li key={m.threshold} className="flex gap-3">
                      {/* The rail: the rule joining this milestone to the one above, then the
                      dot itself, in one column so the dots line up whatever the row holds. */}
                      <div className="flex w-4 shrink-0 flex-col items-center">
                        <div
                          className={`w-0.5 flex-1 ${i === 0 || above !== null ? '' : aboveDone ? 'bg-positive/50' : 'bg-line'}`}
                          style={i === 0 || above === null ? undefined : legFill(above, true)}
                        />
                        <span
                          className={`shrink-0 rounded-full border-2 ${isNext ? 'h-5 w-5' : 'h-3.5 w-3.5'} ${
                            reached
                              ? 'bg-positive border-surface'
                              : isNext
                                ? 'bg-surface border-brand'
                                : 'bg-line border-surface'
                          }`}
                        />
                        <div
                          className={`w-0.5 flex-1 ${i === milestones.length - 1 || below !== null ? '' : belowDone ? 'bg-positive/50' : 'bg-line'}`}
                          style={
                            i === milestones.length - 1 || below === null
                              ? undefined
                              : legFill(below, true)
                          }
                        />
                      </div>
                      <div className="flex flex-1 flex-wrap items-baseline justify-between gap-x-3 py-2.5">
                        <span className="min-w-0">
                          <span
                            className={`whitespace-nowrap font-display tracking-tight tnum ${isNext ? 'text-base text-brand' : reached ? 'text-ink' : 'text-ink-soft'}`}
                          >
                            {formatThreshold(m.threshold)}
                          </span>
                          <span
                            className={`block text-xs ${m.custom ? 'text-brand' : 'text-ink-faint'}`}
                          >
                            {caption(m)}
                          </span>
                        </span>
                        <span className="whitespace-nowrap text-xs">
                          {reached ? (
                            <span className="inline-flex items-center gap-1 tnum text-positive">
                              <CheckMark />
                              {formatMonth(m.reached!)}
                            </span>
                          ) : m.projected ? (
                            <span
                              className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}
                            >
                              {formatMonth(m.projected)}
                            </span>
                          ) : (
                            <span className="text-ink-faint">—</span>
                          )}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div
                className="overflow-x-auto"
                // The milestone strip scrolls sideways and holds nothing focusable, so
                // without this a keyboard has no way to reach the milestones past the
                // fold. Every other scrolling area of the app contains links or inputs,
                // which is why this is the only one that needs it.
                tabIndex={0}
              >
                {/* `pt-14` and not `py-9`: the caption hangs a second line above the
                    threshold, and 36px of padding drew it outside the card. */}
                <div className="flex min-w-max items-center px-16 pt-14 pb-9">
                  {/* The rules `grow` and the dots do not, so the extra room a wide card has
                  over `stripWidth` is shared out between the milestones instead of piling
                  up past the last one. Without it the row was laid out at its floor and
                  left flush: at a 1 600 px window the card gave its content 1 262 px, the
                  last dot sat 94 px short of the inner edge and the first sat 48 px from
                  its own, which is the lopsided rail this fixes. Sharing the slack only
                  ever pushes the labels apart, so nothing that reads today starts
                  colliding on a wider screen. What stays either side is the dot's radius
                  plus the `px-16` gutter the outermost labels hang into, which is sized
                  in the note on `stripWidth`. */}
                  {milestones.map((m, i) => {
                    const isNext = i === nextIdx;
                    const reached = Boolean(m.reached);
                    const dot = reached
                      ? 'bg-positive border-surface'
                      : isNext
                        ? 'bg-surface border-brand'
                        : 'bg-line border-surface';
                    return (
                      <Fragment key={m.threshold}>
                        {i > 0 &&
                          /* One rule per leg lying down, so the share the reader has
                             covered is the share of this one box, filled from the left --
                             the way the ladder climbs. Brand up to their position and the
                             plain line after it, against the green of the legs already
                             behind them. */
                          (i === nextIdx && railShare !== null ? (
                            <div
                              className="h-0.5 w-28 shrink-0 grow"
                              style={legFill(railShare, false)}
                            />
                          ) : (
                            <div
                              className={`h-0.5 w-28 shrink-0 grow ${reached ? 'bg-positive/50' : 'bg-line'}`}
                            />
                          ))}
                        <div className="relative flex h-4 w-4 shrink-0 items-center justify-center">
                          <span
                            className={`${isNext ? 'h-5 w-5' : 'h-3.5 w-3.5'} rounded-full border-2 ${dot}`}
                          />
                          <span
                            className={`absolute -top-13 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] ${m.custom ? 'text-brand' : 'text-ink-faint'}`}
                          >
                            {caption(m)}
                          </span>
                          <span
                            className={`absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap font-display tracking-tight tnum ${isNext ? 'text-base text-brand' : reached ? 'text-ink' : 'text-ink-soft'}`}
                          >
                            {formatThreshold(m.threshold)}
                          </span>
                          <span className="absolute -bottom-7 left-1/2 -translate-x-1/2 whitespace-nowrap text-xs">
                            {reached ? (
                              <span className="inline-flex items-center gap-1 tnum text-positive">
                                <CheckMark />
                                {formatMonth(m.reached!)}
                              </span>
                            ) : m.projected ? (
                              <span
                                className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}
                              >
                                {formatMonth(m.projected)}
                              </span>
                            ) : (
                              <span className="text-ink-faint">—</span>
                            )}
                          </span>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <WealthByAge />
        </Card>
      )}
    </div>
  );
}

/**
 * Median household wealth by the age of the household's reference person, from the same
 * Insee survey the ladder above is read off: "Histoire de vie et Patrimoine" 2023-2024,
 * situation at the start of 2024, France excluding Mayotte, households in ordinary
 * housing. Source: https://www.insee.fr/fr/statistiques/8672665 (figure 3a).
 *
 * These figures are GROSS, and that is the whole difficulty with showing them. Insee
 * publishes the by-age breakdown of gross wealth only; the ladder above, and the net worth
 * this application computes, are net of debts. A household at 40 with 215 200 euros gross
 * may owe a hundred thousand of it on the home that makes up most of the figure. Put side
 * by side with a reader's net worth and left unexplained, these would read as a score the
 * reader is losing, which is exactly the wrong reading and would be a false milestone.
 *
 * So they are not milestones and they are not compared to anything. They sit in their own
 * block, headed by the word "gross" and carrying, behind their information mark, the
 * sentence that says in as many words where the rest of the page is net and why the two do
 * not compare term for term. A reference the reader can place themselves against, said
 * honestly, beats both a wrong rung and a silence.
 */
const WEALTH_BY_AGE: { key: string; gross: number }[] = [
  { key: 'under30', gross: 26100 },
  { key: 'from30', gross: 146200 },
  { key: 'from40', gross: 215200 },
  { key: 'from50', gross: 254100 },
  { key: 'from60', gross: 245000 },
  { key: 'from70', gross: 247600 },
];

/** The by-age reference, kept together with the warning that gives it its meaning. */
function WealthByAge() {
  const { t } = useTranslation('analytics');
  return (
    <section className="mt-6 border-t border-line pt-4">
      {/* The warning is the longest paragraph of the page and it is read once, which is
          exactly the shape the mark is for. What cannot go behind it is the one word that
          keeps the figures from being misread, so that word moved into the heading: a
          reader who never opens the mark still sees "brut" over a page that is net, and
          the reason why, term for term, is one keystroke away. */}
      <div className="flex items-center gap-1.5">
        <h3 className="font-display text-sm tracking-tight">{t('projections.byAge.title')}</h3>
        <InfoDot
          title={t('projections.byAge.title')}
          text={`${t('projections.byAge.warning')}\n\n${t('projections.byAge.source')}`}
        />
      </div>
      {/* Six bands, in as many columns as the card has room for, and never in more rows
          than that needs. What was here was three columns capped at 768px, which on a
          1616px card put six bands in two rows that stopped a third of the way across:
          the maintainer reported exactly that, "c'est dommage le retour ligne".

          The cap was there for a real reason and it is kept, in the only place it belongs:
          each row sets its label and its amount at opposite ends, so a row that stretches
          puts them 250px apart and no eye pairs those. `minmax(13rem, 1fr)` is what says
          it -- a column is never narrower than 208px, which is what a label and a
          six-figure amount need side by side, and never much wider than that either,
          since the moment there is room for one more column the browser takes it instead
          of stretching the ones it has. Measured at 1912px: 6 columns of 245px, one row.
          1280px gives 4, 900px gives 3, a phone gives one, and none of those needed a
          breakpoint to be written down. */}
      <dl className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(13rem,1fr))] gap-x-6 gap-y-1.5 text-xs">
        {WEALTH_BY_AGE.map((band) => (
          <div key={band.key} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">{t(`projections.byAge.${band.key}`)}</dt>
            <dd className="whitespace-nowrap tnum text-ink">
              {formatEur(band.gross, { decimals: 0 })}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// A milestone above this is not a goal, it is a typo: a thousand billion euros. The cap
// also keeps the figure out of exponential notation, which `String(1e21)` reaches and no
// decimal column accepts.
const OWN_MILESTONE_MAX = 1_000_000_000_000;

/**
 * The rung the reader sets for themselves.
 *
 * One figure and not a list of them, deliberately. A list is a second editor -- ordering,
 * removal, a rung typed twice -- for a need the default ladder already covers: ten rungs
 * from 4 600 euros to the million is a scale, and what it cannot know is the one figure
 * this particular reader is aiming at. If a composed list turns out to be wanted, it is
 * additive: the column already holds a string, and this field is where it would grow.
 *
 * It travels as a decimal string like every other amount this API takes, and it is stored
 * with the account rather than in this browser, so the goal a reader sets on their phone
 * is the goal their laptop shows them.
 *
 * It is asked for and not offered. A heading, a sentence of help, a labelled field and two
 * buttons held a permanent block under the ladder for a gesture a reader makes once or
 * never, and that block was the page's largest single stretch of room per action taken in
 * it. The button beside the growth field opens this, which costs the width of its own
 * words and says what it does; and because that button carries the figure once one is set,
 * a rung already chosen is still one click from being changed or removed.
 */
function OwnMilestone({
  id,
  stored,
  onChange,
  onClose,
  passed,
  progress,
}: {
  /** What the button that opened this names in its `aria-controls`. */
  id: string;
  stored: string;
  onChange: (next: string) => void;
  /** Closes the panel and puts the focus back on that button. */
  onClose: () => void;
  passed: boolean;
  progress: number;
}) {
  const { t } = useTranslation('analytics');
  const [draft, setDraft] = useState(stored);
  const [refused, setRefused] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);

  // The stored value is the truth. A save from another device lands here on the next load,
  // and a draft left behind must not quietly outrank it.
  useEffect(() => setDraft(stored), [stored]);

  // Opened, the panel puts the caret in the one field it holds, so a reader who pressed
  // the button is already typing; Escape gives up and hands the focus back to the button,
  // which is the only way out of a panel that is about to stop existing.
  useEffect(() => {
    fieldRef.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = draft.trim();
    if (typed === '') {
      setRefused(false);
      onChange('');
      return;
    }
    const value = Number(typed);
    if (!Number.isFinite(value) || value <= 0 || value > OWN_MILESTONE_MAX) {
      setRefused(true);
      return;
    }
    setRefused(false);
    onChange(Number.isInteger(value) ? String(value) : value.toFixed(2));
  };

  return (
    <form
      id={id}
      onSubmit={submit}
      /* Named rather than headed: the button that opens it already carries the heading,
         and a second copy of those two words is exactly the kind of text this panel was
         made to stop paying rent on. The name still reaches a screen reader. */
      aria-label={t('projections.own.title')}
      className="mb-4 rounded-card border border-line p-4"
    >
      <p className="text-xs text-ink-soft">{t('projections.own.help')}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ink-soft" htmlFor="own-milestone">
          {t('projections.own.label')}
          <input
            ref={fieldRef}
            id="own-milestone"
            type="number"
            inputMode="decimal"
            min={0}
            /* `any`, and not a step of a thousand. The spinner is hidden here, so a step
               buys no arrows to click; what it buys is the browser's own constraint
               validation refusing every figure that is not a round thousand. Type
               323 800 and press, and the form does nothing at all: no request, no
               refusal, no message -- Chrome blocks the submit and this field is the only
               thing on screen that could say why. */
            step="any"
            value={draft}
            placeholder={t('projections.own.placeholder')}
            onChange={(e) => setDraft(e.target.value)}
            className="no-spinner w-40 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink pointer-coarse:min-h-11"
          />
        </label>
        <Button type="submit" variant="outline">
          {t('projections.own.save')}
        </Button>
        {stored !== '' && (
          <Button type="button" variant="ghost" onClick={() => onChange('')}>
            {t('projections.own.clear')}
          </Button>
        )}
      </div>

      {refused && (
        <p role="alert" className="mt-2 text-xs text-negative">
          {t('projections.own.invalid')}
        </p>
      )}

      {/* A goal already behind them is said in words. Drawing it as a bar would either
          stop at a full rail, which reads as "just arrived", or run past its own end. */}
      {stored !== '' && !refused && passed && (
        <p role="status" className="mt-3 text-xs text-ink-soft">
          {t('projections.own.passed')}
        </p>
      )}
      {stored !== '' && !refused && !passed && (
        <div className="mt-3">
          <p className="text-xs text-ink-soft">
            {t('projections.own.progress', { pct: formatNumber(progress * 100) })}
          </p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full bg-brand"
              style={{ width: `${Math.max(progress * 100, 1)}%` }}
            />
          </div>
        </div>
      )}
    </form>
  );
}

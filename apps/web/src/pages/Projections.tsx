import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { Link } from 'react-router';
import { api } from '../lib/api';
import { AXIS, eurAxis, TOOLTIP_STYLE } from '../lib/chart';
import { Button, Card, EmptyState, StatTile } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { chartNumber, formatEur, formatNumber } from '../lib/format';
import { usePrivacyFormat } from '../lib/privacy';
import { dateLocale } from '../lib/prefs';
import { usePreference } from '../lib/preferences';
import { useNarrowerThan } from '../lib/useNarrowerThan';
import { ChartFrame } from '../components/ChartFrame';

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
 * Exact below the million, because the rungs stopped being round numbers: read through
 * the old `Math.round(v / 1000) k€` the fourth decile at 77 900 € printed "78 k€", which
 * is not the figure the reader is compared against and not a figure they can look up.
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

// "2021-04" -> "avr. 2021" (or "Apr 2021" in English).
function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat(dateLocale(), { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

export function Projections() {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const [rate, setRate] = useState(5);
  const [seeded, setSeeded] = useState(false);

  // The reader's own rung, as it is stored: a decimal string, empty when they have none.
  // The server is what puts it on the ladder, so it belongs in the query key rather than
  // in an invalidation somewhere: the answer really does depend on it, and saying so here
  // means a save redraws without anyone having to remember to ask.
  const [ownMilestone, setOwnMilestone] = usePreference('customMilestone', '');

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
   * three each milestone now hangs off its dot is the caption saying what the rung stands
   * for -- "devant la moitié des ménages" -- which measures about 128 px at `text-[10px]`,
   * so the rule is `w-28` and the dots sit 128 px apart. The two gutters are `px-16` for
   * the same measurement halved: the outermost caption overhangs its own dot by 64 px, and
   * at `px-10` the first one was drawn with its first two letters outside the scroller.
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
  // The mid line matches the table's projected dates (same growth model).
  const latestNet = data?.series?.length ? data.series[data.series.length - 1]!.total : 0;
  const projection = useMemo(() => {
    if (latestNet <= 0) return [];
    const startYear = new Date().getFullYear();
    const g = 1 + rate / 100;
    const gLow = 1 + Math.max(rate - 2, 0) / 100;
    const gHigh = 1 + (rate + 2) / 100;
    const target = milestones[milestones.length - 1]?.threshold ?? latestNet * 4;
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
  }, [latestNet, rate, milestones]);
  const endVal = projection.length ? projection[projection.length - 1]!.value : 0;
  const refLines = milestones.filter((m) => m.threshold > latestNet && m.threshold <= endVal);

  // Where the reader stands in the distribution: the highest rung they have crossed that
  // speaks for a share of it. A rung they set themselves says nothing about the country,
  // so it is skipped here even when it is the last one behind them.
  const standing = [...milestones]
    .reverse()
    .flatMap((m) => (m.reached !== null && m.share !== null ? [m.share] : []))[0];
  const own = milestones.find((m) => m.custom);
  // Progress towards their own rung, capped: a rung already behind them is said in words
  // below rather than drawn as a bar past its own end.
  const ownPassed = own !== undefined && own.threshold <= latestNet;
  const ownProgress =
    own !== undefined && own.threshold > 0 ? Math.min(latestNet / own.threshold, 1) : 0;

  // Financial independence (4% safe withdrawal rule). Years to FI compound the
  // net worth at the chosen rate plus the last 12 months of savings.
  const SWR = 0.04;
  const annualExpenses = budget ? Number(budget.expenses) : 0;
  const annualSavings = budget ? Number(budget.available) : 0;
  const passiveIncome = latestNet * SWR;
  const fireNumber = annualExpenses > 0 ? annualExpenses / SWR : 0;
  const progress = fireNumber > 0 ? Math.min(latestNet / fireNumber, 1) : 0;
  let yearsToFire: number | null = null;
  if (fireNumber > 0 && latestNet < fireNumber) {
    let nw = latestNet;
    const g = 1 + rate / 100;
    for (let y = 1; y <= 60; y++) {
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
          help={t('projections.nothing.help')}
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
              {t('projections.fire.subtitle')}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
            <StatTile
              label={t('projections.fire.passive')}
              value={`${formatEur(passiveIncome)}`}
              sub={`${pf.amount(formatEur(passiveIncome / 12))}/${t('projections.fire.perMonth')}`}
              info={t('projections.fire.passiveInfo')}
              money
            />
            <StatTile
              label={t('projections.fire.number')}
              value={formatEur(fireNumber)}
              info={t('projections.fire.numberInfo')}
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
                contentStyle={TOOLTIP_STYLE}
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
            <h2 className="font-display text-lg tracking-tight">{t('projections.milestones')}</h2>
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              {t('projections.growth')}
              <input
                type="number"
                value={rate}
                min={-100}
                max={1000}
                step={0.5}
                onChange={(e) => setRate(Number(e.target.value))}
                className="no-spinner w-20 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink focus:border-brand focus:outline-none pointer-coarse:min-h-11"
              />
              <span>{t('projections.perYear')}</span>
            </label>
          </div>

          {/* Where they stand, said once and in words, above a ladder that otherwise only
              shows figures. Only when a rung with a share is behind them: told they are
              ahead of nobody, a reader starting out learns nothing they wanted to know. */}
          {standing !== undefined && (
            <p className="mb-4 text-sm text-ink-soft">
              {standing === 50
                ? t('projections.scale.standingHalf')
                : t('projections.scale.standing', { share: formatNumber(standing) })}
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
                  return (
                    <li key={m.threshold} className="flex gap-3">
                      {/* The rail: the rule joining this milestone to the one above, then the
                      dot itself, in one column so the dots line up whatever the row holds. */}
                      <div className="flex w-4 shrink-0 flex-col items-center">
                        <div
                          className={`w-0.5 flex-1 ${i === 0 ? '' : reached ? 'bg-positive/50' : 'bg-line'}`}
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
                          className={`w-0.5 flex-1 ${i === milestones.length - 1 ? '' : reached ? 'bg-positive/50' : 'bg-line'}`}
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
                        {i > 0 && (
                          <div
                            className={`h-0.5 w-28 shrink-0 grow ${reached ? 'bg-positive/50' : 'bg-line'}`}
                          />
                        )}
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

          <OwnMilestone
            stored={ownMilestone}
            onChange={setOwnMilestone}
            passed={ownPassed}
            progress={ownProgress}
          />

          <WealthByAge />

          <p className="mt-4 text-xs text-ink-faint">{t('projections.note')}</p>
          <p className="mt-2 text-xs text-ink-faint">{t('projections.scale.source')}</p>
          <p className="mt-2 text-xs text-ink-faint">{t('projections.scale.caveat')}</p>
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
 * block, under a sentence that says in as many words that they are gross where the rest of
 * the page is net, and that the two do not compare term for term. A reference the reader
 * can place themselves against, said honestly, beats both a wrong rung and a silence.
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
      <h3 className="font-display text-sm tracking-tight">{t('projections.byAge.title')}</h3>
      <p className="mt-1 text-xs text-ink-soft">{t('projections.byAge.warning')}</p>
      {/* Capped, and not spread over whatever the card has. Each row sets its label and
          its amount at opposite ends, so in a third of a 1 010 px card they sat 250 px
          apart and no eye pairs those: the amount aligns in its column, but only if the
          column is close to the width of what it holds. A phone is one column and already
          narrower than this, so it is untouched. */}
      <dl className="mt-3 grid max-w-3xl grid-cols-3 gap-x-6 gap-y-1.5 text-xs max-lg:grid-cols-2 max-md:grid-cols-1">
        {WEALTH_BY_AGE.map((band) => (
          <div key={band.key} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">{t(`projections.byAge.${band.key}`)}</dt>
            <dd className="whitespace-nowrap tnum text-ink">
              {formatEur(band.gross, { decimals: 0 })}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-ink-faint">{t('projections.byAge.source')}</p>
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
 */
function OwnMilestone({
  stored,
  onChange,
  passed,
  progress,
}: {
  stored: string;
  onChange: (next: string) => void;
  passed: boolean;
  progress: number;
}) {
  const { t } = useTranslation('analytics');
  const [draft, setDraft] = useState(stored);
  const [refused, setRefused] = useState(false);

  // The stored value is the truth. A save from another device lands here on the next load,
  // and a draft left behind must not quietly outrank it.
  useEffect(() => setDraft(stored), [stored]);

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
    <form onSubmit={submit} className="mt-6 border-t border-line pt-4">
      <h3 className="font-display text-sm tracking-tight">{t('projections.own.title')}</h3>
      <p className="mt-1 text-xs text-ink-soft">{t('projections.own.help')}</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-ink-soft" htmlFor="own-milestone">
          {t('projections.own.label')}
          <input
            id="own-milestone"
            type="number"
            inputMode="decimal"
            min={0}
            step={1000}
            value={draft}
            placeholder={t('projections.own.placeholder')}
            onChange={(e) => setDraft(e.target.value)}
            className="no-spinner w-40 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink pointer-coarse:min-h-11 focus:border-brand focus:outline-none"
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

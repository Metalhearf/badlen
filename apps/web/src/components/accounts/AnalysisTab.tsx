import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Area, AreaChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Loading } from '../ui';
import { InfoDot } from '../HoverCard';
import { AXIS, eurAxis, eurTooltip, LINE_CURSOR, TOOLTIP_STYLE } from '../../lib/chart';
import { formatEur, formatPercent } from '../../lib/format';
import { PALETTE } from '../../lib/assetClasses';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { useScopeAnalysis, type AnalysisScope, type ScopeAnalysis } from './analysis';
import { DETAIL_TRIO } from './DetailRows';
import { ChartFrame } from '../ChartFrame';

/**
 * The ongoing charge at or below which this row calls a scope optimised, as a
 * percentage per year.
 *
 * It is a threshold this application draws, not a rule anybody is held to, and the
 * sentence beside the badge says so in as many words. It is written here once so the
 * colour, the wording and the figure quoted in the wording cannot come apart: a badge
 * turning green at one number while the sentence under it quotes another is the exact
 * shape of a judgement nobody can check.
 */
const OPTIMISED_MAX_TER = 1;

/**
 * How many sectors are named before the rest is folded into one line.
 *
 * Three, because that is the number a reader can hold: the fourth onwards are what a
 * fund is diversified into rather than what it is made of. What is left is shown as one explicit "other sectors" bar and never
 * dropped, so the bars on screen still add up to the whole of what was analysed.
 */
const SECTORS_NAMED = 3;

/**
 * The Analyse row, at both levels of the accounts screen.
 *
 * One component for a category and for one account, on the same argument as the
 * Performance block above it: the two are one question a scale apart, and a reader
 * following a total down from Actions & Fonds to their PEA must not have to learn the
 * two figures again on the way.
 *
 * It was a tab of its own until 2026-08-19 and is the last row of the first tab now.
 * Last on purpose: an ongoing charge and a sector split are the two figures on this
 * screen that move least often, so they sit under the list the reader came to read.
 * And laid out on `DETAIL_TRIO`: three equal thirds on one line, changing shape at the
 * same panel width the Performance and Distribution band at the top of the screen changes
 * at, so the three rows read as three rows rather than as three drawings stacked. What
 * that costs is written on that constant.
 *
 * It answers three questions and refuses the fourth:
 *
 * **What it costs to hold.** The value-weighted ongoing charge of this scope's funds,
 * ETFs and shares, and what twenty years of it come to on today's value. Both come
 * from the rule the fees page runs on, so /frais and this row cannot disagree about
 * the same euros. The badge is a judgement and is written as one.
 *
 * **What it is made of.** The sector split the positions page already shows per line,
 * weighted by what each line is worth. It covers only the lines a source has a
 * breakdown for, and how much of the scope that is is printed under the bars: shares
 * adding up to 100 % of three quarters of a portfolio are honest only next to the
 * three quarters.
 *
 * **Nothing, when there is nothing to say.** A crypto wallet holds lines that carry
 * neither an ongoing charge nor a sector, and a securities account can be open and
 * still hold nothing. The row says which of those two it is looking at, in one
 * sentence, rather than drawing three zeros. It does not have to explain a balance
 * somebody typed either: a perimeter holding no securities at all is not drawn this row
 * in the first place, which is `categoryRows`/`accountRows` in categories.ts, and it is
 * the same decision one step earlier. The empty sentence for a category is therefore
 * about a category that does have a PEA or an assurance vie, none of which holds a line
 * yet, and it says exactly that.
 *
 * **Where it is asked, geography.** No source in this product answers it. See
 * `GeographySection` at the bottom of this file.
 */
export function AnalysisTab({ scope }: { scope: AnalysisScope }) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useScopeAnalysis(scope);
  const level = scope.kind === 'category' ? 'category' : 'account';

  if (isLoading || !data) {
    return (
      <Card>
        <Loading label={t('loading')} />
      </Card>
    );
  }

  // Nothing here can be read off what this scope holds, and the two reasons read
  // differently to whoever is holding it: an empty scope, and a scope full of lines
  // that are not securities. Neither is a reason to draw a card of zeros. This is not
  // the same absence as a row that is not drawn at all: a securities account holding
  // nothing yet is a place where the question has a meaning and no answer, and saying
  // so is the answer. `accountRows` is what removes the row where it never will have one.
  if (data.investedLines === 0) {
    return (
      <Card className="measure-card">
        <p className="measure text-sm text-ink-soft">
          {t(
            data.heldLines === 0
              ? `accounts.analysis.noLines.${level}`
              : `accounts.analysis.noFunds.${level}`,
          )}
        </p>
      </Card>
    );
  }

  return (
    // Three questions across, a third each, once there is room for three; one column
    // below that. `DETAIL_TRIO` carries why they are equal thirds and why the fallback is
    // three to one; what it costs *here* is that the sentence under the sector bars runs
    // to about thirty characters a line at a third of the panel and wraps to seven of
    // them. That is the price of the row being a row, and it is the right price to pay:
    // the reader compares an ongoing charge against what the money is made of far more
    // often than they read that sentence twice.
    //
    // Geography no longer hangs under the fees: it is the third column, which is also
    // what stops its width from ever coming out past its neighbours.
    <div className={DETAIL_TRIO}>
      <FeesSection data={data} level={level} />
      <SectorSection data={data} level={level} />
      <GeographySection />
    </div>
  );
}

/**
 * The fee scanner: what this scope is charged every year, and what that comes to.
 *
 * The percentage is the value-weighted average of the ongoing charges entered on this
 * scope's lines, which is a different thing from the average of the rates, and the
 * sentence under it says so along with how much of the scope declares one at all. A
 * reader whose only cheap line is the only one carrying a TER would otherwise read a
 * flattering figure with nothing on screen to warn them.
 */
function FeesSection({ data, level }: { data: ScopeAnalysis; level: 'category' | 'account' }) {
  const { t } = useTranslation('wealth');
  const pf = usePrivacyFormat();
  const stated = data.avgTer !== null;
  const optimised = data.avgTer !== null && data.avgTer <= OPTIMISED_MAX_TER;
  const ratedShare = data.investedValue > 0 ? (data.ratedValue / data.investedValue) * 100 : 0;

  return (
    // A column, for the same reason the curve at the top of this screen is one: the chart
    // at the bottom of this card is what spends any height the row hands it back.
    <Card className="animate-rise flex flex-col">
      <h2 className="mb-4 font-display text-lg tracking-tight">
        {t('accounts.analysis.fees.title')}
      </h2>

      {/* No rate is a sentence and never a figure. Written as one, in the display face
          the percentage would have had, it reads for a moment as the answer rather
          than as the absence of one, and this is the card a reader comes to for a
          number. So the whole line goes, judgement and threshold with it: there is
          nothing here to judge, and the projection below says what it ran at. */}
      {stated ? (
        <>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="tnum font-display text-3xl tracking-tight">
              {formatPercent(data.avgTer!, 2)}
            </p>
            {/* Its own words as well as its own colour: a green pill on a screen of
                money has to be readable by somebody who cannot see that it is green. */}
            <span
              className={clsx(
                'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium',
                'bg-surface-2',
                optimised ? 'text-positive' : 'text-ink-soft',
              )}
            >
              {t(
                optimised
                  ? 'accounts.analysis.fees.optimised'
                  : 'accounts.analysis.fees.notOptimised',
              )}
            </span>
            <span className="inline-flex items-center gap-1 text-sm text-ink-faint">
              {t(`accounts.analysis.fees.perYear.${level}`)}
              <InfoDot
                title={t('accounts.analysis.fees.threshold.title')}
                text={t('accounts.analysis.fees.threshold.text', {
                  threshold: formatPercent(OPTIMISED_MAX_TER, 2),
                })}
              />
            </span>
          </div>
          <p className="mt-1.5 measure text-xs text-ink-soft">
            <MoneyText>
              {t(`accounts.analysis.fees.restsOn.${level}`, {
                share: formatPercent(ratedShare, ratedShare < 99.95 ? 1 : 0),
                amount: formatEur(data.ratedValue, { decimals: 0 }),
              })}
            </MoneyText>
          </p>
        </>
      ) : (
        <p className="measure text-sm text-ink-soft">
          {t(`accounts.analysis.fees.noneEntered.${level}`)}
        </p>
      )}

      <div className="mt-5 flex flex-1 flex-col border-t border-line pt-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="tnum font-display text-2xl tracking-tight text-negative">
            <Money>{formatEur(data.projected.amount)}</Money>
          </p>
          <span className="text-sm text-ink-faint">
            {t('accounts.analysis.fees.projected', { years: data.projected.years })}
          </span>
        </div>
        <p className="mt-1 measure text-xs text-ink-faint">
          {t(
            stated
              ? 'accounts.analysis.fees.projectedNote'
              : 'accounts.analysis.fees.projectedNoteDefault',
            {
              ter: formatPercent(data.projected.ter, 2),
              years: data.projected.years,
            },
          )}
        </p>

        {/* The same 11 px ticks and small axis the performance curve beside it uses:
            those are the numbers that keep an amount and a year legible together
            inside a card on a 390 px screen. */}
        {/* A floor and not a height, and one floor rather than a phone value and a desktop
            one: 192 px is what this chart is worth reading at, and `flex-1` is what takes
            it up when the two cards beside it are the taller ones. The `sm:h-56` this
            replaces was a viewport breakpoint deciding the height of a box whose width now
            comes from a container query, so the two could disagree. */}
        <ChartFrame className="mt-4 min-h-48 flex-1" name={t('accounts.analysis.fees.title')}>
          <AreaChart data={data.costCurve} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="account-fees" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--negative)" stopOpacity={0.22} />
                <stop offset="100%" stopColor="var(--negative)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="year"
              {...AXIS}
              minTickGap={24}
              tickFormatter={(v: number) => t('accounts.analysis.fees.yearTick', { count: v })}
            />
            <YAxis {...eurAxis(pf)} />
            <Tooltip
              cursor={LINE_CURSOR}
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(label) =>
                t('accounts.analysis.fees.yearLabel', { count: Number(label) })
              }
              formatter={eurTooltip(pf, t('accounts.analysis.fees.tooltipLabel'))}
            />
            <Area
              type="monotone"
              dataKey="cost"
              stroke="var(--negative)"
              strokeWidth={2}
              fill="url(#account-fees)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartFrame>
      </div>
    </Card>
  );
}

/**
 * Sector exposure: the three largest, then everything else as one bar.
 *
 * The bars are the shares themselves rather than a scale of the largest, so a scope
 * with nothing above 12 % draws short bars and looks like what it is. The line under
 * them says what the shares are shares of, always, and not only when the coverage is
 * partial: a reader has to be able to tell a complete answer from a partial one
 * without knowing that the sentence appears in one case and not the other.
 */
function SectorSection({ data, level }: { data: ScopeAnalysis; level: 'category' | 'account' }) {
  const { t } = useTranslation('wealth');
  const complete = data.sectorCoverage >= 99.95;

  if (data.sectors.length === 0) {
    return (
      // No `measure-card` here: that class shrinks a card to its own paragraph past
      // 1280 px of *window*, and this one is a third of the panel now, which is already
      // the answer to a card being a metre of empty paper. Left on, it would pull this
      // column in from its track and read as a ragged edge beside its two neighbours.
      <Card className="animate-rise">
        <h2 className="mb-2 font-display text-lg tracking-tight">
          {t('accounts.analysis.sectors.title')}
        </h2>
        <p className="measure text-sm text-ink-soft">
          {t(`accounts.analysis.sectors.none.${level}`)}
        </p>
      </Card>
    );
  }

  const named = data.sectors.slice(0, SECTORS_NAMED);
  const rest = data.sectors.slice(SECTORS_NAMED).reduce((s, x) => s + x.pct, 0);
  const bars = [
    ...named.map((s, i) => ({
      key: s.key,
      label: t(`positions.sector.${s.key}`, s.key),
      pct: s.pct,
      color: PALETTE[i]!,
    })),
    // Rounded to the same decimal as the bars it sits under, so the four add to 100.
    ...(rest > 0.05
      ? [
          {
            key: 'other',
            label: t('positions.sectorOther'),
            pct: Math.round(rest * 100) / 100,
            color: 'var(--c-other)',
          },
        ]
      : []),
  ];

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">
        {t('accounts.analysis.sectors.title')}
      </h2>
      <ul className="flex flex-col gap-3">
        {bars.map((bar) => (
          <li key={bar.key}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              {/* Wrapped, never truncated. A third of the panel leaves this name 130 px at
                  1280 and 122 at 1024, and the widest name this product prints is
                  "Consumer defensive" at 128 -- so `truncate` here cut one name of twenty,
                  in English, at one window width, with no `title` and no tooltip to read it
                  by: a silent loss. Two lines cost this card height it has to spare, being
                  the shortest of the three on every width measured. `break-words` is for
                  the fallback, `t(key, key)` printing an unknown sector key as one token. */}
              <span className="min-w-0 break-words">{bar.label}</span>
              <span className="tnum shrink-0 font-medium">{formatPercent(bar.pct, 1)}</span>
            </div>
            {/* Hidden from the reading order: the figure above says it in words, and a
                bar announced as well would read every share twice. */}
            <span aria-hidden className="mt-1 block h-2 rounded-full bg-surface-2">
              <span
                className="block h-2 rounded-full"
                style={{ width: `${Math.min(100, bar.pct)}%`, background: bar.color }}
              />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 measure text-xs text-ink-faint">
        <MoneyText>
          {t(
            complete
              ? `accounts.analysis.sectors.coversAll.${level}`
              : `accounts.analysis.sectors.coversPart.${level}`,
            {
              share: formatPercent(data.sectorCoverage, 1),
              amount: formatEur(data.sectorCoverageValue, { decimals: 0 }),
            },
          )}
        </MoneyText>
      </p>
    </Card>
  );
}

/**
 * Geographic exposure, which this product cannot state.
 *
 * The section exists and is empty on purpose. Its copy names the sector exposure
 * rather than "the sectors above", because there are scopes with no sector split to be
 * above it: an assurance vie holding one fund the source does not cover draws this
 * panel under a sector panel that is itself an absence.
 *
 * The keyless source behind the sector
 * split gives a fund's sectors and its top holdings and no country breakdown, and
 * nothing else in the product records where a line's money is invested. What could be
 * built from what is here is a guess off a fund's name or its domicile, and a MSCI
 * World, the most widely held line there is, is exactly where such a guess is
 * furthest from the truth: it is domiciled in Ireland and holds about seven tenths of
 * its money in the United States. A wrong figure about somebody's money is worse than
 * no figure, so the panel says what it is waiting for and shows nothing.
 */
function GeographySection() {
  const { t } = useTranslation('wealth');
  return (
    // Third of the three and no longer under them, which is what a row of three asks and
    // costs this card nothing it was keeping: it was `measure-card` so that a paragraph
    // alone would not be a metre of empty paper, and a third of the panel is that same
    // answer taken from the layout instead of from the card. It also settles the width
    // this card must never exceed -- a card sticking ten pixels out from its neighbours
    // reads as a mistake, not as a measure -- since a grid track is a ceiling and
    // `fit-content` was not.
    <Card className="animate-rise">
      <h2 className="mb-2 font-display text-lg tracking-tight">
        {t('accounts.analysis.geo.title')}
      </h2>
      <p className="measure text-sm text-ink-soft">{t('accounts.analysis.geo.noSource')}</p>
    </Card>
  );
}

import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Loading } from '../ui';
import { InfoDot } from '../HoverCard';
import { TOOLTIP_STYLE } from '../../lib/chart';
import { chartNumber, formatEur, formatPercent } from '../../lib/format';
import { PALETTE } from '../../lib/assetClasses';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { useScopeAnalysis, type AnalysisScope, type ScopeAnalysis } from './analysis';

/**
 * The ongoing charge at or below which this tab calls a scope optimised, as a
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
 * Three, because that is the number a reader can hold: the maintainer asked for the top
 * three and the fourth onwards are what a fund is diversified into rather than what it
 * is made of. What is left is shown as one explicit "other sectors" bar and never
 * dropped, so the bars on screen still add up to the whole of what was analysed.
 */
const SECTORS_NAMED = 3;

/**
 * The Analyse tab, at both levels of the accounts screen.
 *
 * One component for a category and for one account, on the same argument as the
 * Performance tab beside it: the two are one question a scale apart, and a reader
 * following a total down from Actions & Fonds to their PEA must not have to learn the
 * two figures again on the way.
 *
 * It answers three questions and refuses the fourth:
 *
 * **What it costs to hold.** The value-weighted ongoing charge of this scope's funds,
 * ETFs and shares, and what twenty years of it come to on today's value. Both come
 * from the rule the fees page runs on, so /frais and this tab cannot disagree about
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
 * still hold nothing. The tab says which of those two it is looking at, in one
 * sentence, rather than drawing three zeros. What it no longer has to explain is a
 * balance somebody typed: a perimeter holding no securities at all is not shown this
 * tab in the first place, which is `categoryTabs`/`accountTabs` in categories.ts, and
 * it is the same decision one step earlier. The empty sentence for a category is
 * therefore about a category that does have a PEA or an assurance vie, none of which
 * holds a line yet, and it says exactly that.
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
  // that are not securities. Neither is a reason to draw a card of zeros.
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
    // Two questions side by side once there is room for both, and stacked below it.
    //
    // Three cards down a 1600 px column left every one of them four times wider than
    // what it had to say: a projection curve does not need 1300 px, and four sector
    // bars need it even less. Three fifths / two fifths rather than the 70/30 first
    // asked for, because under the bars lives a sentence about what they cover, and at
    // 30 % of this column that sentence falls back to forty characters a line, which is
    // the very defect this pass is here to remove. At three fifths the fee curve still
    // draws twenty years without dropping a tick.
    //
    // `xl` and not `lg`: at 1024 px the sidebar is already out, the column is 730 px,
    // and two fifths of it is 280 px, which is narrower than a phone.
    //
    // `items-start` so the shorter of the two keeps its own height instead of being
    // stretched into empty paper.
    <div className="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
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
    <Card className="animate-rise">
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
                optimised ? 'bg-positive/10 text-positive' : 'bg-surface-2 text-ink-soft',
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

      <div className="mt-5 border-t border-line pt-4">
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
        <div className="mt-4 h-48 sm:h-56">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.costCurve} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="account-fees" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--negative)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--negative)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="year"
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                minTickGap={24}
                tickFormatter={(v: number) => t('accounts.analysis.fees.yearTick', { count: v })}
              />
              <YAxis
                width={48}
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                tickFormatter={(v: number) => pf.axis(formatEur(v, { compact: true }))}
              />
              <Tooltip
                cursor={{ stroke: 'var(--line-strong)' }}
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(label) =>
                  t('accounts.analysis.fees.yearLabel', { count: Number(label) })
                }
                formatter={(v) => [
                  pf.amount(formatEur(chartNumber(v))),
                  t('accounts.analysis.fees.tooltipLabel'),
                ]}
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
          </ResponsiveContainer>
        </div>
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
      <Card className="animate-rise measure-card">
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
              <span className="min-w-0 truncate">{bar.label}</span>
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
    // Last, under the two above, which is where it belongs: it is waiting for a source
    // and has nothing to show, so it is not promoted beside them. No wider than what it
    // has to say either, a paragraph being the whole of this card, so the card is the
    // width of the paragraph rather than a metre of empty paper beside seven short
    // lines. It is left in the first column rather than spanning both so that width can
    // never come out past the card above it: a card sticking ten pixels out from the one
    // it sits under reads as a mistake, not as a measure.
    <Card className="animate-rise measure-card">
      <h2 className="mb-2 font-display text-lg tracking-tight">
        {t('accounts.analysis.geo.title')}
      </h2>
      <p className="measure text-sm text-ink-soft">{t('accounts.analysis.geo.noSource')}</p>
    </Card>
  );
}

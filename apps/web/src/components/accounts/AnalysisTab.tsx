import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Area, AreaChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Loading } from '../ui';
import { GhostBlock, useGhostBlock } from '../ghost/GhostPage';
import { InfoDot } from '../HoverCard';
import { AXIS, eurAxis, eurTooltip, LINE_CURSOR } from '../../lib/chart';
import { formatEur, formatPercent } from '../../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { useScopeAnalysis, type AnalysisScope, type ScopeAnalysis } from './analysis';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';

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
 * fund is diversified into rather than what it is made of. What is left is folded into
 * one explicit share and never dropped, so what is on screen still adds up to the whole
 * of what was analysed. Read by the ring that draws them (`AccountViews`).
 */
export const SECTORS_NAMED = 3;

/**
 * The Analyse row, at both levels of the accounts screen.
 *
 * One component for a category and for one account, on the same argument as the
 * Performance block above it: the two are one question a scale apart, and a reader
 * following a total down from Actions & Fonds to their PEA must not have to learn the
 * two figures again on the way.
 *
 * It was a tab of its own until 2026-08-19 and is the last row of the first tab now.
 * Last on purpose: an ongoing charge is the figure on this screen that moves least often,
 * so it sits under the list the reader came to read.
 *
 * It answers one question and refuses another:
 *
 * **What it costs to hold.** The value-weighted ongoing charge of this scope's funds,
 * ETFs and shares, and what twenty years of it come to on today's value. Both come
 * from the rule the fees page runs on, so /frais and this row cannot disagree about
 * the same euros. The badge is a judgement and is written as one.
 *
 * **What it is made of, no longer.** The sector split was the second block of this row
 * until 2026-09-05. It answers "how is this split", which is the ring's question and not
 * this one, so it is a view of the ring's card now, behind that card's own selector
 * (`AccountViews`). The route still answers it here -- `useScopeAnalysis` is what both
 * read -- and `SECTORS_NAMED` still says how many of them get a name.
 *
 * **Nothing, when there is nothing to say.** A crypto wallet holds lines that carry
 * neither an ongoing charge nor a sector, and a securities account can be open and
 * still hold nothing. The block says which of those two it is looking at, in one
 * sentence, rather than drawing a zero. It does not have to explain a balance
 * somebody typed either: a perimeter holding no securities at all is not drawn this block
 * in the first place, which is `categoryRows`/`accountRows` in categories.ts, and it is
 * the same decision one step earlier. The empty sentence for a category is therefore
 * about a category that does have a PEA or an assurance vie, none of which holds a line
 * yet, and it says exactly that.
 *
 * **What it does not hold.** A geographic split. No source in this product answers that
 * question, and this row carried a full card saying so on every securities perimeter --
 * four screens on the demonstration account -- ending on "Cet onglet attend une source",
 * a sentence about a tab bar that stopped having five tabs on 2026-08-19. This file's own
 * rule is the one that took it out: a block drawn over nothing promises an answer and
 * hands back an apology, which is why a wallet of crypto gets one sentence here rather
 * than three cards of zeros. The absence is not worth a card of its own.
 */
export function AnalysisTab({ scope }: { scope: AnalysisScope }) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useScopeAnalysis(scope);
  const level = scope.kind === 'category' ? 'category' : 'account';
  const asGhost = useGhostBlock(isLoading || !data);

  // The costs and the composition drawn from the screen's sample answer, at the height
  // they will have: the card below is one line tall and the one it stands for is 450px.
  if (asGhost)
    return (
      <GhostBlock label={t('loading')}>
        <AnalysisTab scope={scope} />
      </GhostBlock>
    );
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
      <Card>
        <p className="measure-line text-sm text-ink-soft">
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
    /* One block, and no row. What a perimeter is made of is one of the readings of "how
       is it split", so the sector split moved into the ring's card behind a selector (see
       `AccountSplit`); what is left here is the block that answers another question --
       what holding it costs -- and a row of one block is not a row. */
    <FeesSection data={data} level={level} />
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
          <p className="mt-1.5 measure-line text-xs text-ink-soft">
            <MoneyText>
              {t(`accounts.analysis.fees.restsOn.${level}`, {
                share: formatPercent(ratedShare, ratedShare < 99.95 ? 1 : 0),
                amount: formatEur(data.ratedValue, { decimals: 0 }),
              })}
            </MoneyText>
          </p>
        </>
      ) : (
        <p className="measure-line text-sm text-ink-soft">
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
        <p className="mt-1 measure-note text-xs text-ink-faint">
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
        {/* A height and `grow`, one value rather than a phone one and a desktop one:
            192 px is what this chart is worth reading at, and `grow` is what takes it up
            when the card beside it is the taller one. The `sm:h-56` this replaces was a
            viewport breakpoint deciding the height of a box whose width now comes from a
            container query, so the two could disagree.

            Never `min-h` with `flex-1`, which is what stood here: a flex item whose basis
            is zero has no definite height for the `height: 100%` container `ChartFrame`
            puts inside it, so the chart is drawn at zero under the blank paper the
            `min-height` reserves, on every card whose own height is its content. This one
            was saved by the row it sits in always stretching it; the Performance curve
            beside it was not, and drew nothing at all on a passbook. `chartFrameHeight`
            in `src/test` refuses the pair now. */}
        <ChartFrame className="mt-4 h-48 grow" name={t('accounts.analysis.fees.title')}>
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
              content={<ChartTooltip />}
              labelFormatter={(label) =>
                t('accounts.analysis.fees.yearLabel', { count: Number(label) })
              }
              formatter={eurTooltip(t('accounts.analysis.fees.tooltipLabel'))}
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

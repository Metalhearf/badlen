import { useId, useMemo, useState } from 'react';
import {
  LEGAL_MONTHLY_HOURS,
  LEGAL_WEEKLY_HOURS,
  PAYROLL_RATES,
  payrollBreakdown,
} from '@badlen/shared';
import { Trans, useTranslation } from 'react-i18next';
import { Area, ComposedChart, Line, ReferenceDot, Tooltip, XAxis, YAxis } from 'recharts';
import { AXIS, EUR_TICK, IN_FRONT } from '../../lib/chart';
import { spellDate } from '../../lib/date';
import { chartNumber, formatEur, formatNumber, formatPercent } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, SourceNote, ToolShell, TOOL_COLORS } from './toolkit';
import { ChartFrame } from '../ChartFrame';
import { ChartTooltip } from '../ChartTooltip';
import { InfoDot } from '../HoverCard';
import { IconCaretUp } from '../icons';
import { Button, Card, Chip, LinkPill, Switch } from '../ui';

/**
 * Gross to net, for one employee of the French private sector.
 *
 * The schedule and the arithmetic are in `@badlen/shared`'s `payroll.ts`, pinned there
 * against the Urssaf's own model. This file is the screen, and four of its decisions are
 * the point of the tool rather than details of it:
 *
 * **Who it is for is said beside the figure, not asked before it.** A fonctionnaire and a
 * self-employed reader are on a different model — retenue pour pension civile, RAFP on
 * bonuses, no Agirc-Arrco; or an assiette that depends on a tax regime — and handing
 * either of them a private-sector number quietly is the one failure this tool exists to
 * avoid. This screen used to ask the scheme first and refuse two of its three answers,
 * which is a worse way of saying no than not offering the choice: a control whose other
 * values only ever print a refusal is a question the product already knows the answer to.
 * The sentence under the amount says it instead, and it sits with the amount because that
 * is where the mistake would be made — a reader holding their own payslip against this
 * screen is looking at the figure, not at the field they filled three steps ago.
 *
 * **What explains is folded, what warns is not.** Every other sentence this screen used to
 * print — how the hour is counted, what a cadre pays that a non-cadre does not, what the
 * special cases hold, why the withholding box is empty — answers a question, and a reader
 * who is not asking it was reading a form made of paragraphs. They are behind `InfoDot`,
 * the one information mark the rest of the application explains things with, each on the
 * control it is about. The sentence above is the exception and is split rather than
 * folded: who the figure is for stays in print, the qualification goes behind the mark.
 * A warning nobody sees is not a warning, and the one reader it is for is precisely the
 * one who does not know they should hover.
 *
 * **The amount is asked three ways at once.** Hourly, monthly and yearly are one number
 * in three units: the monthly figure is the state and the other two are derived, so typing
 * in any of the three moves the other two and nothing can drift. Hourly needs a basis, and
 * the basis is the legal week (`LEGAL_MONTHLY_HOURS`), named on screen rather than
 * assumed. The contractual share multiplies the hours once and only once: a half time's
 * hourly rate is an ordinary hourly rate, it is the month that is half.
 *
 * **Health cover and the withholding rate are empty, not zero.** Company health cover has
 * been compulsory since 2016, so nobody's is zero; the default withholding rate is a scale
 * voted every year, and estimating it would produce a figure the reader believes. Both
 * fields report `null` while unstated, the result says so in as many words, and the
 * sentence under it changes the moment they are filled. It is the habit this application
 * already keeps for a holding with no price.
 */

/** How many points the curve is drawn from. Enough to look smooth, few enough to be free. */
const CURVE_POINTS = 48;

/**
 * Every rate a sentence on this screen quotes, handed to `t` as a value.
 *
 * Interpolated and never written out in the locale files, so a schedule changed in
 * `payroll.ts` cannot leave a note underneath saying last year's figure. It is the
 * cheaper half of what `taxRates.test.ts` has to do with a test, and it is available
 * here because these sentences are rendered by code rather than read as content.
 */
const csgCrdsPct =
  PAYROLL_RATES.csgDeductiblePct + PAYROLL_RATES.csgNonDeductiblePct + PAYROLL_RATES.crdsPct;

function noteValues() {
  return { rate: formatPercent(PAYROLL_RATES.sicknessLocalPct, 2) };
}

export function NetSalary() {
  const { t } = useTranslation('tools');
  // A new key, and not the `…:brut` the chip group used to fill: that one held an amount
  // whose unit was a second stored value, so reading it now would take a yearly salary
  // for a monthly one and print a net four times too small. A reader coming back loses a
  // typed amount once, which is what a convenience is worth against a wrong figure.
  const [monthlyGross, setMonthlyGross] = usePersistentState(
    'badlen:outils:salaire:brutMensuel',
    3000,
  );
  const [executive, setExecutive] = usePersistentState('badlen:outils:salaire:statut', false);
  const [alsace, setAlsace] = usePersistentState('badlen:outils:salaire:alsace', false);
  const [workingTime, setWorkingTime] = usePersistentState('badlen:outils:salaire:quotite', 100);
  const [coverEmployee, setCoverEmployee] = usePersistentState<number | null>(
    'badlen:outils:salaire:mutuelleSalarie',
    null,
  );
  const [coverEmployer, setCoverEmployer] = usePersistentState<number | null>(
    'badlen:outils:salaire:mutuelleEmployeur',
    null,
  );
  const [withholding, setWithholding] = usePersistentState<number | null>(
    'badlen:outils:salaire:tauxPas',
    null,
  );
  // Not persisted: a fold is where the reader is in this session, not a preference.
  const [extrasOpen, setExtrasOpen] = useState(false);
  const extrasPanelId = useId();
  const alsaceLabelId = useId();

  /**
   * The hours a month of this contract is, and the bridge between the three amounts.
   *
   * The contractual share enters here and nowhere else on the amount: `payrollBreakdown`
   * also reads it, but to prorate the *ceiling*, which is a different rule (article
   * R243-10) on a different quantity. Were the share applied to the salary as well, a
   * half time typed as an hourly rate would come out at a quarter of a month.
   */
  const monthlyHours = LEGAL_MONTHLY_HOURS * (Math.max(0, workingTime) / 100);

  const input = {
    monthlyGross,
    executive,
    alsaceMoselle: alsace,
    workingTimePct: workingTime,
    healthCoverEmployee: coverEmployee,
    healthCoverEmployer: coverEmployer,
    withholdingPct: withholding,
  };

  // The dependencies are the fields of `input` spelled out, the object itself being rebuilt
  // on every render.
  const result = useMemo(
    () => payrollBreakdown(input),
    [monthlyGross, executive, alsace, workingTime, coverEmployee, coverEmployer, withholding],
  );

  /**
   * The curve: net against gross, from nothing to three times what the reader typed, and
   * never past the eighth ceiling where this schedule's tranches end.
   *
   * It is here to answer the one question the breakdown cannot: the share taken is nearly
   * flat, so there is no step where earning more leaves less. The dashed line above is the
   * gross itself, and the gap between the two lines is the contribution.
   */
  const curve = useMemo(() => {
    const ceiling = PAYROLL_RATES.pmss * PAYROLL_RATES.tranche2Ceilings;
    const top = Math.min(Math.max(monthlyGross, 500) * 3, ceiling);
    return Array.from({ length: CURVE_POINTS + 1 }, (_, i) => {
      const g = (top * i) / CURVE_POINTS;
      return {
        gross: g,
        net: payrollBreakdown({ ...input, monthlyGross: g }).netBeforeTax,
      };
    });
    // Same fields as above; the withholding is left out because it scales the whole curve
    // by a constant and the curve does not draw the net after tax.
  }, [monthlyGross, executive, alsace, workingTime, coverEmployee, coverEmployer]);

  /**
   * The same amount, seen by the hour and by the year.
   *
   * The month is the stored state and these two are views of it, rounded only where they
   * are drawn. Typing into either one divides back through `monthlyHours` into the state,
   * so the three boxes agree at every keystroke and no rounding accumulates: the reader's
   * own figure is kept whole and the other two are recomputed from it rather than from
   * each other.
   */
  const hourlyGross = monthlyHours > 0 ? monthlyGross / monthlyHours : 0;
  const hourlyNet = monthlyHours > 0 ? result.netBeforeTax / monthlyHours : 0;
  const annualNet = round2(result.netBeforeTax) * 12;
  const csgOnEmployerCover = (coverEmployer ?? 0) * (csgCrdsPct / 100);
  const coverStated = coverEmployee !== null && coverEmployer !== null;
  const afterTax =
    result.netAfterTax === null
      ? null
      : t('netSalary.netAfterTax', {
          amount: formatEur(result.netAfterTax),
          rate: formatPercent(withholding ?? 0, 1),
        });

  const shell = (
    <ToolShell
      inputs={
        <>
          {/* Three boxes and no unit to pick. A reader comparing a job offer quoted by
              the year against the net they are paid by the month was converting in their
              head between two screens of this one tool; here they type into whichever box
              their own figure is in and read the other two. Each box is a view of
              `monthlyGross`, so there is no unit stored anywhere to disagree with an
              amount.

              The basis of the hour is stated rather than assumed, and it moves with the
              contractual share because that is the figure the hour is actually counted
              on. It is behind the mark on the field it is the basis of: it answers a
              question about this box, and a reader who is not asking it reads three boxes
              rather than three boxes and a paragraph. The hours are interpolated from
              `payroll.ts` and never written into the locale files, for the reason
              `noteValues` gives above. */}
          <NumberField
            label={t('netSalary.field.gross.hour')}
            hint={t(workingTime === 100 ? 'netSalary.hoursBasis' : 'netSalary.hoursBasisPartTime', {
              weekly: formatNumber(LEGAL_WEEKLY_HOURS),
              hours: formatNumber(monthlyHours, { decimals: 2 }),
              share: formatPercent(workingTime, 0),
            })}
            value={round2(hourlyGross)}
            onChange={(v) => setMonthlyGross(v * monthlyHours)}
            step={1}
            min={0}
            decimals={2}
            unit="€"
          />
          <NumberField
            label={t('netSalary.field.gross.month')}
            value={round2(monthlyGross)}
            onChange={setMonthlyGross}
            step={100}
            min={0}
            decimals={2}
            unit="€"
          />
          <NumberField
            label={t('netSalary.field.gross.year')}
            value={round2(monthlyGross * 12)}
            onChange={(v) => setMonthlyGross(v / 12)}
            step={1000}
            min={0}
            decimals={2}
            unit="€"
          />

          {/* A field whose effect is almost nil, saying so behind its own mark. A cadre
              looks for the field, finds it, and finds the reason it changes so little one
              hover away — which is worth more than the field being absent and the question
              going unanswered, and costs every other reader no paragraph. */}
          <ChipGroup
            label={t('netSalary.field.status')}
            hint={t('netSalary.statusNote', {
              apec: formatPercent(PAYROLL_RATES.apecPct, 3),
              cover: formatPercent(PAYROLL_RATES.executiveDeathCoverT1Pct, 1),
              cost: formatEur(
                PAYROLL_RATES.executiveDeathCoverT1Pct *
                  0.01 *
                  PAYROLL_RATES.pmss *
                  csgCrdsPct *
                  0.01,
              ),
            })}
            options={[
              { value: false, label: t('netSalary.status.nonExecutive') },
              { value: true, label: t('netSalary.status.executive') },
            ]}
            value={executive}
            onChange={setExecutive}
          />

          <div>
            {/* What is behind the button, beside the button. It was a line of its own
                underneath, which is four words a reader has to read every time to learn
                nothing they could not learn by pressing the button, and which stayed on
                screen naming the four fields once the panel was open and labelling
                them. The gap is wider than this app's usual one: under a coarse pointer
                the mark stretches an invisible 44px square well past its own 14px, and at
                6px that square would take the last pixels of the button beside it. */}
            <span className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                aria-expanded={extrasOpen}
                aria-controls={extrasOpen ? extrasPanelId : undefined}
                onClick={() => setExtrasOpen((it) => !it)}
              >
                {t('netSalary.extras.toggle')}
                {/* The caret points at the panel: down while it is closed, up while it is
                    open. `aria-hidden` because `aria-expanded` on the button already says
                    the same thing to a reader working by ear. */}
                <IconCaretUp
                  width={14}
                  height={14}
                  aria-hidden
                  className={extrasOpen ? '' : 'rotate-180'}
                />
              </Button>
              <InfoDot text={t('netSalary.extras.summary')} title={t('netSalary.extras.toggle')} />
            </span>
            {extrasOpen && (
              <div id={extrasPanelId} className="mt-4 flex flex-col gap-5">
                <div>
                  {/* The heading is visible and the switch is named by it, rather than
                      the switch carrying an `aria-label` nobody with eyes can read: a
                      bare toggle between two labelled fields says nothing about what it
                      turns on. */}
                  <span className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-ink-faint">
                    <span id={alsaceLabelId} className="min-w-0">
                      {t('netSalary.field.alsace')}
                    </span>
                    {/* The three departments and the rate they still pay, behind the mark
                        rather than under the switch: a reader outside them has nothing to
                        read, and one of them has the whole sentence one hover away. The
                        mark carries it as its own accessible name, so it no longer has to
                        be tied to the switch with `aria-describedby`. */}
                    <InfoDot
                      text={t('netSalary.field.alsaceHelp', noteValues())}
                      title={t('netSalary.field.alsace')}
                    />
                  </span>
                  <Switch checked={alsace} onChange={setAlsace} labelledBy={alsaceLabelId} />
                </div>
                <NumberField
                  label={t('netSalary.field.workingTime')}
                  value={workingTime}
                  onChange={setWorkingTime}
                  step={5}
                  min={1}
                  max={100}
                  unit="%"
                />
                <NumberField
                  optional
                  label={t('netSalary.field.coverEmployee')}
                  value={coverEmployee}
                  onChange={setCoverEmployee}
                  placeholder={t('netSalary.field.unstated')}
                  step={5}
                  min={0}
                  decimals={2}
                  unit="€"
                />
                <NumberField
                  optional
                  label={t('netSalary.field.coverEmployer')}
                  value={coverEmployer}
                  onChange={setCoverEmployer}
                  placeholder={t('netSalary.field.unstated')}
                  step={5}
                  min={0}
                  decimals={2}
                  unit="€"
                />
                {/* Why the box is empty and stays empty, behind the mark on the box it
                    is about. */}
                <NumberField
                  optional
                  label={t('netSalary.field.withholding')}
                  hint={t('netSalary.field.withholdingHelp')}
                  value={withholding}
                  onChange={setWithholding}
                  placeholder={t('netSalary.field.unstated')}
                  step={0.5}
                  min={0}
                  max={43}
                  decimals={1}
                  unit="%"
                />
              </div>
            )}
          </div>
        </>
      }
      result={
        <>
          <div className="@container rounded-card bg-brand-soft px-6 py-5 text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-brand">
              {t('netSalary.netTitle')}
            </p>
            {/* A euro amount is unbreakable, French using non-breaking thousands
                separators, so this one bled 121 px past its card in the half-width panel
                of a 1024 px window. Sized to the card's own width with container queries,
                the way `StatTile` already sizes the amounts of the metrics grid, rather
                than to the window's: what it has to fit in is this box, and the window
                says nothing about how wide this box ended up. */}
            <p className="tnum font-display text-2xl tracking-tight text-brand @[13rem]:text-3xl @[17rem]:text-4xl @[21rem]:text-5xl">
              {formatEur(result.netBeforeTax)}
            </p>
            {/* The hour and the year, beside the month rather than instead of it: the
                pills, the curve and the sentence below are all monthly, so the month
                stays the figure this card is built around and the other two are read off
                it. */}
            <p className="mt-1 text-xs text-brand">
              {t('netSalary.netAlso', {
                hour: formatEur(hourlyNet),
                year: formatEur(annualNet),
              })}
            </p>
            {afterTax && (
              <p className="mt-3 border-t border-line pt-3 text-sm text-brand">{afterTax}</p>
            )}
          </div>

          {/* What the scheme selector used to say by refusing two of its three values,
              said once where the figure is. A reader checking their own payslip against
              this screen is looking at the amount; a condition three fields above it is a
              condition they filled in and stopped reading.

              It is the one sentence on this screen that is NOT folded away, and the split
              is where the care goes: who the figure is for stays in print beside the
              figure, because a fonctionnaire who does not hover reads a private-sector net
              with nothing on screen saying so. What is behind the mark is the
              qualification — the scheme, the contract, the place, the month — which only a
              reader already inside the private sector is checking. */}
          <p className="mt-3 flex items-center gap-1.5 measure-line text-xs leading-relaxed text-ink-faint">
            <span>{t('netSalary.covers')}</span>
            <InfoDot text={t('netSalary.coversDetail')} />
          </p>

          <div className="mt-5 mb-5 flex flex-wrap justify-center gap-2">
            <Pill
              color={TOOL_COLORS.initial}
              label={t('netSalary.pill.gross')}
              value={formatEur(result.monthlyGross)}
            />
            <Pill
              color={TOOL_COLORS.contributions}
              label={t('netSalary.pill.contributions')}
              value={formatEur(result.employeeContributions)}
            />
            <Pill
              color={TOOL_COLORS.interest}
              label={t('netSalary.pill.share')}
              value={formatPercent(100 - result.contributionRatePct, 1)}
            />
          </div>

          <ChartFrame className="mt-1 h-64" name={t('netSalary.chartName')}>
            <ComposedChart data={curve} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <defs>
                <linearGradient id="net-salary-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="gross"
                type="number"
                domain={[0, 'dataMax']}
                {...AXIS}
                tickFormatter={EUR_TICK}
                ticks={tickTriple(curve)}
              />
              {/* Pinned to zero at the bottom. A health cover is a fixed amount, so
                  the arithmetic goes negative for the first twenty-odd euros of gross,
                  a region no salary is in; left to scale itself around it recharts gave
                  the whole axis a -3 k floor and squashed the reading. */}
              <YAxis
                width={48}
                {...AXIS}
                tickFormatter={EUR_TICK}
                domain={[0, 'dataMax']}
                allowDataOverflow
              />
              <Tooltip
                isAnimationActive={false}
                content={<ChartTooltip typedInPage />}
                labelFormatter={(l) =>
                  t('netSalary.chartAt', { amount: formatEur(chartNumber(l)) })
                }
                formatter={(v, name) => [
                  formatEur(chartNumber(v)),
                  name === 'net' ? t('netSalary.pill.net') : t('netSalary.pill.gross'),
                ]}
              />
              <Line
                type="monotone"
                dataKey="gross"
                stroke="var(--ink-faint)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="net"
                stroke="var(--brand)"
                strokeWidth={2}
                fill="url(#net-salary-fill)"
                dot={false}
                isAnimationActive={false}
              />
              {/* The reader's own point, when the curve reaches it. Past the eighth
                  ceiling it does not, and the line under the chart says so rather than
                  the dot being pinned to an edge it does not sit on. */}
              {!result.overTrancheCeiling && result.monthlyGross > 0 && (
                <ReferenceDot
                  x={result.monthlyGross}
                  y={result.netBeforeTax}
                  r={4}
                  fill="var(--brand)"
                  stroke="var(--surface)"
                  strokeWidth={2}
                  {...IN_FRONT}
                />
              )}
            </ComposedChart>
          </ChartFrame>
          <p className="mt-2 text-center text-xs text-ink-faint">
            {result.overTrancheCeiling
              ? t('netSalary.chartStops', {
                  ceiling: formatEur(PAYROLL_RATES.pmss * PAYROLL_RATES.tranche2Ceilings),
                })
              : t('netSalary.chartNote')}
          </p>
        </>
      }
    />
  );

  return (
    <div className="flex flex-col gap-5">
      {shell}
      {/* The sentence gets the whole width and not the half the result panel has. It
          used to sit under a thirteen-row payslip, which is what the width was for; the
          table is gone — half a bulletin de paie beside a real one is a list of missing
          lines, and a reader who finds lines missing concludes the figure is wrong — and
          the sentence it summed up is what the reader was told to keep. A card of its
          own, below the two columns, because it is the one reading that applies to the
          whole screen rather than to the panel it would otherwise be squeezed into. */}
      <Card className="animate-rise flex flex-col">
        <p className="measure-line self-center text-center text-sm leading-relaxed text-ink-soft">
          <Trans
            t={t}
            i18nKey="netSalary.summary"
            values={{
              gross: formatEur(result.monthlyGross),
              contributions: formatEur(result.employeeContributions),
              net: formatEur(result.netBeforeTax),
              share: formatPercent(100 - result.contributionRatePct, 1),
            }}
            components={{ b: <b className="text-ink" /> }}
          />{' '}
          {coverStated ? (
            <Trans
              t={t}
              i18nKey="netSalary.summaryCover"
              values={{
                employee: formatEur(coverEmployee),
                csg: formatEur(csgOnEmployerCover),
              }}
              components={{ b: <b className="text-ink" /> }}
            />
          ) : (
            t('netSalary.summaryNoCover')
          )}
        </p>

        {/* The day the schedule took effect, read off the same `since` the freshness
            test reads, so the note and the guard cannot name two different years. The
            texts behind each line go behind the mark: a reader checking an amount wants
            the date at a glance and the articles only when they are checking the date. */}
        <SourceNote
          text={t('netSalary.sourceLine', {
            date: spellDate(PAYROLL_RATES.since),
            ceiling: formatEur(PAYROLL_RATES.pmss),
          })}
          detail={(t('netSalary.sources', { returnObjects: true }) as string[]).join('\n')}
        />

        {/* A way out and no pre-fill. A figure carried between two calculators is a
            figure whose origin the reader can no longer see, and there is no shared
            store between them to carry it in anyway.

            `LinkPill` is the house affordance for a door out of the page: the bordered
            pill with an arrow the Learn area draws its cross references with, so a
            reader who has met one anywhere in the application knows this one leads
            somewhere rather than doing something here. The 44px floor under a thumb
            comes with it, where the text link this replaces had to ask for it by hand
            and say why. */}
        <div className="mt-3 flex justify-center">
          <LinkPill to="/outils/budget-mensuel">{t('netSalary.toBudget')}</LinkPill>
        </div>
      </Card>
    </div>
  );
}

/**
 * A two-state choice drawn as the pair of chips the mortgage simulator used to switch
 * between its two modes, before each of those modes became a calculator of its own and
 * the chip went with them, with `aria-pressed` so the state is announced rather than
 * only drawn.
 */
function ChipGroup<T extends string | boolean>({
  label,
  options,
  value,
  onChange,
  hint,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  /** The sentence explaining the choice, behind the house mark beside its heading. */
  hint?: string;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-ink-faint">
        <span className="min-w-0">{label}</span>
        {hint && <InfoDot text={hint} title={label} />}
      </span>
      <div className="inline-flex gap-1 rounded-[var(--radius-sm)] border border-line bg-surface p-0.5">
        {options.map((option) => (
          <Chip
            key={String(option.value)}
            active={option.value === value}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

/** Three ticks: nothing, the middle, the end. recharts draws every one it is given. */
function tickTriple(curve: { gross: number }[]): number[] {
  if (curve.length === 0) return [];
  const last = curve[curve.length - 1]!.gross;
  return [0, last / 2, last];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

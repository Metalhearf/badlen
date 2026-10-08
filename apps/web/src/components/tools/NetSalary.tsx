import { useId, useMemo, useState } from 'react';
import {
  LEGAL_MONTHLY_HOURS,
  LEGAL_WEEKLY_HOURS,
  PAYROLL_RATES,
  payrollBreakdown,
} from '@badlen/shared';
import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router';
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
import { Button, Card, Chip, Switch } from '../ui';

/**
 * Gross to net, for one employee of the French private sector.
 *
 * The schedule and the arithmetic are in `@badlen/shared`'s `payroll.ts`, pinned there
 * against the Urssaf's own model. This file is the screen, and three of its decisions are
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

/** The order of a bulletin de paie clarifié (arrêté of 25 February 2016), family by family. */
const FAMILIES = [
  { key: 'health', lines: ['sickness', 'healthCover'] },
  {
    key: 'pension',
    lines: [
      'oldAgeCapped',
      'oldAgeUncapped',
      'supplementaryT1',
      'cegT1',
      'supplementaryT2',
      'cegT2',
      'cet',
    ],
  },
  { key: 'unemployment', lines: ['unemployment'] },
  { key: 'other', lines: ['apec'] },
  { key: 'csg', lines: ['csgDeductible', 'csgNonDeductible'] },
] as const;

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
  return {
    rate: formatPercent(PAYROLL_RATES.sicknessLocalPct, 2),
    abated: formatPercent(100 - PAYROLL_RATES.csgAbatementPct, 2),
    csgNd: formatPercent(PAYROLL_RATES.csgNonDeductiblePct, 2),
    crds: formatPercent(PAYROLL_RATES.crdsPct, 2),
    apecCeilings: formatNumber(PAYROLL_RATES.apecCeilings),
  };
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
  const alsaceHelpId = useId();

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
              amount. */}
          <NumberField
            label={t('netSalary.field.gross.hour')}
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
          {/* The basis of the hour, stated rather than assumed, and it moves with the
              contractual share because that is the figure the hour is actually counted
              on. The hours are interpolated from `payroll.ts` and never written into the
              locale files, for the reason `noteValues` gives above. */}
          <p className="-mt-2 measure-line text-xs leading-relaxed text-ink-faint">
            {t(workingTime === 100 ? 'netSalary.hoursBasis' : 'netSalary.hoursBasisPartTime', {
              weekly: formatNumber(LEGAL_WEEKLY_HOURS),
              hours: formatNumber(monthlyHours, { decimals: 2 }),
              share: formatPercent(workingTime, 0),
            })}
          </p>

          <div>
            <ChipGroup
              label={t('netSalary.field.status')}
              options={[
                { value: false, label: t('netSalary.status.nonExecutive') },
                { value: true, label: t('netSalary.status.executive') },
              ]}
              value={executive}
              onChange={setExecutive}
            />
            {/* A field whose effect is almost nil, saying so. A cadre looks for it, finds
                it, and learns why it changes so little — which is worth more than the
                field being absent and the question going unanswered. */}
            <p className="mt-2 measure-line text-xs leading-relaxed text-ink-faint">
              {t('netSalary.statusNote', {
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
            </p>
          </div>

          <div>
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
            <p className="mt-1.5 text-xs text-ink-faint">{t('netSalary.extras.summary')}</p>
            {extrasOpen && (
              <div id={extrasPanelId} className="mt-4 flex flex-col gap-5">
                <div>
                  {/* The heading is visible and the switch is named by it, rather than
                      the switch carrying an `aria-label` nobody with eyes can read: a
                      bare toggle between two labelled fields says nothing about what it
                      turns on. */}
                  <span
                    id={alsaceLabelId}
                    className="mb-1 block text-xs font-medium uppercase tracking-wider text-ink-faint"
                  >
                    {t('netSalary.field.alsace')}
                  </span>
                  <Switch
                    checked={alsace}
                    onChange={setAlsace}
                    labelledBy={alsaceLabelId}
                    describedBy={alsaceHelpId}
                  />
                  <p
                    id={alsaceHelpId}
                    className="mt-1.5 measure-line text-xs leading-relaxed text-ink-faint"
                  >
                    {t('netSalary.field.alsaceHelp', noteValues())}
                  </p>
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
                <NumberField
                  optional
                  label={t('netSalary.field.withholding')}
                  value={withholding}
                  onChange={setWithholding}
                  placeholder={t('netSalary.field.unstated')}
                  step={0.5}
                  min={0}
                  max={43}
                  decimals={1}
                  unit="%"
                />
                <p className="-mt-2 measure-line text-xs leading-relaxed text-ink-faint">
                  {t('netSalary.field.withholdingHelp')}
                </p>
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
                payslip below, the pills and the curve are all monthly, so the month stays
                the figure this card is built around and the other two are read off it. */}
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
              condition they filled in and stopped reading. */}
          <p className="mt-3 measure-line text-xs leading-relaxed text-ink-faint">
            {t('netSalary.covers')}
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
      {/* The payslip gets the whole width and not the half the result panel has.
          Measured at 1024 px, where the two columns of `ToolShell` leave 187 px of
          content each: three columns of line, rate and amount do not fit in that, the
          rate broke across two lines and the total lost its figure off the side. The
          other calculators' results are a headline and a chart, which do fit; thirteen
          rows of a payslip are a document and want a document's width. */}
      <Card className="animate-rise flex flex-col">
        <Breakdown result={result} coverEmployee={coverEmployee} />

        <p className="mt-5 measure-line self-center text-center text-sm leading-relaxed text-ink-soft">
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

        {/* A link and no pre-fill. A figure carried between two calculators is a figure
            whose origin the reader can no longer see, and there is no shared store
            between them to carry it in anyway. */}
        <p className="mt-3 text-center text-xs">
          {/* `inline-flex` and not `inline`: an inline box takes the height of its line
              and the floor cannot grow it, which left this link 15 px tall under a
              finger. */}
          <Link
            to="/outils/budget-mensuel"
            className="inline-flex items-center text-brand hover:underline pointer-coarse:min-h-11"
          >
            {t('netSalary.toBudget')}
          </Link>
        </p>
      </Card>
    </div>
  );
}

/**
 * The payslip, family by family, in the order of the bulletin de paie clarifié.
 *
 * Deliberately not `TooltipRow`: that row is a coloured dot, a label and an amount, which
 * is the right shape for three or four parts of a total and the wrong one for thirteen
 * lines with a rate each. A payslip has no dots, and the whole point of this block is that
 * the reader can hold their own payslip beside it and go down the two together.
 *
 * The lines a reform emptied are printed at zero with the date that emptied them. They
 * left a reader's payslip in 2018 and their silent absence is a question they will ask.
 */
function Breakdown({
  result,
  coverEmployee,
}: {
  result: NonNullable<ReturnType<typeof payrollBreakdown>>;
  coverEmployee: number | null;
}) {
  const { t } = useTranslation('tools');
  const byKey = new Map(result.lines.map((l) => [l.key, l]));
  return (
    <div className="overflow-hidden rounded-[var(--radius-sm)] border border-line">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('netSalary.breakdown.caption')}</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">{t('netSalary.breakdown.colLine')}</th>
            <th scope="col">{t('netSalary.breakdown.colRate')}</th>
            <th scope="col">{t('netSalary.breakdown.colAmount')}</th>
          </tr>
        </thead>
        {FAMILIES.map((family) => (
          <tbody key={family.key} className="border-b border-line last:border-b-0">
            <tr>
              <th
                scope="colgroup"
                colSpan={3}
                className="bg-surface-2 px-3 py-1.5 text-left text-xs font-medium uppercase tracking-wider text-ink-faint"
              >
                {t(`netSalary.family.${family.key}`)}
              </th>
            </tr>
            {family.lines.map((key) => {
              const line = byKey.get(key)!;
              const unstated = key === 'healthCover' && coverEmployee === null;
              const note = t(`netSalary.lineNote.${key}`, { defaultValue: '', ...noteValues() });
              return (
                <tr key={key}>
                  <td className="px-3 py-1.5 text-ink-soft">
                    <span className="inline-flex items-baseline gap-1">
                      {t(`netSalary.line.${key}`)}
                      {note && <InfoDot text={note} />}
                    </span>
                  </td>
                  <td className="tnum whitespace-nowrap px-3 py-1.5 text-right text-xs text-ink-faint">
                    {line.ratePct === null
                      ? ''
                      : formatPercent(line.ratePct, rateDecimals(line.ratePct))}
                  </td>
                  <td className="tnum whitespace-nowrap px-3 py-1.5 text-right text-ink">
                    {unstated ? (
                      <span className="text-xs text-ink-faint">
                        {t('netSalary.field.unstated')}
                      </span>
                    ) : (
                      formatEur(line.amount)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
        <tfoot className="border-t border-line">
          <tr>
            <td className="px-3 py-2 font-medium" colSpan={2}>
              {t('netSalary.breakdown.total')}
            </td>
            <td className="tnum whitespace-nowrap px-3 py-2 text-right font-medium">
              {formatEur(result.employeeContributions)}
            </td>
          </tr>
        </tfoot>
      </table>
      {result.employerCharges.length > 0 && (
        /* What the employer pays and the employee still loses, because the CSG counts an
           employer's welfare contributions with no abatement. It is outside the table
           above on purpose: added in, the column would stop summing to the total, and it
           is the total that the reader checks against their payslip. */
        <div className="border-t border-line bg-surface-2 px-3 py-2">
          <p className="mb-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('netSalary.employer.title')}
          </p>
          {result.employerCharges.map((charge) => (
            <p key={charge.key} className="flex items-baseline gap-1.5 text-sm">
              <span className="text-ink-soft">{t(`netSalary.employer.${charge.key}`)}</span>
              <span className="tnum ml-auto text-ink">{formatEur(charge.amount)}</span>
            </p>
          ))}
          <p className="mt-1 text-xs text-ink-faint">{t('netSalary.employer.note')}</p>
        </div>
      )}
    </div>
  );
}

/**
 * A two-state choice drawn as the pair of chips the mortgage simulator already uses for
 * its mode, with `aria-pressed` so the state is announced rather than only drawn.
 */
function ChipGroup<T extends string | boolean>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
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

/**
 * How many decimals a rate is worth. The APEC's 0.024 % needs three and the rest need two
 * at most, and a column of "6,900 %" beside it would be three digits of noise on twelve
 * lines to spare one.
 */
function rateDecimals(rate: number): number {
  return Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-9 ? 3 : 2;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

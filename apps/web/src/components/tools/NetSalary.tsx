import { useId, useMemo, useState } from 'react';
import {
  LEGAL_MONTHLY_HOURS,
  LEGAL_WEEKLY_HOURS,
  PAYROLL_RATES,
  payrollBreakdown,
  round2,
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
import { seriesData, wholeEur } from '../../lib/chartData';

/**
 * Gross to net for one French private-sector employee; the arithmetic is `payroll.ts`.
 * Who the figure is for stays in print beside it, since a reader on another scheme would
 * otherwise take it as theirs. Health cover and withholding are `null` until stated:
 * nobody's cover is zero, and an estimated rate would be believed.
 */

/** How many points the curve is drawn from. Enough to look smooth, few enough to be free. */
const CURVE_POINTS = 48;

/** Interpolated, never written in the locales, so a schedule change cannot leave a stale note. */
const csgCrdsPct =
  PAYROLL_RATES.csgDeductiblePct + PAYROLL_RATES.csgNonDeductiblePct + PAYROLL_RATES.crdsPct;

function noteValues() {
  return { rate: formatPercent(PAYROLL_RATES.sicknessLocalPct, 2) };
}

export function NetSalary() {
  const { t } = useTranslation('tools');
  // Not the old `…:brut` key, whose unit was stored apart: reading it would mix units.
  const [monthlyGross, setMonthlyGross] = usePersistentState(
    'badlen:tools:salary:monthlyGross',
    3000,
  );
  const [executive, setExecutive] = usePersistentState('badlen:tools:salary:status', false);
  const [alsace, setAlsace] = usePersistentState('badlen:tools:salary:alsace', false);
  const [workingTime, setWorkingTime] = usePersistentState('badlen:tools:salary:workingTime', 100);
  const [coverEmployee, setCoverEmployee] = usePersistentState<number | null>(
    'badlen:tools:salary:employeeCover',
    null,
  );
  const [coverEmployer, setCoverEmployer] = usePersistentState<number | null>(
    'badlen:tools:salary:employerCover',
    null,
  );
  const [withholding, setWithholding] = usePersistentState<number | null>(
    'badlen:tools:salary:withholdingRate',
    null,
  );
  // Not persisted: a fold is where the reader is in this session, not a preference.
  const [extrasOpen, setExtrasOpen] = useState(false);
  const extrasPanelId = useId();
  const alsaceLabelId = useId();

  // The contractual share applies to the hours only; `payrollBreakdown` prorates the ceiling.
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

  const result = useMemo(
    () => payrollBreakdown(input),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `input` is rebuilt every render, so its fields are the dependencies
    [monthlyGross, executive, alsace, workingTime, coverEmployee, coverEmployer, withholding],
  );

  // Net against gross up to three times the typed amount, never past the eighth ceiling.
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `input`'s fields but withholding: the curve does not draw the net after tax
  }, [monthlyGross, executive, alsace, workingTime, coverEmployee, coverEmployer]);

  // Views of the monthly state, so typing in any box moves the other two without drift.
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
            {/* A wider gap: the mark's coarse-pointer tap square would overlap the button. */}
            <span className="flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                aria-expanded={extrasOpen}
                aria-controls={extrasOpen ? extrasPanelId : undefined}
                onClick={() => setExtrasOpen((it) => !it)}
              >
                {t('netSalary.extras.toggle')}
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
                  <span className="mb-1 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-ink-faint">
                    <span id={alsaceLabelId} className="min-w-0">
                      {t('netSalary.field.alsace')}
                    </span>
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
            {/* Amounts cannot wrap, so the size follows the card's width. */}
            <p className="tnum font-display text-2xl tracking-tight text-brand @[13rem]:text-3xl @[17rem]:text-4xl @[21rem]:text-5xl">
              {formatEur(result.netBeforeTax)}
            </p>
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

          {/* Kept in print, not behind the mark: a reader on another scheme must not miss it. */}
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

          <ChartFrame
            className="mt-1 h-64"
            name={t('netSalary.chartName')}
            typedInPage
            data={seriesData(
              curve,
              {
                name: t('netSalary.pill.gross'),
                label: (p) => t('netSalary.chartAt', { amount: wholeEur(p.gross) }),
              },
              [{ name: t('netSalary.pill.net'), value: (p) => p.net, format: wholeEur }],
            )}
          >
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
              {/* Pinned at zero: a fixed health cover takes the first euros negative. */}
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

        {/* The same `since` the freshness test reads. */}
        <SourceNote
          text={t('netSalary.sourceLine', {
            date: spellDate(PAYROLL_RATES.since),
            ceiling: formatEur(PAYROLL_RATES.pmss),
          })}
          detail={(t('netSalary.sources', { returnObjects: true }) as string[]).join('\n')}
        />

        {/* No pre-fill: a figure carried between calculators loses its origin. */}
        <div className="mt-3 flex justify-center">
          <LinkPill to="/outils/budget-mensuel">{t('netSalary.toBudget')}</LinkPill>
        </div>
      </Card>
    </div>
  );
}

/** A two-state choice as a pair of chips, announced with `aria-pressed`. */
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
      <div className="inline-flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5">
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

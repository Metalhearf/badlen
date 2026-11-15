import { useMemo } from 'react';
import {
  defaultTaxRates,
  DEFAULT_TAX_RATES,
  EQUITY_REAL_RETURN_PCT,
  INFLATION_PCT,
  realToNominalPct,
  SAFE_WITHDRAWAL_RATE_PCT,
  taxRateOnGains,
} from '@badlen/shared';
import { Trans, useTranslation } from 'react-i18next';
import { Area, AreaChart, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEstimate, formatEur, formatNumber } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { TooltipCard } from '../analytics/chartKit';
import {
  NumberField,
  Pill,
  SplitSlider,
  ToolShell,
  TooltipRow,
  TOOL_COLORS,
  yearsAhead,
} from './toolkit';
import { fitFigure } from '../ui';
import { AXIS, EUR_TICK } from '../../lib/chart';
import { ChartFrame } from '../ChartFrame';
import { seriesData } from '../../lib/chartData';

interface Point {
  year: number;
  initial: number;
  contributions: number;
  /** Floored at zero: the band a stacked area can draw. */
  interest: number;
  /** The net value itself, which a real loss puts under initial plus contributions. */
  net: number;
}

function fv(principal: number, annual: number, ratePct: number, years: number) {
  const r = ratePct / 100;
  const fvPrincipal = principal * Math.pow(1 + r, years);
  const fvAnnuity = r === 0 ? annual * years : annual * ((Math.pow(1 + r, years) - 1) / r);
  return fvPrincipal + fvAnnuity;
}

export function WealthSim() {
  const { t } = useTranslation('tools');
  const [wealth, setWealth] = usePersistentState('badlen:tools:sim:wealth', 100000);
  const [wealthSplit, setWealthSplit] = usePersistentState('badlen:tools:sim:wealthSplit', 50);
  const [annual, setAnnual] = usePersistentState('badlen:tools:sim:annual', 6000);
  const [investSplit, setInvestSplit] = usePersistentState('badlen:tools:sim:investSplit', 50);
  const [years, setYears] = usePersistentState('badlen:tools:sim:years', 20);
  // The equity field is nominal, the tool deflates it below, so its default is
  // derived from the real assumption rather than typed beside it: a nominal figure
  // written by hand is a second opinion on the same question, and three other screens
  // answer that question too.
  const [equityReturn, setEquityReturn] = usePersistentState(
    'badlen:tools:sim:stockReturn',
    realToNominalPct(EQUITY_REAL_RETURN_PCT),
  );
  // Everything that is not listed equity, property, bonds, passbooks, assumed to
  // return 5 % a year. Nominal like the field it fills, because the tool deflates it by
  // its own inflation field a few lines down. It stays a literal here because this line
  // is the only thing in the application that answers this question: there is no second
  // screen to agree with, so naming it elsewhere would move a figure away from its only
  // reader rather than settle a disagreement.
  const [otherReturn, setOtherReturn] = usePersistentState('badlen:tools:sim:otherReturn', 5);
  // The two rates this simulator starts from, read from the shared table rather than
  // typed here: the equity side is a PEA past its threshold, which keeps the social levies
  // alone, and the other side is the flat rate on everything with no threshold at all.
  // `31.4` sat here as a sum somebody had already done, 12.8 + 18.6, so a finance law
  // that moved either term left this field quoting a total of the two old ones.
  const [equityTax, setEquityTax] = usePersistentState(
    'badlen:tools:sim:stockTax',
    taxRateOnGains(defaultTaxRates('pea'), true),
  );
  const [otherTax, setOtherTax] = usePersistentState(
    'badlen:tools:sim:otherTax',
    taxRateOnGains(DEFAULT_TAX_RATES, false),
  );
  const [withdrawal, setWithdrawal] = usePersistentState(
    'badlen:tools:sim:withdrawal',
    SAFE_WITHDRAWAL_RATE_PCT,
  );
  const [inflation, setInflation] = usePersistentState('badlen:tools:sim:inflation', INFLATION_PCT);

  const { data, future, gain, netValue, monthly } = useMemo(() => {
    const initEq = (wealth * wealthSplit) / 100;
    const initOther = wealth - initEq;
    const annEq = (annual * investSplit) / 100;
    const annOther = annual - annEq;
    // Returns are expressed net of inflation (real terms), so every figure below
    // is in today's euros, matching the convention used by common wealth simulators.
    const realEq = ((1 + equityReturn / 100) / (1 + inflation / 100) - 1) * 100;
    const realOther = ((1 + otherReturn / 100) / (1 + inflation / 100) - 1) * 100;
    const g = 1 + inflation / 100;
    // The tax is on the nominal gain: a yearly sum level in today's euros is g^j of them in year j.
    const taxOn = (value: number, init: number, ann: number, taxPct: number, k: number) => {
      const paid = init + (g === 1 ? ann * k : (ann * g * (g ** k - 1)) / (g - 1));
      return (Math.max(0, value * g ** k - paid) * taxPct) / 100 / g ** k;
    };
    const netAt = (k: number) => {
      const fvEq = fv(initEq, annEq, realEq, k);
      const fvOther = fv(initOther, annOther, realOther, k);
      const tax =
        taxOn(fvEq, initEq, annEq, equityTax, k) + taxOn(fvOther, initOther, annOther, otherTax, k);
      return { future: fvEq + fvOther, net: fvEq + fvOther - tax };
    };
    const pts: Point[] = [];
    for (let k = 0; k <= years; k++) {
      const contribK = annual * k;
      const netK = netAt(k).net;
      pts.push({
        year: k,
        initial: wealth,
        contributions: contribK,
        interest: Math.max(0, netK - wealth - contribK),
        net: netK,
      });
    }
    const { future: futureV, net } = netAt(years);
    const contrib = annual * years;
    return {
      data: pts,
      future: futureV,
      gain: futureV - wealth - contrib,
      netValue: net,
      monthly: (net * (withdrawal / 100)) / 12,
    };
  }, [
    wealth,
    wealthSplit,
    annual,
    investSplit,
    years,
    equityReturn,
    otherReturn,
    equityTax,
    otherTax,
    withdrawal,
    inflation,
  ]);

  const contributions = annual * years;
  const netInterest = netValue - wealth - contributions;

  return (
    <ToolShell
      inputs={
        <>
          <NumberField
            label={t('sim.field.wealth')}
            value={wealth}
            onChange={setWealth}
            step={5000}
            unit="€"
          />
          <SplitSlider
            label={t('sim.split.wealth')}
            leftLabel={t('sim.split.left')}
            rightLabel={t('sim.split.right')}
            value={wealthSplit}
            onChange={setWealthSplit}
          />
          <NumberField
            label={t('sim.field.annual')}
            value={annual}
            onChange={setAnnual}
            step={500}
            unit="€"
          />
          <SplitSlider
            label={t('sim.split.invest')}
            leftLabel={t('sim.split.left')}
            rightLabel={t('sim.split.right')}
            value={investSplit}
            onChange={setInvestSplit}
          />
          <NumberField
            label={t('sim.field.years')}
            value={years}
            onChange={setYears}
            step={1}
            min={1}
            max={60}
            unit={t('common.unitYears')}
          />
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <NumberField
              label={t('sim.field.equityReturn')}
              value={equityReturn}
              onChange={setEquityReturn}
              step={0.5}
              min={0}
              max={30}
              unit="%"
              decimals={2}
            />
            <NumberField
              label={t('sim.field.otherReturn')}
              value={otherReturn}
              onChange={setOtherReturn}
              step={0.5}
              min={0}
              max={30}
              unit="%"
              decimals={2}
            />
            <NumberField
              label={t('sim.field.equityTax')}
              value={equityTax}
              onChange={setEquityTax}
              step={0.1}
              min={0}
              max={100}
              unit="%"
              decimals={1}
            />
            <NumberField
              label={t('sim.field.otherTax')}
              value={otherTax}
              onChange={setOtherTax}
              step={0.1}
              min={0}
              max={100}
              unit="%"
              decimals={1}
            />
            <NumberField
              label={t('sim.field.withdrawal')}
              value={withdrawal}
              onChange={setWithdrawal}
              step={0.5}
              min={0}
              max={20}
              unit="%"
              decimals={1}
            />
            <NumberField
              label={t('sim.field.inflation')}
              value={inflation}
              onChange={setInflation}
              step={0.5}
              min={0}
              max={20}
              unit="%"
              decimals={1}
            />
          </div>
        </>
      }
      result={
        <>
          <p className="text-center text-sm text-ink-faint">{t('sim.netValueIn', { years })}</p>
          <p className="tnum text-center font-display text-5xl tracking-tight">
            <span style={fitFigure(formatEstimate(netValue))}>{formatEstimate(netValue)}</span>
          </p>
          <p className="mb-4 text-center text-sm text-ink-faint">
            <Trans
              t={t}
              i18nKey="sim.passiveIncome"
              values={{ monthly: formatEstimate(monthly) }}
              components={{ b: <b className="text-ink" /> }}
            />
          </p>
          <div className="mb-5 flex flex-wrap justify-center gap-2">
            <Pill
              color={TOOL_COLORS.initial}
              label={t('sim.pill.initial')}
              value={formatEur(wealth, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.contributions}
              label={t('common.contributions')}
              value={formatEur(contributions, { compact: true })}
            />
            <Pill
              color={TOOL_COLORS.interest}
              label={t('sim.pill.netInterest')}
              value={formatEur(netInterest, { compact: true })}
            />
          </div>
          <ChartFrame
            className="h-56"
            name={t('sim.netValueIn', { years })}
            typedInPage
            data={seriesData(data, yearsAhead(t), [
              {
                name: t('sim.stat.netValue'),
                value: (p) => p.net,
                format: formatEstimate,
                relative: true,
              },
              { name: t('sim.pill.initial'), value: (p) => p.initial, format: formatEstimate },
              {
                name: t('common.contributions'),
                value: (p) => p.contributions,
                format: formatEstimate,
              },
              { name: t('sim.pill.netInterest'), value: (p) => p.interest, format: formatEstimate },
            ])}
          >
            <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <XAxis
                dataKey="year"
                {...AXIS}
                tickFormatter={(y: number) =>
                  y === 0 ? t('common.today') : y === years ? t('common.axisFuture', { years }) : ''
                }
                ticks={[0, Math.round(years / 2), years]}
              />
              <YAxis width={48} {...AXIS} tickFormatter={EUR_TICK} />
              <Tooltip isAnimationActive={false} content={<SimTooltip />} />
              <Area
                type="monotone"
                dataKey="initial"
                stackId="1"
                stroke={TOOL_COLORS.initial}
                fill={TOOL_COLORS.initial}
                fillOpacity={0.16}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="contributions"
                stackId="1"
                stroke={TOOL_COLORS.contributions}
                fill={TOOL_COLORS.contributions}
                fillOpacity={0.16}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="interest"
                stackId="1"
                stroke={TOOL_COLORS.interest}
                fill={TOOL_COLORS.interest}
                fillOpacity={0.16}
                strokeWidth={2}
                isAnimationActive={false}
              />
            </AreaChart>
          </ChartFrame>
          <div className="mt-5 grid grid-cols-2 gap-2 border-t border-line pt-4 text-center @min-[30rem]:grid-cols-4">
            <Stat label={t('sim.stat.futureValue')} value={formatEstimate(future)} />
            <Stat label={t('sim.stat.ofWhichGain')} value={formatEstimate(gain)} />
            <Stat label={t('sim.stat.netValue')} value={formatEstimate(netValue)} />
            <Stat label={t('sim.stat.monthlyIncome')} value={formatEstimate(monthly)} />
          </div>
          <p className="mt-3 text-center text-xs text-ink-faint">
            {t('sim.inflationNote', { inflation: formatNumber(inflation, { maxDecimals: 2 }) })}
          </p>
        </>
      }
    />
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-ink-faint">{label}</p>
      <p className="tnum text-sm font-semibold">{value}</p>
    </div>
  );
}

export function SimTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ payload: Point }>;
  label?: number;
}) {
  const { t } = useTranslation('tools');
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const total = p.net;
  return (
    <TooltipCard typedInPage>
      <p className="font-medium text-ink">
        {label === 0 ? t('common.today') : t('common.inYears', { count: label ?? 0 })} :{' '}
        {formatEstimate(total)}
      </p>
      <div className="my-1.5 h-px bg-line" />
      {(
        [
          [t('sim.pill.netInterest'), p.net - p.initial - p.contributions, TOOL_COLORS.interest],
          [t('common.contributions'), p.contributions, TOOL_COLORS.contributions],
          [t('sim.pill.initial'), p.initial, TOOL_COLORS.initial],
        ] as Array<[string, number, string]>
      ).map(([l, v, c]) => (
        <TooltipRow key={l} color={c} label={l} value={formatEstimate(v)} />
      ))}
    </TooltipCard>
  );
}

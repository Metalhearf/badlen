import { useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEur, formatNumber } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, SplitSlider, ToolShell, TOOL_COLORS } from './toolkit';

interface Point {
  year: number;
  initial: number;
  contributions: number;
  interest: number;
}

function fv(principal: number, annual: number, ratePct: number, years: number) {
  const r = ratePct / 100;
  const fvPrincipal = principal * Math.pow(1 + r, years);
  const fvAnnuity = r === 0 ? annual * years : annual * ((Math.pow(1 + r, years) - 1) / r);
  return fvPrincipal + fvAnnuity;
}

// The badlen:outils:* storage keys keep their original French spelling: they hold
// figures users already entered, and renaming a key would silently reset them.
export function WealthSim() {
  const { t } = useTranslation('tools');
  const [wealth, setWealth] = usePersistentState('badlen:outils:sim:wealth', 100000);
  const [wealthSplit, setWealthSplit] = usePersistentState('badlen:outils:sim:wealthSplit', 50);
  const [annual, setAnnual] = usePersistentState('badlen:outils:sim:annual', 6000);
  const [investSplit, setInvestSplit] = usePersistentState('badlen:outils:sim:investSplit', 50);
  const [years, setYears] = usePersistentState('badlen:outils:sim:years', 20);
  const [equityReturn, setEquityReturn] = usePersistentState('badlen:outils:sim:retBourse', 8);
  const [otherReturn, setOtherReturn] = usePersistentState('badlen:outils:sim:retAutre', 5);
  const [equityTax, setEquityTax] = usePersistentState('badlen:outils:sim:taxBourse', 18.6);
  const [otherTax, setOtherTax] = usePersistentState('badlen:outils:sim:taxAutre', 31.4);
  const [withdrawal, setWithdrawal] = usePersistentState('badlen:outils:sim:withdrawal', 4);
  const [inflation, setInflation] = usePersistentState('badlen:outils:sim:inflation', 3);

  const { data, future, gain, netValue, monthly } = useMemo(() => {
    const initEq = (wealth * wealthSplit) / 100;
    const initOther = wealth - initEq;
    const annEq = (annual * investSplit) / 100;
    const annOther = annual - annEq;
    // Returns are expressed net of inflation (real terms), so every figure below
    // is in today's euros, matching the convention used by common wealth simulators.
    const realEq = ((1 + equityReturn / 100) / (1 + inflation / 100) - 1) * 100;
    const realOther = ((1 + otherReturn / 100) / (1 + inflation / 100) - 1) * 100;
    const pts: Point[] = [];
    for (let k = 0; k <= years; k++) {
      const fvEq = fv(initEq, annEq, realEq, k);
      const fvOther = fv(initOther, annOther, realOther, k);
      const contribK = annual * k;
      const gainEq = fvEq - (initEq + annEq * k);
      const gainOther = fvOther - (initOther + annOther * k);
      const taxK =
        (Math.max(0, gainEq) * equityTax) / 100 + (Math.max(0, gainOther) * otherTax) / 100;
      const netK = fvEq + fvOther - taxK;
      pts.push({
        year: k,
        initial: wealth,
        contributions: contribK,
        interest: Math.max(0, netK - wealth - contribK),
      });
    }
    const fvEq = fv(initEq, annEq, realEq, years);
    const fvOther = fv(initOther, annOther, realOther, years);
    const futureV = fvEq + fvOther;
    const contrib = annual * years;
    const gainEq = fvEq - (initEq + annEq * years);
    const gainOther = fvOther - (initOther + annOther * years);
    const tax = (Math.max(0, gainEq) * equityTax) / 100 + (Math.max(0, gainOther) * otherTax) / 100;
    const net = futureV - tax;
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
            {formatEur(netValue)}
          </p>
          <p className="mb-4 text-center text-sm text-ink-faint">
            <Trans
              t={t}
              i18nKey="sim.passiveIncome"
              values={{ monthly: formatEur(monthly) }}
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
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(y: number) =>
                    y === 0
                      ? t('common.today')
                      : y === years
                        ? t('common.axisFuture', { years })
                        : ''
                  }
                  ticks={[0, Math.round(years / 2), years]}
                />
                <YAxis
                  width={48}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                />
                <Tooltip content={<SimTooltip />} />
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
            </ResponsiveContainer>
          </div>
          <div className="mt-5 grid grid-cols-4 gap-2 border-t border-line pt-4 text-center max-sm:grid-cols-2">
            <Stat label={t('sim.stat.futureValue')} value={formatEur(future)} />
            <Stat label={t('sim.stat.ofWhichGain')} value={formatEur(gain)} />
            <Stat label={t('sim.stat.netValue')} value={formatEur(netValue)} />
            <Stat label={t('sim.stat.monthlyIncome')} value={formatEur(monthly)} />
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

function SimTooltip({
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
  const total = p.initial + p.contributions + p.interest;
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="font-medium text-ink">
        {label === 0 ? t('common.today') : t('common.inYears', { count: label ?? 0 })} :{' '}
        {formatEur(total)}
      </p>
      <div className="my-1.5 h-px bg-line" />
      {(
        [
          [t('sim.pill.netInterest'), p.interest, TOOL_COLORS.interest],
          [t('common.contributions'), p.contributions, TOOL_COLORS.contributions],
          [t('sim.pill.initial'), p.initial, TOOL_COLORS.initial],
        ] as Array<[string, number, string]>
      ).map(([l, v, c]) => (
        <p key={l} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: c }} />
          <span className="text-ink-soft">{l}</span>
          <span className="tnum ml-auto text-ink">{formatEur(v)}</span>
        </p>
      ))}
    </div>
  );
}

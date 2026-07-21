import { useMemo } from 'react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, SplitSlider, ToolShell, TOOL_COLORS } from './toolkit';

interface Point {
  year: number;
  initial: number;
  versements: number;
  interets: number;
}

function fv(principal: number, annual: number, ratePct: number, years: number) {
  const r = ratePct / 100;
  const fvP = principal * Math.pow(1 + r, years);
  const fvA = r === 0 ? annual * years : annual * ((Math.pow(1 + r, years) - 1) / r);
  return fvP + fvA;
}

export function PatrimoineSim() {
  const [wealth, setWealth] = usePersistentState('badlen:outils:sim:wealth', 100000);
  const [wealthSplit, setWealthSplit] = usePersistentState('badlen:outils:sim:wealthSplit', 50);
  const [annual, setAnnual] = usePersistentState('badlen:outils:sim:annual', 6000);
  const [investSplit, setInvestSplit] = usePersistentState('badlen:outils:sim:investSplit', 50);
  const [years, setYears] = usePersistentState('badlen:outils:sim:years', 20);
  const [retBourse, setRetBourse] = usePersistentState('badlen:outils:sim:retBourse', 8);
  const [retAutre, setRetAutre] = usePersistentState('badlen:outils:sim:retAutre', 5);
  const [taxBourse, setTaxBourse] = usePersistentState('badlen:outils:sim:taxBourse', 18.6);
  const [taxAutre, setTaxAutre] = usePersistentState('badlen:outils:sim:taxAutre', 31.4);
  const [withdrawal, setWithdrawal] = usePersistentState('badlen:outils:sim:withdrawal', 4);
  const [inflation, setInflation] = usePersistentState('badlen:outils:sim:inflation', 3);

  const { data, future, plusValue, netValue, monthly } = useMemo(() => {
    const initB = (wealth * wealthSplit) / 100;
    const initA = wealth - initB;
    const annB = (annual * investSplit) / 100;
    const annA = annual - annB;
    // Returns are expressed net of inflation (real terms), so every figure below
    // is in today's euros — this matches the convention used by tools like .
    const realB = ((1 + retBourse / 100) / (1 + inflation / 100) - 1) * 100;
    const realA = ((1 + retAutre / 100) / (1 + inflation / 100) - 1) * 100;
    const pts: Point[] = [];
    for (let k = 0; k <= years; k++) {
      const fvB = fv(initB, annB, realB, k);
      const fvA = fv(initA, annA, realA, k);
      const contribK = annual * k;
      const gainB = fvB - (initB + annB * k);
      const gainA = fvA - (initA + annA * k);
      const taxK = (Math.max(0, gainB) * taxBourse) / 100 + (Math.max(0, gainA) * taxAutre) / 100;
      const netK = fvB + fvA - taxK;
      pts.push({
        year: k,
        initial: wealth,
        versements: contribK,
        interets: Math.max(0, netK - wealth - contribK),
      });
    }
    const fvB = fv(initB, annB, realB, years);
    const fvA = fv(initA, annA, realA, years);
    const futureV = fvB + fvA;
    const contrib = annual * years;
    const gainB = fvB - (initB + annB * years);
    const gainA = fvA - (initA + annA * years);
    const tax = (Math.max(0, gainB) * taxBourse) / 100 + (Math.max(0, gainA) * taxAutre) / 100;
    const net = futureV - tax;
    return {
      data: pts,
      future: futureV,
      plusValue: futureV - wealth - contrib,
      netValue: net,
      monthly: (net * (withdrawal / 100)) / 12,
    };
  }, [wealth, wealthSplit, annual, investSplit, years, retBourse, retAutre, taxBourse, taxAutre, withdrawal, inflation]);

  const versements = annual * years;
  const interetsNets = netValue - wealth - versements;

  return (
    <ToolShell
      inputs={
        <>
          <NumberField label="Patrimoine actuel" value={wealth} onChange={setWealth} step={5000} unit="€" />
          <SplitSlider label="Répartition de votre patrimoine initial" leftLabel="Bourse" rightLabel="Autre" value={wealthSplit} onChange={setWealthSplit} />
          <NumberField label="Investissements annuels" value={annual} onChange={setAnnual} step={500} unit="€" />
          <SplitSlider label="Répartition des investissements" leftLabel="Bourse" rightLabel="Autre" value={investSplit} onChange={setInvestSplit} />
          <NumberField label="Nombre d'années d'épargne" value={years} onChange={setYears} step={1} min={1} max={60} unit="ans" />
          <div className="grid grid-cols-2 gap-4 max-sm:grid-cols-1">
            <NumberField label="Rendement bourse" value={retBourse} onChange={setRetBourse} step={0.5} min={0} max={30} unit="%" decimals={2} />
            <NumberField label="Rendement autre" value={retAutre} onChange={setRetAutre} step={0.5} min={0} max={30} unit="%" decimals={2} />
            <NumberField label="Imposition bourse" value={taxBourse} onChange={setTaxBourse} step={0.1} min={0} max={100} unit="%" decimals={1} />
            <NumberField label="Imposition autre" value={taxAutre} onChange={setTaxAutre} step={0.1} min={0} max={100} unit="%" decimals={1} />
            <NumberField label="Taux de retrait" value={withdrawal} onChange={setWithdrawal} step={0.5} min={0} max={20} unit="%" decimals={1} />
            <NumberField label="Taux d'inflation" value={inflation} onChange={setInflation} step={0.5} min={0} max={20} unit="%" decimals={1} />
          </div>
        </>
      }
      result={
        <>
          <p className="text-center text-sm text-ink-faint">Valeur nette dans {years} ans</p>
          <p className="tnum text-center font-display text-5xl tracking-tight">{formatEur(netValue)}</p>
          <p className="mb-4 text-center text-sm text-ink-faint">
            soit un revenu passif d'environ <b className="text-ink">{formatEur(monthly)}</b> / mois
          </p>
          <div className="mb-5 flex flex-wrap justify-center gap-2">
            <Pill color={TOOL_COLORS.initial} label="Patrimoine initial" value={formatEur(wealth, { compact: true })} />
            <Pill color={TOOL_COLORS.contributions} label="Versements" value={formatEur(versements, { compact: true })} />
            <Pill color={TOOL_COLORS.interest} label="Intérêts nets" value={formatEur(interetsNets, { compact: true })} />
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(y: number) => (y === 0 ? "Aujourd'hui" : y === years ? `dans ${years} ans` : '')}
                  ticks={[0, Math.round(years / 2), years]}
                />
                <YAxis width={48} tickLine={false} axisLine={false} tick={{ fill: 'var(--ink-faint)', fontSize: 11 }} tickFormatter={(v: number) => formatEur(v, { compact: true })} />
                <Tooltip content={<SimTooltip />} />
                <Area type="monotone" dataKey="initial" stackId="1" stroke={TOOL_COLORS.initial} fill={TOOL_COLORS.initial} fillOpacity={0.16} strokeWidth={2} isAnimationActive={false} />
                <Area type="monotone" dataKey="versements" stackId="1" stroke={TOOL_COLORS.contributions} fill={TOOL_COLORS.contributions} fillOpacity={0.16} strokeWidth={2} isAnimationActive={false} />
                <Area type="monotone" dataKey="interets" stackId="1" stroke={TOOL_COLORS.interest} fill={TOOL_COLORS.interest} fillOpacity={0.16} strokeWidth={2} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-5 grid grid-cols-4 gap-2 border-t border-line pt-4 text-center max-sm:grid-cols-2">
            <Stat label="Valeur future" value={formatEur(future)} />
            <Stat label="Dont plus-value" value={formatEur(plusValue)} />
            <Stat label="Valeur nette" value={formatEur(netValue)} />
            <Stat label="Revenu mensuel" value={formatEur(monthly)} />
          </div>
          <p className="mt-3 text-center text-xs text-ink-faint">
            Montants exprimés en euros d'aujourd'hui : les rendements sont nets d'inflation ({inflation.toString().replace('.', ',')} %).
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

function SimTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ payload: Point }>; label?: number }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  const total = p.initial + p.versements + p.interets;
  return (
    <div className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-xs shadow-[var(--shadow-card)]">
      <p className="font-medium text-ink">
        {label === 0 ? "Aujourd'hui" : `Dans ${label} an${(label ?? 0) > 1 ? 's' : ''}`} : {formatEur(total)}
      </p>
      <div className="my-1.5 h-px bg-line" />
      {([['Intérêts nets', p.interets, TOOL_COLORS.interest], ['Versements', p.versements, TOOL_COLORS.contributions], ['Patrimoine initial', p.initial, TOOL_COLORS.initial]] as Array<[string, number, string]>).map(([l, v, c]) => (
        <p key={l} className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: c }} />
          <span className="text-ink-soft">{l}</span>
          <span className="tnum ml-auto text-ink">{formatEur(v)}</span>
        </p>
      ))}
    </div>
  );
}

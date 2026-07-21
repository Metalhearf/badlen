import { useMemo } from 'react';
import { Area, AreaChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatEur } from '../../lib/format';
import { usePersistentState } from '../../lib/usePersistentState';
import { NumberField, Pill, ToolShell, TOOL_COLORS } from './toolkit';

export function Inflation() {
  const [capital, setCapital] = usePersistentState('badlen:outils:inflation:capital', 10000);
  const [rate, setRate] = usePersistentState('badlen:outils:inflation:rate', 2.5);
  const [years, setYears] = usePersistentState('badlen:outils:inflation:years', 20);

  const { data, residual, lost } = useMemo(() => {
    const i = rate / 100;
    const pts = [];
    for (let t = 0; t <= years; t++) {
      pts.push({ year: t, nominal: capital, pouvoir: capital / Math.pow(1 + i, t) });
    }
    const res = capital / Math.pow(1 + i, years);
    return { data: pts, residual: res, lost: capital - res };
  }, [capital, rate, years]);

  return (
    <ToolShell
      inputs={
        <>
          <NumberField label="Capital initial" value={capital} onChange={setCapital} step={1000} unit="€" />
          <NumberField label="Taux d'inflation annuel" value={rate} onChange={setRate} step={0.1} min={0} max={30} decimals={1} unit="%" />
          <NumberField label="Horizon" value={years} onChange={setYears} step={1} min={1} max={60} unit="ans" />
          <div className="rounded-card bg-brand-soft px-6 py-5 text-center">
            <p className="text-xs font-medium uppercase tracking-wider text-brand">Pouvoir d'achat résiduel</p>
            <p className="tnum font-display text-5xl tracking-tight text-brand">{formatEur(residual)}</p>
          </div>
        </>
      }
      result={
        <>
          <p className="mb-1 text-center text-sm text-ink-faint">Érosion du pouvoir d'achat</p>
          <p className="mb-4 text-center text-xs text-ink-faint">
            {formatEur(capital)} conservés {years} ans à {rate.toString().replace('.', ',')} % d'inflation valent{' '}
            {formatEur(residual)} d'aujourd'hui.
          </p>
          <div className="mb-5 flex flex-wrap justify-center gap-2">
            <Pill color={TOOL_COLORS.initial} label="Valeur nominale" value={formatEur(capital, { compact: true })} />
            <Pill color={TOOL_COLORS.interest} label="Pouvoir d'achat" value={formatEur(residual, { compact: true })} />
            <Pill color={TOOL_COLORS.contributions} label="Perdu" value={formatEur(lost, { compact: true })} />
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <defs>
                  <linearGradient id="inflation-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="var(--brand)" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <XAxis
                  dataKey="year"
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(y: number) => (y === 0 ? "Aujourd'hui" : `${y} ans`)}
                  ticks={[0, Math.round(years / 2), years]}
                />
                <YAxis
                  width={48}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                  tickFormatter={(v: number) => formatEur(v, { compact: true })}
                  domain={[0, capital]}
                />
                <Tooltip
                  contentStyle={{
                    background: 'var(--surface)',
                    border: '1px solid var(--line-strong)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 12,
                  }}
                  labelFormatter={(y: number) => (y === 0 ? "Aujourd'hui" : `Dans ${y} an${y > 1 ? 's' : ''}`)}
                  formatter={(v: number, name) => [formatEur(v), name === 'pouvoir' ? "Pouvoir d'achat" : 'Valeur nominale']}
                />
                <Line
                  type="monotone"
                  dataKey="nominal"
                  stroke="var(--ink-faint)"
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="pouvoir"
                  stroke="var(--brand)"
                  strokeWidth={2}
                  fill="url(#inflation-fill)"
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </>
      }
    />
  );
}

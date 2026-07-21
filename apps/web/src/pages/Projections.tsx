import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Card } from '../components/ui';

// Petite coche en ligne (pas d'icône dédiée dans le set lucide exporté).
function CheckMark() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface Milestone {
  threshold: number;
  reached: string | null; // YYYY-MM
  projected: string | null; // YYYY-MM
}
interface AnalyticsResponse {
  rate: number;
  milestones: Milestone[];
}

// "50 k€", "1 M€", "1,5 M€".
function formatThreshold(v: number): string {
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${(Number.isInteger(m) ? String(m) : m.toFixed(1)).replace('.', ',')} M€`;
  }
  return `${Math.round(v / 1000)} k€`;
}

// "2021-04" -> "avr. 2021".
function formatMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' }).format(
    new Date(y, m - 1, 1),
  );
}

export function Projections() {
  const [rate, setRate] = useState(5);
  const [seeded, setSeeded] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['analytics', 'projections', rate],
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?rate=${rate}`),
  });

  // Reprend le taux par défaut renvoyé par l'API au premier chargement.
  useEffect(() => {
    if (data && !seeded) {
      setRate(data.rate);
      setSeeded(true);
    }
  }, [data, seeded]);

  const milestones = data?.milestones ?? [];
  const nextIdx = milestones.findIndex((m) => !m.reached);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Projections</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Vos jalons de patrimoine, atteints et projetés à un rythme de croissance annuel.
        </p>
      </div>

      <Card className="animate-rise">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-lg tracking-tight">Jalons</h3>
          <label className="flex items-center gap-2 text-sm text-ink-soft">
            Croissance
            <input
              type="number"
              value={rate}
              min={-100}
              max={1000}
              step={0.5}
              onChange={(e) => setRate(Number(e.target.value))}
              className="w-20 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-2.5 py-1.5 text-right text-sm tnum text-ink focus:border-brand focus:outline-none"
            />
            <span>%/an</span>
          </label>
        </div>

        {isLoading && !data ? (
          <p className="py-8 text-sm text-ink-faint">Chargement…</p>
        ) : milestones.length === 0 ? (
          <p className="max-w-prose py-8 text-ink-soft">
            Pas encore de projection. Les jalons apparaissent une fois l'historique constitué.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[24rem] text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-wider text-ink-faint">
                  <th className="py-2.5 pl-2 text-left font-medium">Jalon</th>
                  <th className="py-2.5 pr-2 text-right font-medium tnum">
                    {String(data?.rate ?? rate).replace('.', ',')} %/an
                  </th>
                </tr>
              </thead>
              <tbody>
                {milestones.map((m, i) => {
                  const isNext = i === nextIdx;
                  return (
                    <tr
                      key={m.threshold}
                      className={`border-b border-line last:border-0 ${
                        isNext ? 'bg-brand-soft' : ''
                      }`}
                    >
                      <td
                        className={`py-3 pl-2 font-medium tnum ${isNext ? 'text-brand' : 'text-ink'}`}
                      >
                        {formatThreshold(m.threshold)}
                      </td>
                      <td className="py-3 pr-2 text-right">
                        {m.reached ? (
                          <span className="inline-flex items-center gap-1.5 tnum text-positive">
                            <CheckMark />
                            {formatMonth(m.reached)}
                          </span>
                        ) : m.projected ? (
                          <span
                            className={`tnum ${isNext ? 'font-medium text-brand' : 'text-ink-faint'}`}
                          >
                            {formatMonth(m.projected)}
                          </span>
                        ) : (
                          <span className="text-ink-faint">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <p className="mt-3 text-xs text-ink-faint">
          Les jalons non atteints sont projetés en supposant une croissance annuelle constante,
          sans nouvel apport.
        </p>
      </Card>
    </div>
  );
}

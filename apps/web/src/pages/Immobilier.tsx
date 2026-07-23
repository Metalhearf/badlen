import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Card, StatTile, Skeleton, CardSkeleton } from '../components/ui';
import { TOOLTIP_STYLE } from '../lib/chart';
import { formatEur } from '../lib/format';
import { formatDate } from '../lib/prefs';

interface AmortizationPoint {
  date: string;
  balance: number;
  principalCum: number;
  interestCum: number;
}
interface LoanAmortization {
  accountId: string;
  name: string;
  originalPrincipal: number;
  ratePct: number;
  termMonths: number;
  startDate: string;
  payoffDate: string;
  monthlyPayment: number;
  monthsElapsed: number;
  monthsRemaining: number;
  remainingBalance: number;
  paidPrincipal: number;
  paidInterest: number;
  totalInterest: number;
  progressPct: number;
  currentPrincipal: number;
  currentInterest: number;
  schedule: AmortizationPoint[];
}
interface PropertyRow {
  accountId: string;
  name: string;
  institution: string | null;
  kind: string | null;
  areaSqm: number | null;
  address: string | null;
  builtYear: number | null;
  value: number;
  loan: LoanAmortization | null;
  equity: number;
  ltv: number | null;
}
interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanAmortization[];
  totals: { propertyValue: number; debt: number; equity: number };
}

export function Immobilier() {
  const { t } = useTranslation('realEstate');
  const { data } = useQuery({
    queryKey: ['real-estate'],
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
  });

  const hasContent = data && (data.properties.length > 0 || data.loans.length > 0);
  // Physical properties get the full m2 / address / loan treatment; SCPI ("paper
  // real estate") is a holding, so it lives in its own lighter section.
  const physical = data?.properties.filter((p) => p.kind !== 'scpi') ?? [];
  const paper = data?.properties.filter((p) => p.kind === 'scpi') ?? [];
  const unlinkedLoans = data?.loans.filter((l) => !data.properties.some((p) => p.loan?.accountId === l.accountId)) ?? [];

  return (
    <div className="flex w-full flex-col gap-6">
      <header>
        <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </header>

      {!data && (
        <>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </div>
          <Card>
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-4 h-2.5 w-full" />
            <Skeleton className="mt-6 h-52 w-full" />
          </Card>
        </>
      )}

      {data && !hasContent && <p className="text-sm text-ink-soft">{t('empty')}</p>}

      {hasContent && (
        <>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <StatTile card label={t('totals.value')} value={formatEur(data.totals.propertyValue)} />
            <StatTile card label={t('totals.debt')} value={formatEur(data.totals.debt)} valueClass="text-negative" />
            <StatTile card label={t('totals.equity')} value={formatEur(data.totals.equity)} valueClass="text-positive" />
          </div>

          {/* Group heading shown only when both kinds coexist. */}
          {physical.length > 0 && paper.length > 0 && (
            <h2 className="font-display text-lg tracking-tight">{t('groups.physical')}</h2>
          )}
          {physical.map((p, i) => (
            <PropertyCard key={p.accountId} property={p} defaultOpen={i === 0} />
          ))}
          {/* Loans not attached to a property (rare) still get a card. */}
          {unlinkedLoans.map((l) => (
            <Card key={l.accountId}>
              <LoanBlock loan={l} />
            </Card>
          ))}

          {paper.length > 0 && (
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="font-display text-lg tracking-tight">{t('groups.paper')}</h2>
                <p className="mt-0.5 text-xs text-ink-faint">{t('groups.paperNote')}</p>
              </div>
              <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
                {paper.map((p) => (
                  <PaperCard key={p.accountId} property={p} />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Collapsible property: the header (name, value, equity, financing bar) stays
// visible so every bien is seen at a glance; the long amortization detail opens
// on click. The first property is expanded by default.
function PropertyCard({ property: p, defaultOpen = false }: { property: PropertyRow; defaultOpen?: boolean }) {
  const { t } = useTranslation('realEstate');
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full flex-col gap-3 text-left"
      >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl tracking-tight">{p.name}</h2>
            {p.kind && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-soft">
                {t(`kind.${p.kind}`)}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-faint">
            {[
              p.areaSqm ? `${p.areaSqm} m²` : null,
              p.builtYear ? String(p.builtYear) : null,
              p.address,
              p.institution,
            ]
              .filter(Boolean)
              .join(' · ') || ' '}
          </p>
        </div>
        <div className="flex items-start gap-3">
          <div className="text-right">
            <div className="font-display text-2xl tabular-nums">{formatEur(p.value)}</div>
            <div className="text-sm text-positive tabular-nums">
              {t('prop.equity')} {formatEur(p.equity)}
            </div>
          </div>
          <Chevron open={open} />
        </div>
      </div>

        {/* Equity vs debt bar (always visible for financed properties) */}
        {p.loan && (
          <div className="w-full">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full" style={{ width: `${100 - (p.ltv ?? 0)}%`, background: 'var(--positive)' }} />
              <div className="h-full" style={{ width: `${p.ltv ?? 0}%`, background: 'var(--negative)' }} />
            </div>
            <p className="mt-1.5 text-xs text-ink-faint">{t('prop.ltv', { ltv: (p.ltv ?? 0).toFixed(0) })}</p>
          </div>
        )}
      </button>

      {open &&
        (p.loan ? (
          <div className="mt-5 border-t border-line pt-5">
            <LoanBlock loan={p.loan} />
          </div>
        ) : (
          <p className="mt-3 text-xs text-ink-faint">{t('prop.noLoan')}</p>
        ))}
    </Card>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={clsx('mt-1 shrink-0 text-ink-faint transition-transform', open && 'rotate-180')}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

// SCPI / paper real estate: no m2, no loan, just the position value.
function PaperCard({ property: p }: { property: PropertyRow }) {
  const { t } = useTranslation('realEstate');
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg tracking-tight">{p.name}</h3>
          {p.institution && <p className="mt-0.5 text-xs text-ink-faint">{p.institution}</p>}
        </div>
        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-soft">
          {t('kind.scpi')}
        </span>
      </div>
      <div className="mt-3 font-display text-2xl tabular-nums">{formatEur(p.value)}</div>
    </Card>
  );
}

function LoanBlock({ loan }: { loan: LoanAmortization }) {
  const { t } = useTranslation('realEstate');
  const capShare = loan.monthlyPayment > 0 ? (loan.currentPrincipal / loan.monthlyPayment) * 100 : 0;

  // Per-year principal/interest, derived from the cumulative schedule.
  const yearly = useMemo(() => {
    const out: { date: string; capital: number; interest: number }[] = [];
    for (let i = 1; i < loan.schedule.length; i++) {
      const a = loan.schedule[i]!;
      const b = loan.schedule[i - 1]!;
      out.push({
        date: a.date,
        capital: Math.round(a.principalCum - b.principalCum),
        interest: Math.round(a.interestCum - b.interestCum),
      });
    }
    return out;
  }, [loan.schedule]);

  const year = (iso: string) => new Date(iso).getUTCFullYear().toString();
  const eur0 = (v: number) => formatEur(v, { compact: true });
  const todayYear = new Date().getUTCFullYear().toString();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">{t('loan.monthly')}</p>
          <div className="font-display text-2xl tabular-nums">{formatEur(loan.monthlyPayment)}</div>
          <p className="mt-1 text-xs text-ink-soft">
            {t('loan.splitNote', {
              capital: formatEur(loan.currentPrincipal),
              interest: formatEur(loan.currentInterest),
            })}
          </p>
        </div>
        <div className="text-right text-sm">
          <div className="text-ink-soft">
            {t('loan.payoff')}: <span className="tabular-nums text-ink">{formatDate(loan.payoffDate)}</span>
          </div>
          <div className="text-ink-faint">
            {t('loan.remaining', { months: loan.monthsRemaining })} · {t('loan.rate', { rate: frRate(loan.ratePct) })}
          </div>
        </div>
      </div>

      {/* This month's payment split: principal (builds equity) vs interest (cost) */}
      <div>
        <div className="flex h-6 overflow-hidden rounded-[var(--radius-sm)] text-[11px] font-medium text-paper">
          <div className="flex items-center justify-center" style={{ width: `${capShare}%`, background: 'var(--positive)' }}>
            {capShare > 18 && t('loan.capital')}
          </div>
          <div className="flex items-center justify-center" style={{ width: `${100 - capShare}%`, background: 'var(--negative)' }}>
            {100 - capShare > 18 && t('loan.interest')}
          </div>
        </div>
      </div>

      {/* Progress */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-ink-soft">{t('loan.progress', { pct: loan.progressPct.toFixed(0) })}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full rounded-full" style={{ width: `${loan.progressPct}%`, background: 'var(--positive)' }} />
        </div>
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
        <StatTile label={t('loan.paidPrincipal')} value={formatEur(loan.paidPrincipal)} valueClass="text-positive" />
        <StatTile label={t('loan.paidInterest')} value={formatEur(loan.paidInterest)} valueClass="text-negative" />
        <StatTile label={t('loan.totalInterest')} value={formatEur(loan.totalInterest)} />
      </div>

      {/* Yearly principal vs interest: shows the shift from interest-heavy to principal-heavy */}
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">{t('loan.splitChart')}</p>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={yearly} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="date" tickFormatter={year} tick={{ fill: 'var(--ink-faint)', fontSize: 11 }} interval={1} />
            <YAxis tickFormatter={eur0} tick={{ fill: 'var(--ink-faint)', fontSize: 11 }} width={48} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(v: string) => year(v)}
              formatter={(v: number, n: string) => [formatEur(v), n === 'capital' ? t('loan.capital') : t('loan.interest')]}
            />
            <ReferenceLine x={yearly.find((p) => year(p.date) === todayYear)?.date} stroke="var(--ink-faint)" strokeDasharray="3 3" />
            <Bar dataKey="interest" stackId="s" fill="var(--negative)" isAnimationActive={false} />
            <Bar dataKey="capital" stackId="s" fill="var(--positive)" radius={[2, 2, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Remaining balance over time */}
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">{t('loan.balanceChart')}</p>
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={loan.schedule} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id="reBal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--c-real-estate)" stopOpacity={0.35} />
                <stop offset="100%" stopColor="var(--c-real-estate)" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="date" tickFormatter={year} tick={{ fill: 'var(--ink-faint)', fontSize: 11 }} interval={2} />
            <YAxis tickFormatter={eur0} tick={{ fill: 'var(--ink-faint)', fontSize: 11 }} width={48} />
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              labelFormatter={(v: string) => formatDate(v)}
              formatter={(v: number) => [formatEur(v), t('totals.debt')]}
            />
            <ReferenceLine x={loan.schedule.find((p) => year(p.date) === todayYear)?.date} stroke="var(--ink-faint)" strokeDasharray="3 3" label={{ value: t('loan.today'), fill: 'var(--ink-faint)', fontSize: 10, position: 'insideTopRight' }} />
            <Area type="monotone" dataKey="balance" stroke="var(--c-real-estate)" strokeWidth={2} fill="url(#reBal)" isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function frRate(rate: number): string {
  return rate.toFixed(2).replace('.', ',');
}

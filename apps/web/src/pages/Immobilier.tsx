import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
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
import { api, ApiError } from '../lib/api';
import { useAuth } from '../auth/AuthProvider';
import { Button, Card, Select, StatTile, TextField, Skeleton, CardSkeleton } from '../components/ui';
import { TOOLTIP_STYLE } from '../lib/chart';
import { formatEur } from '../lib/format';
import { Money } from '../lib/privacy';
import { formatDate } from '../lib/prefs';

// Real-estate kinds for the edit dialog's type selector.
const REAL_ESTATE_KINDS = ['residence_principale', 'residence_secondaire', 'locatif', 'lmnp', 'scpi', 'autre'];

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
  openedAt: string | null;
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
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = !user?.isDemo;
  const [editing, setEditing] = useState<PropertyRow | null>(null);
  const { data } = useQuery({
    queryKey: ['real-estate'],
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
  });
  const invalidate = () => {
    for (const key of ['real-estate', 'dashboard', 'insights', 'analytics', 'accounts']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };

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

      {data && !hasContent && (
        <Card className="animate-rise">
          <div className="flex flex-col items-center gap-4 py-12 text-center">
            <svg width={40} height={40} viewBox="0 0 24 24" fill="none" stroke="var(--ink-faint)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V21h14V9.5" />
              <path d="M9 21v-6h6v6" />
            </svg>
            <p className="max-w-prose text-ink-soft">{t('empty')}</p>
            <Link to="/patrimoine">
              <Button>{t('emptyCta')}</Button>
            </Link>
          </div>
        </Card>
      )}

      {hasContent && (
        <>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <StatTile card label={t('totals.value')} money value={formatEur(data.totals.propertyValue)} />
            <StatTile card label={t('totals.debt')} money value={formatEur(data.totals.debt)} valueClass="text-negative" />
            <StatTile card label={t('totals.equity')} money value={formatEur(data.totals.equity)} valueClass="text-positive" />
          </div>

          {/* Group heading shown only when both kinds coexist. */}
          {physical.length > 0 && paper.length > 0 && (
            <h2 className="font-display text-lg tracking-tight">{t('groups.physical')}</h2>
          )}
          {physical.map((p, i) => (
            <PropertyCard
              key={p.accountId}
              property={p}
              defaultOpen={i === 0}
              canEdit={canEdit}
              onEdit={() => setEditing(p)}
            />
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
                  <PaperCard key={p.accountId} property={p} canEdit={canEdit} onEdit={() => setEditing(p)} />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {editing && (
        <PropertyEditDialog property={editing} onClose={() => setEditing(null)} onSaved={invalidate} />
      )}
    </div>
  );
}

// Small pencil affordance, kept out of the collapse toggle so clicks don't clash.
function EditButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={label}
      title={label}
      className="rounded-[var(--radius-sm)] p-1.5 text-ink-faint hover:bg-surface-2 hover:text-ink"
    >
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
    </button>
  );
}

// Collapsible property: the header (name, value, equity, financing bar) stays
// visible so every bien is seen at a glance; the long amortization detail opens
// on click. The first property is expanded by default.
function PropertyCard({
  property: p,
  defaultOpen = false,
  canEdit,
  onEdit,
}: {
  property: PropertyRow;
  defaultOpen?: boolean;
  canEdit: boolean;
  onEdit: () => void;
}) {
  const { t } = useTranslation('realEstate');
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Card>
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        aria-expanded={open}
        className="flex w-full cursor-pointer flex-col gap-3 text-left"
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
        <div className="flex items-start gap-2">
          <div className="text-right">
            <div className="font-display text-2xl tabular-nums"><Money>{formatEur(p.value)}</Money></div>
            <div className="text-sm text-positive tabular-nums">
              {t('prop.equity')} <Money>{formatEur(p.equity)}</Money>
            </div>
          </div>
          {canEdit && <EditButton onClick={onEdit} label={t('edit.button')} />}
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
      </div>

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
function PaperCard({ property: p, canEdit, onEdit }: { property: PropertyRow; canEdit: boolean; onEdit: () => void }) {
  const { t } = useTranslation('realEstate');
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg tracking-tight">{p.name}</h3>
          {p.institution && <p className="mt-0.5 text-xs text-ink-faint">{p.institution}</p>}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-soft">
            {t('kind.scpi')}
          </span>
          {canEdit && <EditButton onClick={onEdit} label={t('edit.button')} />}
        </div>
      </div>
      <div className="mt-3 font-display text-2xl tabular-nums"><Money>{formatEur(p.value)}</Money></div>
    </Card>
  );
}

// Edit dialog: property fields + value, and the linked loan's terms when present.
// After saving loan terms, the loan's outstanding balance is re-synced from the
// recomputed amortization so net worth stays consistent.
function PropertyEditDialog({
  property: p,
  onClose,
  onSaved,
}: {
  property: PropertyRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('realEstate');
  const isScpi = p.kind === 'scpi';
  const [name, setName] = useState(p.name);
  const [institution, setInstitution] = useState(p.institution ?? '');
  const [kind, setKind] = useState(p.kind ?? '');
  const [value, setValue] = useState(String(p.value));
  const [openedAt, setOpenedAt] = useState(p.openedAt ?? '');
  const [area, setArea] = useState(p.areaSqm != null ? String(p.areaSqm) : '');
  const [builtYear, setBuiltYear] = useState(p.builtYear != null ? String(p.builtYear) : '');
  const [address, setAddress] = useState(p.address ?? '');
  const [principal, setPrincipal] = useState(p.loan ? String(p.loan.originalPrincipal) : '');
  const [rate, setRate] = useState(p.loan ? String(p.loan.ratePct) : '');
  const [term, setTerm] = useState(p.loan ? String(p.loan.termMonths) : '');
  const [loanStart, setLoanStart] = useState(p.loan ? p.loan.startDate : '');
  const [error, setError] = useState<string | null>(null);

  const num = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s.replace(',', '.')));

  const mut = useMutation({
    mutationFn: async () => {
      await api.patch(`/accounts/${p.accountId}`, {
        name,
        institution: institution || undefined,
        openedAt,
        ...(isScpi
          ? {}
          : {
              realEstateKind: kind,
              address,
              areaSqm: num(area),
              builtYear: num(builtYear),
            }),
      });
      if (num(value) !== undefined) {
        await api.post(`/accounts/${p.accountId}/balance`, { balance: num(value) });
      }
      if (p.loan) {
        await api.patch(`/accounts/${p.loan.accountId}`, {
          openedAt: loanStart,
          loanOriginalPrincipal: num(principal),
          loanRatePct: num(rate),
          loanTermMonths: num(term),
        });
        // Re-read the recomputed amortization and sync the outstanding balance so
        // net worth (which reads the manual balance) matches the displayed figure.
        const fresh = await api.get<RealEstateResponse>('/real-estate');
        const freshLoan =
          fresh.properties.find((x) => x.accountId === p.accountId)?.loan ??
          fresh.loans.find((l) => l.accountId === p.loan!.accountId);
        if (freshLoan) {
          await api.post(`/accounts/${p.loan.accountId}/balance`, { balance: freshLoan.remainingBalance });
        }
      }
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : String(e)),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-display text-lg tracking-tight">{t('edit.title')}</h3>
        <div className="flex flex-col gap-3">
          <TextField id="pe-name" label={t('edit.name')} value={name} onChange={(e) => setName(e.target.value)} />
          <TextField
            id="pe-inst"
            label={t('edit.institution')}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
          />
          {!isScpi && (
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-ink-soft">{t('form.kind')}</span>
              <Select
                fullWidth
                value={kind}
                onChange={setKind}
                options={[
                  { value: '', label: t('form.kindNone') },
                  ...REAL_ESTATE_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) })),
                ]}
              />
            </label>
          )}
          <TextField
            id="pe-value"
            type="number"
            step="0.01"
            label={t('edit.value')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <TextField
            id="pe-opened"
            type="date"
            label={t('edit.openedAt')}
            value={openedAt}
            onChange={(e) => setOpenedAt(e.target.value)}
          />
          {!isScpi && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <TextField id="pe-area" type="number" label={t('form.area')} value={area} onChange={(e) => setArea(e.target.value)} />
                <TextField
                  id="pe-built"
                  type="number"
                  label={t('form.builtYear')}
                  value={builtYear}
                  onChange={(e) => setBuiltYear(e.target.value)}
                />
              </div>
              <TextField id="pe-addr" label={t('form.address')} value={address} onChange={(e) => setAddress(e.target.value)} />
            </>
          )}

          {p.loan && (
            <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">{t('edit.loanTitle')}</p>
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="pe-principal"
                  type="number"
                  label={t('edit.principal')}
                  value={principal}
                  onChange={(e) => setPrincipal(e.target.value)}
                />
                <TextField id="pe-rate" type="number" step="0.01" label={t('edit.rate')} value={rate} onChange={(e) => setRate(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <TextField id="pe-term" type="number" label={t('edit.term')} value={term} onChange={(e) => setTerm(e.target.value)} />
                <TextField
                  id="pe-start"
                  type="date"
                  label={t('edit.start')}
                  value={loanStart}
                  onChange={(e) => setLoanStart(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>
        {error && <p className="mt-3 text-sm text-negative">{error}</p>}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={mut.isPending}>
            {t('edit.cancel')}
          </Button>
          <Button onClick={() => mut.mutate()} disabled={mut.isPending}>
            {mut.isPending ? t('edit.saving') : t('edit.save')}
          </Button>
        </div>
      </div>
    </div>
  );
}

function LoanBlock({ loan }: { loan: LoanAmortization }) {
  const { t } = useTranslation('realEstate');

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
          <div className="font-display text-2xl tabular-nums"><Money>{formatEur(loan.monthlyPayment)}</Money></div>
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
        <StatTile label={t('loan.paidPrincipal')} money value={formatEur(loan.paidPrincipal)} valueClass="text-positive" />
        <StatTile label={t('loan.paidInterest')} money value={formatEur(loan.paidInterest)} valueClass="text-negative" />
        <StatTile label={t('loan.totalInterest')} money value={formatEur(loan.totalInterest)} />
      </div>

      {/* Two charts side by side to keep the loan detail compact */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Yearly principal vs interest: shows the shift from interest-heavy to principal-heavy */}
      <div>
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">{t('loan.splitChart')}</p>
        <ResponsiveContainer width="100%" height={200}>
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
    </div>
  );
}

function frRate(rate: number): string {
  return rate.toFixed(2).replace('.', ',');
}

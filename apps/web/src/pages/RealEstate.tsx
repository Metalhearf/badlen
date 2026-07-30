import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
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
import {
  Button,
  Card,
  DateField,
  Select,
  StatTile,
  TextField,
  Skeleton,
  CardSkeleton,
} from '../components/ui';
import { TOOLTIP_STYLE } from '../lib/chart';
import { chartNumber, formatEur, formatNumber } from '../lib/format';
import { Money, MoneyText, usePrivacyFormat } from '../lib/privacy';
import { formatDate } from '../lib/prefs';
import {
  AMENITY_KEYS,
  CONDITION_LEVELS,
  DPE_COLOR,
  DPE_GRADES,
  PROPERTY_TYPES,
  QUALITY_LEVELS,
} from '../lib/realEstate';
import type {
  Amenity,
  AmenityKey,
  Condition,
  Dpe,
  PropertyType,
  Quality,
  RealEstateDetails,
} from '../lib/realEstate';

// Real-estate kinds for the edit dialog's type selector. Stored `realEstateKind`
// values, not identifiers: they live in the database.
const REAL_ESTATE_KINDS = [
  'residence_principale',
  'residence_secondaire',
  'locatif',
  'lmnp',
  'scpi',
  'autre',
];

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
  details: Record<string, unknown> | null;
}
interface RealEstateResponse {
  properties: PropertyRow[];
  loans: LoanAmortization[];
  totals: { propertyValue: number; debt: number; equity: number };
}

export function RealEstate() {
  const { t } = useTranslation('realEstate');
  const { user } = useAuth();
  const qc = useQueryClient();
  const canEdit = !user?.isDemo;
  // 'new' opens the sheet in create mode; a PropertyRow opens it in edit mode.
  const [editing, setEditing] = useState<PropertyRow | 'new' | null>(null);
  const [params, setParams] = useSearchParams();
  const { data } = useQuery({
    queryKey: ['real-estate'],
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
  });

  // Deep link from the "Complete my wealth" page (/immobilier?add=1) opens the
  // create sheet straight away, then drops the param so a refresh does not reopen it.
  useEffect(() => {
    if (params.get('add')) {
      setEditing('new');
      params.delete('add');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);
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
  const unlinkedLoans =
    data?.loans.filter((l) => !data.properties.some((p) => p.loan?.accountId === l.accountId)) ??
    [];

  return (
    <div className="flex w-full flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
        </div>
        {canEdit && hasContent && (
          <Button className="shrink-0" onClick={() => setEditing('new')}>
            {t('addButton')}
          </Button>
        )}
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
            <svg
              width={40}
              height={40}
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--ink-faint)"
              strokeWidth={1.5}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V21h14V9.5" />
              <path d="M9 21v-6h6v6" />
            </svg>
            <p className="text-ink-soft">{t('empty')}</p>
            {canEdit ? (
              <Button onClick={() => setEditing('new')}>{t('emptyCta')}</Button>
            ) : (
              <Link to="/ajouter">
                <Button>{t('emptyCta')}</Button>
              </Link>
            )}
          </div>
        </Card>
      )}

      {hasContent && (
        <>
          <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
            <StatTile
              card
              label={t('totals.value')}
              money
              value={formatEur(data.totals.propertyValue)}
            />
            <StatTile
              card
              label={t('totals.debt')}
              money
              value={formatEur(data.totals.debt)}
              valueClass="text-negative"
            />
            <StatTile
              card
              label={t('totals.equity')}
              money
              value={formatEur(data.totals.equity)}
              valueClass="text-positive"
            />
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
                  <PaperCard
                    key={p.accountId}
                    property={p}
                    canEdit={canEdit}
                    onEdit={() => setEditing(p)}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {editing && (
        <PropertyEditDialog
          property={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={invalidate}
        />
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
      <svg
        width={16}
        height={16}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
    </button>
  );
}

// Collapsible property: the header (name, value, equity, financing bar) stays
// visible so every property is seen at a glance; the long amortization detail opens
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
              <div className="font-display text-2xl tabular-nums">
                <Money>{formatEur(p.value)}</Money>
              </div>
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
              <div
                className="h-full"
                style={{ width: `${100 - (p.ltv ?? 0)}%`, background: 'var(--positive)' }}
              />
              <div
                className="h-full"
                style={{ width: `${p.ltv ?? 0}%`, background: 'var(--negative)' }}
              />
            </div>
            <p className="mt-1.5 text-xs text-ink-faint">
              {t('prop.ltv', { ltv: (p.ltv ?? 0).toFixed(0) })}
            </p>
          </div>
        )}
      </div>

      {open && (
        <>
          <DetailsSummary details={p.details} />
          {p.loan ? (
            <div className="mt-5 border-t border-line pt-5">
              <LoanBlock loan={p.loan} />
            </div>
          ) : (
            <p className="mt-3 text-xs text-ink-faint">{t('prop.noLoan')}</p>
          )}
        </>
      )}
    </Card>
  );
}

// Compact read-only recap of the extended sheet, shown when a property is expanded.
function DetailsSummary({ details }: { details: Record<string, unknown> | null }) {
  const { t } = useTranslation('realEstate');
  const d = (details ?? {}) as RealEstateDetails;
  const chips: ReactNode[] = [];
  const chip = (key: string, node: ReactNode) =>
    chips.push(
      <span
        key={key}
        className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink-soft"
      >
        {node}
      </span>,
    );
  if (d.propertyType) chip('type', t(`sheet.type.${d.propertyType}`));
  if (d.dpe) {
    chips.push(
      <span
        key="dpe"
        className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-paper"
        style={{ background: DPE_COLOR[d.dpe] }}
      >
        {t('sheet.dpe')} {d.dpe}
      </span>,
    );
  }
  if (d.rooms != null) chip('rooms', `${d.rooms} ${t('sheet.rooms')}`);
  if (d.bathrooms != null) chip('baths', `${d.bathrooms} ${t('sheet.bathrooms')}`);
  if (d.floor != null) chip('floor', `${t('sheet.floor')} ${d.floor}`);
  if (chips.length === 0 && !d.description) return null;
  return (
    <div className="mt-4 flex flex-col gap-2">
      {d.description && <p className="text-sm text-ink-soft">{d.description}</p>}
      {chips.length > 0 && <div className="flex flex-wrap gap-1.5">{chips}</div>}
    </div>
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
function PaperCard({
  property: p,
  canEdit,
  onEdit,
}: {
  property: PropertyRow;
  canEdit: boolean;
  onEdit: () => void;
}) {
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
      <div className="mt-3 font-display text-2xl tabular-nums">
        <Money>{formatEur(p.value)}</Money>
      </div>
    </Card>
  );
}

// Themed dropdown wrapped in an uppercase field label, matching TextField.
function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <Select fullWidth value={value} onChange={onChange} options={options} />
    </label>
  );
}

// Edit dialog: property fields + value, and the linked loan's terms when present.
// After saving loan terms, the loan's outstanding balance is re-synced from the
// recomputed amortization so net worth stays consistent.
export function PropertyEditDialog({
  property: p,
  onClose,
  onSaved,
  inline = false,
  presetKind,
}: {
  property: PropertyRow | null;
  onClose: () => void;
  onSaved: () => void;
  // When inline, render as a full-width form (used by the "add" hub sub-page)
  // instead of a centered modal over a backdrop.
  inline?: boolean;
  // Preselect the kind on create (e.g. 'scpi' for the SCPI sub-page).
  presetKind?: string;
}) {
  const { t } = useTranslation('realEstate');
  const isCreate = p === null;
  const isScpi = (p?.kind ?? presetKind) === 'scpi';
  const [name, setName] = useState(p?.name ?? '');
  const [institution, setInstitution] = useState(p?.institution ?? '');
  const [kind, setKind] = useState(p?.kind ?? presetKind ?? '');
  const [value, setValue] = useState(p ? String(p.value) : '');
  const [openedAt, setOpenedAt] = useState(p?.openedAt ?? '');
  const [area, setArea] = useState(p?.areaSqm != null ? String(p.areaSqm) : '');
  const [builtYear, setBuiltYear] = useState(p?.builtYear != null ? String(p.builtYear) : '');
  const [address, setAddress] = useState(p?.address ?? '');
  const [principal, setPrincipal] = useState(p?.loan ? String(p.loan.originalPrincipal) : '');
  const [rate, setRate] = useState(p?.loan ? String(p.loan.ratePct) : '');
  const [term, setTerm] = useState(p?.loan ? String(p.loan.termMonths) : '');
  const [loanStart, setLoanStart] = useState(p?.loan ? p.loan.startDate : '');
  const [error, setError] = useState<string | null>(null);

  // Extended real-estate sheet, stored in Account.details (JSON).
  const d0 = (p?.details as RealEstateDetails | null) ?? {};
  const [description, setDescription] = useState(d0.description ?? '');
  const [propertyType, setPropertyType] = useState<string>(d0.propertyType ?? '');
  const [dpe, setDpe] = useState<string>(d0.dpe ?? '');
  const [elevator, setElevator] = useState(!!d0.elevator);
  const [isNew, setIsNew] = useState(!!d0.isNew);
  const [furnished, setFurnished] = useState(!!d0.furnished);
  // Numeric fields are kept as strings while editing, parsed on save.
  const NUM_KEYS = [
    'purchasePrice',
    'agencyFees',
    'notaryFees',
    'worksFees',
    'furnishingFees',
    'floor',
    'buildingFloors',
    'rooms',
    'bathrooms',
    'garages',
    'parkingSpots',
    'gardenSqm',
    'balconySqm',
  ] as const;
  const [nums, setNums] = useState<Record<string, string>>(() => {
    const o: Record<string, string> = {};
    for (const k of NUM_KEYS) {
      const v = (d0 as Record<string, unknown>)[k];
      o[k] = typeof v === 'number' ? String(v) : '';
    }
    return o;
  });
  const setNum = (k: string, v: string) => setNums((s) => ({ ...s, [k]: v }));
  const [amenities, setAmenities] = useState<
    Record<string, { quality: string; condition: string }>
  >(() => {
    const o: Record<string, { quality: string; condition: string }> = {};
    for (const k of AMENITY_KEYS) {
      o[k] = {
        quality: d0.amenities?.[k]?.quality ?? '',
        condition: d0.amenities?.[k]?.condition ?? '',
      };
    }
    return o;
  });
  const setAmenity = (k: string, field: 'quality' | 'condition', v: string) =>
    setAmenities((s) => ({ ...s, [k]: { ...s[k]!, [field]: v } }));

  const num = (s: string): number | undefined =>
    s.trim() === '' ? undefined : Number(s.replace(',', '.'));

  // Build the details payload, omitting empty or undefined fields.
  const buildDetails = (): RealEstateDetails => {
    const out: RealEstateDetails = {};
    if (description.trim()) out.description = description.trim();
    if (propertyType) out.propertyType = propertyType as PropertyType;
    if (dpe) out.dpe = dpe as Dpe;
    for (const k of NUM_KEYS) {
      const n = num(nums[k] ?? '');
      if (n !== undefined) (out as Record<string, unknown>)[k] = n;
    }
    if (elevator) out.elevator = true;
    if (isNew) out.isNew = true;
    if (furnished) out.furnished = true;
    const am: Partial<Record<AmenityKey, Amenity>> = {};
    for (const k of AMENITY_KEYS) {
      const a = amenities[k];
      const entry: Amenity = {};
      if (a?.quality) entry.quality = a.quality as Quality;
      if (a?.condition) entry.condition = a.condition as Condition;
      if (entry.quality || entry.condition) am[k] = entry;
    }
    if (Object.keys(am).length > 0) out.amenities = am;
    return out;
  };

  const mut = useMutation({
    mutationFn: async () => {
      // Create mode: POST a bare real-estate account, then PATCH the rich sheet
      // (CreateAccountDto only takes name/type/institution/address) and set the value.
      if (!p) {
        const created = await api.post<{ id: string }>('/accounts', {
          name,
          type: 'real_estate',
          institution: institution || undefined,
          address: address || undefined,
        });
        await api.patch(`/accounts/${created.id}`, {
          openedAt: openedAt || undefined,
          realEstateKind: kind || undefined,
          areaSqm: num(area),
          builtYear: num(builtYear),
          details: buildDetails(),
        });
        if (num(value) !== undefined) {
          await api.post(`/accounts/${created.id}/balance`, { balance: num(value) });
        }
        // Optional mortgage: create a loan account linked to the new property, then
        // anchor its outstanding balance to the computed amortization schedule.
        if (num(principal) !== undefined) {
          const loanAcc = await api.post<{ id: string }>('/accounts', {
            name: t('create.loanName', { name }),
            type: 'loan',
            institution: institution || undefined,
          });
          await api.patch(`/accounts/${loanAcc.id}`, {
            openedAt: loanStart || undefined,
            loanOriginalPrincipal: num(principal),
            loanRatePct: num(rate),
            loanTermMonths: num(term),
            linkedAccountId: created.id,
          });
          const fresh = await api.get<RealEstateResponse>('/real-estate');
          const freshLoan =
            fresh.properties.find((x) => x.accountId === created.id)?.loan ??
            fresh.loans.find((l) => l.accountId === loanAcc.id);
          if (freshLoan) {
            await api.post(`/accounts/${loanAcc.id}/balance`, {
              balance: freshLoan.remainingBalance,
            });
          }
        }
        return;
      }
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
              details: buildDetails(),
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
          await api.post(`/accounts/${p.loan.accountId}/balance`, {
            balance: freshLoan.remainingBalance,
          });
        }
      }
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : String(e)),
  });

  const body = (
    <>
      {isCreate && <p className="mb-3 text-xs text-ink-faint">{t('create.requiredNote')}</p>}
      <div className="flex flex-col gap-3">
        <TextField
          id="pe-name"
          label={`${t('edit.name')} *`}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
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
        <DateField
          id="pe-opened"
          label={t('edit.openedAt')}
          value={openedAt}
          onChange={setOpenedAt}
        />
        {!isScpi && (
          <>
            {/* General */}
            <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                {t('sheet.sections.general')}
              </p>
              <TextField
                id="pe-desc"
                label={t('sheet.description')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <div className="grid grid-cols-2 gap-3">
                <SelectField
                  label={t('sheet.propertyType')}
                  value={propertyType}
                  onChange={setPropertyType}
                  options={[
                    { value: '', label: t('sheet.none') },
                    ...PROPERTY_TYPES.map((v) => ({ value: v, label: t(`sheet.type.${v}`) })),
                  ]}
                />
                <SelectField
                  label={t('sheet.dpe')}
                  value={dpe}
                  onChange={setDpe}
                  options={[
                    { value: '', label: t('sheet.none') },
                    ...DPE_GRADES.map((v) => ({ value: v, label: v })),
                  ]}
                />
              </div>
              <TextField
                id="pe-addr"
                label={t('form.address')}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>

            {/* Purchase & fees */}
            <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                {t('sheet.sections.purchase')}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="pe-purchase"
                  type="number"
                  label={t('sheet.purchasePrice')}
                  value={nums.purchasePrice ?? ''}
                  onChange={(e) => setNum('purchasePrice', e.target.value)}
                />
                <TextField
                  id="pe-agency"
                  type="number"
                  label={t('sheet.agencyFees')}
                  value={nums.agencyFees ?? ''}
                  onChange={(e) => setNum('agencyFees', e.target.value)}
                />
                <TextField
                  id="pe-notary"
                  type="number"
                  label={t('sheet.notaryFees')}
                  value={nums.notaryFees ?? ''}
                  onChange={(e) => setNum('notaryFees', e.target.value)}
                />
                <TextField
                  id="pe-works"
                  type="number"
                  label={t('sheet.worksFees')}
                  value={nums.worksFees ?? ''}
                  onChange={(e) => setNum('worksFees', e.target.value)}
                />
                <TextField
                  id="pe-furnish"
                  type="number"
                  label={t('sheet.furnishingFees')}
                  value={nums.furnishingFees ?? ''}
                  onChange={(e) => setNum('furnishingFees', e.target.value)}
                />
              </div>
            </div>

            {/* Surface & rooms */}
            <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                {t('sheet.sections.surface')}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="pe-area"
                  type="number"
                  label={t('form.area')}
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                />
                <TextField
                  id="pe-built"
                  type="number"
                  label={t('form.builtYear')}
                  value={builtYear}
                  onChange={(e) => setBuiltYear(e.target.value)}
                />
                <TextField
                  id="pe-floor"
                  type="number"
                  label={t('sheet.floor')}
                  value={nums.floor ?? ''}
                  onChange={(e) => setNum('floor', e.target.value)}
                />
                <TextField
                  id="pe-bfloors"
                  type="number"
                  label={t('sheet.buildingFloors')}
                  value={nums.buildingFloors ?? ''}
                  onChange={(e) => setNum('buildingFloors', e.target.value)}
                />
                <TextField
                  id="pe-rooms"
                  type="number"
                  label={t('sheet.rooms')}
                  value={nums.rooms ?? ''}
                  onChange={(e) => setNum('rooms', e.target.value)}
                />
                <TextField
                  id="pe-baths"
                  type="number"
                  label={t('sheet.bathrooms')}
                  value={nums.bathrooms ?? ''}
                  onChange={(e) => setNum('bathrooms', e.target.value)}
                />
                <TextField
                  id="pe-garages"
                  type="number"
                  label={t('sheet.garages')}
                  value={nums.garages ?? ''}
                  onChange={(e) => setNum('garages', e.target.value)}
                />
                <TextField
                  id="pe-parking"
                  type="number"
                  label={t('sheet.parkingSpots')}
                  value={nums.parkingSpots ?? ''}
                  onChange={(e) => setNum('parkingSpots', e.target.value)}
                />
                <TextField
                  id="pe-garden"
                  type="number"
                  label={t('sheet.gardenSqm')}
                  value={nums.gardenSqm ?? ''}
                  onChange={(e) => setNum('gardenSqm', e.target.value)}
                />
                <TextField
                  id="pe-balcony"
                  type="number"
                  label={t('sheet.balconySqm')}
                  value={nums.balconySqm ?? ''}
                  onChange={(e) => setNum('balconySqm', e.target.value)}
                />
              </div>
            </div>

            {/* Options */}
            <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                {t('sheet.sections.options')}
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={elevator}
                    onChange={(e) => setElevator(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{t('sheet.elevator')}</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isNew}
                    onChange={(e) => setIsNew(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{t('sheet.isNew')}</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={furnished}
                    onChange={(e) => setFurnished(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand)]"
                  />
                  <span>{t('sheet.furnished')}</span>
                </label>
              </div>
            </div>

            {/* Amenities matrix */}
            <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                {t('sheet.sections.amenities')}
              </p>
              <div className="grid grid-cols-[1fr_1fr_1fr] items-center gap-x-2 gap-y-2">
                <span />
                <span className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">
                  {t('sheet.quality')}
                </span>
                <span className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">
                  {t('sheet.condition')}
                </span>
                {AMENITY_KEYS.map((k) => (
                  <Fragment key={k}>
                    <span className="text-sm text-ink-soft">{t(`sheet.amenity.${k}`)}</span>
                    <Select
                      fullWidth
                      value={amenities[k]!.quality}
                      onChange={(v) => setAmenity(k, 'quality', v)}
                      options={[
                        { value: '', label: t('sheet.none') },
                        ...QUALITY_LEVELS.map((v) => ({
                          value: v,
                          label: t(`sheet.qualityLevel.${v}`),
                        })),
                      ]}
                    />
                    <Select
                      fullWidth
                      value={amenities[k]!.condition}
                      onChange={(v) => setAmenity(k, 'condition', v)}
                      options={[
                        { value: '', label: t('sheet.none') },
                        ...CONDITION_LEVELS.map((v) => ({
                          value: v,
                          label: t(`sheet.conditionLevel.${v}`),
                        })),
                      ]}
                    />
                  </Fragment>
                ))}
              </div>
            </div>
          </>
        )}

        {(isCreate || p?.loan) && (
          <div className="mt-1 flex flex-col gap-3 border-t border-line pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
              {t('edit.loanTitle')}
              {isCreate && (
                <span className="ml-2 lowercase text-ink-faint">{t('create.loanOptional')}</span>
              )}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                id="pe-principal"
                type="number"
                label={t('edit.principal')}
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
              />
              <TextField
                id="pe-rate"
                type="number"
                step="0.01"
                label={t('edit.rate')}
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                id="pe-term"
                type="number"
                label={t('edit.term')}
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
              <DateField
                id="pe-start"
                label={t('edit.start')}
                value={loanStart}
                onChange={setLoanStart}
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
    </>
  );

  // Inline: full-width form inside the "add" hub sub-page (no backdrop/title chrome).
  if (inline) {
    return (
      <div className="w-full max-w-3xl rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        {body}
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 font-display text-lg tracking-tight">
          {isCreate ? t('create.title') : t('edit.title')}
        </h3>
        {body}
      </div>
    </div>
  );
}

function LoanBlock({ loan }: { loan: LoanAmortization }) {
  const { t } = useTranslation('realEstate');
  const pf = usePrivacyFormat();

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
          <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('loan.monthly')}
          </p>
          <div className="font-display text-2xl tabular-nums">
            <Money>{formatEur(loan.monthlyPayment)}</Money>
          </div>
          <p className="mt-1 text-xs text-ink-soft">
            <MoneyText>
              {t('loan.splitNote', {
                capital: formatEur(loan.currentPrincipal),
                interest: formatEur(loan.currentInterest),
              })}
            </MoneyText>
          </p>
        </div>
        <div className="text-right text-sm">
          <div className="text-ink-soft">
            {t('loan.payoff')}:{' '}
            <span className="tabular-nums text-ink">{formatDate(loan.payoffDate)}</span>
          </div>
          <div className="text-ink-faint">
            {t('loan.remaining', { months: loan.monthsRemaining })} ·{' '}
            {t('loan.rate', { rate: frRate(loan.ratePct) })}
          </div>
        </div>
      </div>

      {/* Progress */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="text-ink-soft">
            {t('loan.progress', { pct: loan.progressPct.toFixed(0) })}
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full"
            style={{ width: `${loan.progressPct}%`, background: 'var(--positive)' }}
          />
        </div>
      </div>

      {/* Key figures */}
      <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
        <StatTile
          label={t('loan.paidPrincipal')}
          money
          value={formatEur(loan.paidPrincipal)}
          valueClass="text-positive"
        />
        <StatTile
          label={t('loan.paidInterest')}
          money
          value={formatEur(loan.paidInterest)}
          valueClass="text-negative"
        />
        <StatTile label={t('loan.totalInterest')} money value={formatEur(loan.totalInterest)} />
      </div>

      {/* Two charts side by side to keep the loan detail compact */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Yearly principal vs interest: shows the shift from interest-heavy to principal-heavy */}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('loan.splitChart')}
          </p>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={yearly} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="date"
                tickFormatter={year}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                interval={1}
              />
              <YAxis
                tickFormatter={(v: number) => pf.axis(eur0(v))}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                width={48}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(l) => year(String(l))}
                formatter={(v, n) => [
                  pf.amount(formatEur(chartNumber(v))),
                  n === 'capital' ? t('loan.capital') : t('loan.interest'),
                ]}
              />
              <ReferenceLine
                x={yearly.find((p) => year(p.date) === todayYear)?.date}
                stroke="var(--ink-faint)"
                strokeDasharray="3 3"
              />
              <Bar
                dataKey="interest"
                stackId="s"
                fill="var(--negative)"
                isAnimationActive={false}
              />
              <Bar
                dataKey="capital"
                stackId="s"
                fill="var(--positive)"
                radius={[2, 2, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Remaining balance over time */}
        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('loan.balanceChart')}
          </p>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={loan.schedule} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="reBal" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--c-real-estate)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--c-real-estate)" stopOpacity={0.03} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis
                dataKey="date"
                tickFormatter={year}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                interval={2}
              />
              <YAxis
                tickFormatter={(v: number) => pf.axis(eur0(v))}
                tick={{ fill: 'var(--ink-faint)', fontSize: 11 }}
                width={48}
              />
              <Tooltip
                contentStyle={TOOLTIP_STYLE}
                labelFormatter={(l) => formatDate(String(l))}
                formatter={(v) => [pf.amount(formatEur(chartNumber(v))), t('totals.debt')]}
              />
              <ReferenceLine
                x={loan.schedule.find((p) => year(p.date) === todayYear)?.date}
                stroke="var(--ink-faint)"
                strokeDasharray="3 3"
                label={{
                  value: t('loan.today'),
                  fill: 'var(--ink-faint)',
                  fontSize: 10,
                  position: 'insideTopRight',
                }}
              />
              <Area
                type="monotone"
                dataKey="balance"
                stroke="var(--c-real-estate)"
                strokeWidth={2}
                fill="url(#reBal)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function frRate(rate: number): string {
  return formatNumber(rate, { decimals: 2 });
}

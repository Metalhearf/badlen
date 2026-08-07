import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card } from '../../components/ui';
import { formatEur, formatNumber } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { DPE_COLOR, DPE_INK, type PropertyRow, type RealEstateDetails } from '../../lib/realEstate';
import { LoanBlock } from './LoanBlock';
import { ValueAgeMark } from '../../components/ValueAge';

// Collapsible property: the header (name, value, equity, financing bar) stays
// visible so every property is seen at a glance; the long amortization detail opens
// on click. The first property is expanded by default.
export function PropertyCard({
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
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-soft">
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
                .join(' · ') || ' '}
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
              {/* A flat is worth what it was last valued at, and nothing refreshes
                  that on its own. The age of the figure belongs beside it. */}
              <ValueAgeMark date={p.balanceAsOf} className="text-xs" />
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
              {t('prop.ltv', { ltv: formatNumber(p.ltv ?? 0) })}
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

// SCPI / paper real estate: no m2, no loan, just the position value.
export function PaperCard({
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
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-soft">
            {t('kind.scpi')}
          </span>
          {canEdit && <EditButton onClick={onEdit} label={t('edit.button')} />}
        </div>
      </div>
      <div className="mt-3 font-display text-2xl tabular-nums">
        <Money>{formatEur(p.value)}</Money>
      </div>
      <ValueAgeMark date={p.balanceAsOf} className="text-xs" />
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
        className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-soft"
      >
        {node}
      </span>,
    );
  if (d.propertyType) chip('type', t(`sheet.type.${d.propertyType}`));
  if (d.dpe) {
    chips.push(
      <span
        key="dpe"
        className="rounded-full px-2 py-0.5 text-[11px] max-md:text-xs font-semibold"
        // Both colours fixed, neither from the palette: the grade scale is the label's
        // convention, and `--paper` on it was the app's worst contrast at 1.97:1. See
        // DPE_COLOR.
        style={{ background: DPE_COLOR[d.dpe], color: DPE_INK }}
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

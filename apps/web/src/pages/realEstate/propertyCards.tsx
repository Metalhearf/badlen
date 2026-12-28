import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Link } from 'react-router';
import { Card } from '../../components/ui';
import { formatEur, formatNumber } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { DPE_COLOR, DPE_INK, type PropertyRow, type RealEstateDetails } from '../../lib/realEstate';
import { IconEdit } from '../../components/icons';
import { RowIconButton } from '../../components/RowIconButton';
import { LoanBlock } from './LoanBlock';
import { accountPath } from '../../lib/wealthScreen';
import { ValueAgeMark } from '../../components/ValueAge';

/** The mark an archived row carries, in the words the account table already uses. */
export function ArchivedMark() {
  const { t } = useTranslation('wealth');
  return (
    <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-faint">
      {t('accounts.archivedBadge')}
    </span>
  );
}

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
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer flex-col gap-3 text-left"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl tracking-tight">
                {/* The account page is where a property is archived or deleted; the row
                    around this toggles, so the link keeps its clicks to itself. */}
                <Link
                  to={accountPath('immobilier', p.accountId)}
                  onClick={(e) => e.stopPropagation()}
                  className="underline-offset-4 hover:underline pointer-coarse:inline-block pointer-coarse:min-h-9 pointer-coarse:leading-9"
                >
                  {p.name}
                </Link>
              </h2>
              {p.kind && (
                <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] max-md:text-xs font-medium text-ink-soft">
                  {t(`kind.${p.kind}`)}
                </span>
              )}
              {/* A closed property is listed and counted like any other, archiving is a
                  shelf, not a sale, and net worth goes on carrying it. It says so here,
                  the way the account table has always marked one. */}
              {p.archived && <ArchivedMark />}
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
            {canEdit && <EditButton onClick={onEdit} name={p.name} />}
            <Chevron open={open} name={p.name} />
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
              <Link
                to={accountPath('passif', p.loan.accountId)}
                className="mb-4 inline-block text-sm text-ink-soft underline underline-offset-4 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:leading-9"
              >
                {t('prop.loanPage', { name: p.loan.name })}
              </Link>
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
  if (d.rooms != null) chip('rooms', t('sheet.roomCount', { count: d.rooms }));
  if (d.bathrooms != null) chip('baths', t('sheet.bathroomCount', { count: d.bathrooms }));
  if (d.floor != null) chip('floor', `${t('sheet.floor')} ${d.floor}`);
  if (chips.length === 0 && !d.description) return null;
  return (
    <div className="mt-4 flex flex-col gap-2">
      {d.description && <p className="text-sm text-ink-soft">{d.description}</p>}
      {chips.length > 0 && <div className="flex flex-wrap gap-1.5">{chips}</div>}
    </div>
  );
}

/**
 * The pencil of a property, kept out of the collapse toggle so clicks don't clash.
 *
 * The app's own pencil, drawn by the app's own row button: tracing a path here for the
 * same glyph, at its own weight and its own size, is one more drawing to keep in step
 * with the others for no gain. The label names the property,
 * because a page of six of them carries six of these.
 */
function EditButton({ onClick, name }: { onClick: () => void; name: string }) {
  const { t } = useTranslation('realEstate');
  return (
    <RowIconButton
      label={t('edit.buttonOf', { name })}
      title={t('edit.button')}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <IconEdit width={16} height={16} />
    </RowIconButton>
  );
}

function Chevron({ open, name }: { open: boolean; name: string }) {
  const { t } = useTranslation('realEstate');
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={t('prop.toggleOf', { name })}
      className="shrink-0 rounded-md p-1 text-ink-faint pointer-coarse:min-h-9 pointer-coarse:min-w-9"
    >
      <ChevronGlyph open={open} />
    </button>
  );
}

function ChevronGlyph({ open }: { open: boolean }) {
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
      className={clsx('transition-transform', open && 'rotate-180')}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

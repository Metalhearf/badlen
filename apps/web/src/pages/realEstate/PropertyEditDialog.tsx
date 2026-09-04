import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { REAL_ESTATE_KINDS } from '@badlen/shared';
import { ApiError } from '../../lib/api';
import { Button, DateField, Select, TextField } from '../../components/ui';
import { type PropertyRow, type RealEstateDetails } from '../../lib/realEstate';
import { buildPropertyDetails, PropertySheet, readPropertySheet } from './propertySheet';
import { saveProperty } from './saveProperty';

// Edit dialog: property fields + value, the extended sheet, and the linked loan's
// terms when there is one. Also the create form, which the "add" hub renders inline.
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
  const [sheet, setSheet] = useState(() =>
    readPropertySheet((p?.details as RealEstateDetails | null) ?? null),
  );
  const patchSheet = (patch: Partial<typeof sheet>) => setSheet((s) => ({ ...s, ...patch }));

  const mut = useMutation({
    mutationFn: () =>
      saveProperty(p, {
        name,
        institution,
        kind,
        value,
        openedAt,
        area,
        builtYear,
        address,
        details: buildPropertyDetails(sheet),
        isScpi,
        loan: { principal, rate, term, start: loanStart },
        loanName: t('create.loanName', { name }),
      }),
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
          <PropertySheet
            sheet={sheet}
            onChange={patchSheet}
            address={address}
            onAddressChange={setAddress}
            area={area}
            onAreaChange={setArea}
            builtYear={builtYear}
            onBuiltYearChange={setBuiltYear}
          />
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
      {error && (
        <p role="alert" className="mt-3 text-sm text-negative">
          {error}
        </p>
      )}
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

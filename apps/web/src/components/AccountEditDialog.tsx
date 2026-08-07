import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { isOpeningDateMeaningful } from '@badlen/shared';
import { api, ApiError } from '../lib/api';
import { decimalInput } from '../lib/decimal';
import type { AccountRow } from '../lib/accounts';
import { REAL_ESTATE_KINDS } from '../lib/realEstate';
import { Button, DateField, Select, TextField } from './ui';
import { BalanceHistory } from './BalanceHistory';

/** Edit what an account carries by hand: its identity, and the extra fields its
 * type justifies (cost basis, opening date, a property's sheet, an object's value). */
export function AccountEditDialog({
  account,
  onClose,
  onSaved,
}: {
  account: AccountRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('wealth');
  const { t: tRe } = useTranslation('realEstate');
  const isRealEstate = account.type === 'real_estate';
  // A cost basis only makes sense for invested accounts. On livrets, loans or cash it
  // is meaningless and editing it risks desync.
  const showCostBasis = ['pea', 'av', 'cto', 'crowdlending'].includes(account.type);
  // The opening date, on exactly the types the application reads it for. A loan is one
  // of them and had no field: a loan created from the manual card starts undated, and
  // only the property dialog could date one, so a car loan or a consumer credit was a
  // date the progression criterion asked for and no form let the reader type.
  const showOpenedAt = isOpeningDateMeaningful(account.type);
  // Physical/collectible assets are revalued by hand: expose a current-value field.
  const isObject = account.type === 'object';
  const [name, setName] = useState(account.name);
  const [institution, setInstitution] = useState(account.institution ?? '');
  const [costBasis, setCostBasis] = useState(account.costBasis ?? '');
  const [openedAt, setOpenedAt] = useState(account.openedAt ?? '');
  const [currentValue, setCurrentValue] = useState(isObject ? (account.valueEur ?? '') : '');
  const [kind, setKind] = useState(account.realEstateKind ?? '');
  const [area, setArea] = useState(account.areaSqm != null ? String(account.areaSqm) : '');
  const [address, setAddress] = useState(account.address ?? '');
  const [builtYear, setBuiltYear] = useState(
    account.builtYear != null ? String(account.builtYear) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: async () => {
      await api.patch(`/accounts/${account.id}`, {
        name,
        institution: institution || undefined,
        ...(showCostBasis ? { costBasis: decimalInput(costBasis) } : {}),
        ...(showOpenedAt ? { openedAt } : {}),
        ...(isRealEstate
          ? {
              realEstateKind: kind,
              address,
              areaSqm: area === '' ? undefined : Number(area),
              builtYear: builtYear === '' ? undefined : Number(builtYear),
            }
          : {}),
      });
      // The value comes back from the API as a number and leaves as the decimal it
      // reads: re-saving the dialog without touching the field must not move the line.
      const revalued = decimalInput(String(currentValue));
      if (isObject && revalued !== undefined) {
        await api.post(`/accounts/${account.id}/balance`, { balance: revalued });
      }
    },
    onSuccess: () => {
      onSaved();
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-card border border-line bg-surface p-6 shadow-[var(--shadow-card)]"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-4 font-display text-lg tracking-tight">{t('editDialog.title')}</h2>
        <div className="flex flex-col gap-3">
          <TextField
            id="edit-name"
            label={t('editDialog.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            id="edit-inst"
            label={t('editDialog.institution')}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder={t('editDialog.institutionPlaceholder')}
          />
          {showCostBasis && (
            <TextField
              id="edit-costbasis"
              type="number"
              step="0.01"
              label={t('editDialog.costBasis')}
              value={costBasis}
              onChange={(e) => setCostBasis(e.target.value)}
              placeholder={t('editDialog.costBasisPlaceholder')}
            />
          )}
          {showOpenedAt && (
            <DateField
              id="edit-openedat"
              label={t(account.type === 'loan' ? 'editDialog.openedAtLoan' : 'editDialog.openedAt')}
              value={openedAt}
              onChange={setOpenedAt}
            />
          )}
          {isObject && (
            <TextField
              id="edit-value"
              type="number"
              step="0.01"
              label={t('editDialog.currentValue')}
              value={currentValue}
              onChange={(e) => setCurrentValue(e.target.value)}
              placeholder="0.00"
            />
          )}
          {isRealEstate && (
            <>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="text-ink-soft">{tRe('form.kind')}</span>
                <Select
                  fullWidth
                  value={kind}
                  onChange={setKind}
                  options={[
                    { value: '', label: tRe('form.kindNone') },
                    ...REAL_ESTATE_KINDS.map((k) => ({ value: k, label: tRe(`kind.${k}`) })),
                  ]}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <TextField
                  id="edit-area"
                  type="number"
                  label={tRe('form.area')}
                  value={area}
                  onChange={(e) => setArea(e.target.value)}
                />
                <TextField
                  id="edit-builtyear"
                  type="number"
                  label={tRe('form.builtYear')}
                  value={builtYear}
                  onChange={(e) => setBuiltYear(e.target.value)}
                />
              </div>
              <TextField
                id="edit-address"
                label={tRe('form.address')}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </>
          )}
        </div>
        {/* The dated balances of this account, each one repairable. Silent on an account
            valued from its held lines, which carries none. */}
        <BalanceHistory accountId={account.id} onChanged={onSaved} />
        {error && (
          <p role="alert" className="mt-3 text-sm text-negative">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={mut.isPending}>
            {t('cancel')}
          </Button>
          <Button onClick={() => mut.mutate()} disabled={!name.trim() || mut.isPending}>
            {mut.isPending ? t('editDialog.saving') : t('save')}
          </Button>
        </div>
      </div>
    </div>
  );
}

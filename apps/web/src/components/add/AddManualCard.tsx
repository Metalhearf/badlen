import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import { accountTypeLabel } from '../../lib/assetClasses';
import { Button, Card, Select, TextField } from '../ui';

const MANUAL_TYPES = [
  'checking',
  'savings',
  'cto',
  'pea',
  'av',
  'crowdlending',
  'real_estate',
  'loan',
  'other',
];

export function AddManualCard({ onDone, presetType }: { onDone: () => void; presetType?: string }) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  // When a category preselects the type (from the add hub), lock it and hide the picker.
  const [type, setType] = useState(presetType ?? 'checking');
  const mut = useMutation({
    mutationFn: async (body: {
      name: string;
      type: string;
      institution?: string;
      balance?: string;
    }) => {
      const account = await api.post<{ id: string }>('/accounts', {
        name: body.name,
        type: body.type,
        institution: body.institution || undefined,
      });
      if (body.balance !== undefined) {
        await api.post(`/accounts/${account.id}/balance`, { balance: body.balance });
      }
    },
    onSuccess: () => {
      setError(null);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mut.mutate({
      name: String(f.get('name')),
      type,
      institution: String(f.get('institution') ?? ''),
      balance: decimalInput(String(f.get('balance') ?? '')),
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('addManual.title')}</h2>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="m-name"
            name="name"
            label={t('addManual.name')}
            placeholder={t('addManual.namePlaceholder')}
            required
          />
          {!presetType && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('addManual.type')}
              </span>
              <Select
                fullWidth
                value={type}
                onChange={setType}
                options={MANUAL_TYPES.map((mt) => ({
                  value: mt,
                  label: accountTypeLabel(mt),
                }))}
              />
            </label>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <TextField
            id="m-inst"
            name="institution"
            label={t('addManual.institution')}
            placeholder={t('addManual.institutionPlaceholder')}
          />
          <TextField
            id="m-bal"
            name="balance"
            type="number"
            step="0.01"
            label={
              type === 'loan'
                ? t('addManual.balanceLoan')
                : type === 'real_estate'
                  ? t('addManual.balanceRealEstate')
                  : t('addManual.balanceDefault')
            }
            placeholder="0.00"
          />
        </div>
        {type === 'loan' && <p className="text-xs text-ink-faint">{t('addManual.loanNote')}</p>}
        {error && (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        )}
        <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addManual.submitting') : t('addManual.submit')}
        </Button>
      </form>
    </Card>
  );
}

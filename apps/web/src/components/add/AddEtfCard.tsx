import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { Button, Card, TextField } from '../ui';
import { NoTargetNotice, TargetAccountField } from './targetAccount';

const INVESTMENT_TYPES = ['cto', 'pea', 'av'];

export function AddEtfCard({
  accounts,
  onDone,
  presetAccountId,
}: {
  accounts: AccountRow[];
  onDone: () => void;
  presetAccountId?: string;
}) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(presetAccountId ?? '');
  const targets = accounts.filter((a) => INVESTMENT_TYPES.includes(a.type) && !a.archived);

  const mut = useMutation({
    mutationFn: (body: {
      accountId: string;
      isin: string;
      quantity: number;
      costBasis?: number;
      feesTotal?: number;
      ter?: number;
    }) =>
      api.post(`/accounts/${body.accountId}/holdings`, {
        isin: body.isin,
        quantity: body.quantity,
        costBasis: body.costBasis,
        feesTotal: body.feesTotal,
        ter: body.ter,
      }),
    onSuccess: (_res, body) => {
      setError(null);
      setAdded(body.isin);
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('errorFallback')),
  });

  const acctId = accountId || targets[0]?.id || '';

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const costRaw = Number(f.get('cost'));
    const feesRaw = Number(f.get('fees'));
    const terRaw = Number(f.get('ter'));
    mut.mutate({
      accountId: acctId,
      isin: String(f.get('isin')).trim().toUpperCase(),
      quantity: Number(f.get('quantity')),
      costBasis: Number.isNaN(costRaw) || costRaw === 0 ? undefined : costRaw,
      feesTotal: Number.isNaN(feesRaw) || feesRaw === 0 ? undefined : feesRaw,
      ter: f.get('ter') && !Number.isNaN(terRaw) ? terRaw : undefined,
    });
    e.currentTarget.reset();
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('addEtf.title')}</h2>
      {targets.length === 0 ? (
        <NoTargetNotice
          message={t('addEtf.noTarget')}
          links={[
            { to: '/ajouter/pea', label: t('add.tiles.pea.title') },
            { to: '/ajouter/cto', label: t('add.tiles.cto.title') },
            { to: '/ajouter/av', label: t('add.tiles.av.title') },
          ]}
        />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <TargetAccountField
            id="e-account"
            accounts={targets}
            value={acctId}
            onChange={setAccountId}
          />
          <TextField id="e-isin" name="isin" label="ISIN" placeholder="LU1681043599" required />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="e-qty"
              name="quantity"
              type="number"
              step="0.0001"
              label={t('addEtf.quantity')}
              placeholder="10"
              required
            />
            <TextField
              id="e-cost"
              name="cost"
              type="number"
              step="0.01"
              label={t('addEtf.costBasis')}
              placeholder="6000"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              id="e-fees"
              name="fees"
              type="number"
              step="0.01"
              label={t('addEtf.fees')}
              placeholder="0.00"
            />
            <TextField
              id="e-ter"
              name="ter"
              type="number"
              step="0.01"
              label={t('addEtf.ter')}
              placeholder="0.20"
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-negative">
              {error}
            </p>
          )}
          {added && !error && (
            <p role="status" className="text-sm text-brand">
              {t('addLine.added', { name: added })}
            </p>
          )}
          <Button type="submit" disabled={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? t('addEtf.submitting') : t('addEtf.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}

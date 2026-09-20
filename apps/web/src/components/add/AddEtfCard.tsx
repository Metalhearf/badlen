import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { parseDateInput } from '../../lib/date';
import { decimalInput, optionalDecimalInput } from '../../lib/decimal';
import type { AccountRow } from '../../lib/accounts';
import { Button, Card, DateField, PendingRows, TextField } from '../ui';
import { NoTargetNotice, TargetAccountField } from './targetAccount';

const INVESTMENT_TYPES = ['cto', 'pea', 'av'];

export function AddEtfCard({
  accounts,
  onDone,
  presetAccountId,
}: {
  /** Undefined while the account list is still on the wire, never an empty one. */
  accounts: AccountRow[] | undefined;
  onDone: () => void;
  presetAccountId?: string;
}) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  // The box hands back both the day it read and the text it read it from: an empty box
  // is the reader saying no entry date, a half-typed one is them still typing, and the
  // day is the empty string for both.
  const [entry, setEntry] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(presetAccountId ?? '');
  const targets = (accounts ?? []).filter((a) => INVESTMENT_TYPES.includes(a.type) && !a.archived);

  const mut = useMutation({
    mutationFn: (body: {
      accountId: string;
      isin: string;
      quantity?: string;
      costBasis?: string;
      feesTotal?: string;
      ter?: string;
      entryDate?: string;
    }) =>
      api.post(`/accounts/${body.accountId}/holdings`, {
        isin: body.isin,
        quantity: body.quantity,
        costBasis: body.costBasis,
        feesTotal: body.feesTotal,
        ter: body.ter,
        entryDate: body.entryDate,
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
    // Left blank, the key is simply not sent and the rebuilt history of the line
    // begins the day it is created. A date that is not one is refused here rather
    // than sent, so a typo answers next to the field.
    const typed = entry.trim();
    const entryDate = typed === '' ? undefined : parseDateInput(typed);
    if (typed !== '' && entryDate === undefined) {
      setError(t('addEtf.badEntryDate'));
      return;
    }
    mut.mutate({
      accountId: acctId,
      isin: String(f.get('isin')).trim().toUpperCase(),
      quantity: decimalInput(String(f.get('quantity') ?? '')),
      costBasis: optionalDecimalInput(String(f.get('cost') ?? '')),
      feesTotal: optionalDecimalInput(String(f.get('fees') ?? '')),
      ter: decimalInput(String(f.get('ter') ?? '')),
      entryDate,
    });
    e.currentTarget.reset();
    // `reset()` empties the boxes the form owns; the date box holds its own text.
    setEntry('');
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('addEtf.title')}</h2>
      {accounts == null ? (
        /* Not "you have no account that can hold this" before the list of accounts has
          arrived: that notice sends the reader off to create a container they may well
          already own. It waits for the answer, and the answer is what tells the two
          apart. */
        <PendingRows label={t('addLine.loadingAccounts')} rows={4} />
      ) : targets.length === 0 ? (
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
          <TextField id="e-isin" name="isin" label="ISIN" placeholder="ZZ0000123453" required />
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
          {/* Optional, and last: it changes nothing about today's value, only where
              the rebuilt history of this line is allowed to begin. */}
          <DateField
            id="e-entry"
            label={t('addEtf.entryDate')}
            value={parseDateInput(entry) ?? ''}
            onChange={(_iso, typed) => setEntry(typed)}
          />
          <p className="text-xs text-ink-faint">{t('addEtf.entryDateHint')}</p>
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

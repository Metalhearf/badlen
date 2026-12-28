import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { parseDateInput } from '../../lib/date';
import { decimalInput, optionalDecimalInput } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';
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
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  // A target or nothing, since a link's `account=` becomes a path segment of the write; and
  // only a lone account goes without saying: the first of several is a guess.
  const acctId = targets.some((a) => a.id === accountId)
    ? accountId
    : targets.length === 1
      ? targets[0]!.id
      : '';
  const [accountError, setAccountError] = useState<string | null>(null);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!acctId) {
      setAccountError(t('common:field.notChosen', { field: t('addLine.targetAccount') }));
      return;
    }
    const form = e.currentTarget;
    const f = new FormData(form);
    // Left blank, the key is simply not sent and the rebuilt history of the line
    // begins the day it is created. A date that is not one is refused here rather
    // than sent, so a typo answers next to the field.
    const typed = entry.trim();
    const entryDate = typed === '' ? undefined : parseDateInput(typed);
    if (typed !== '' && entryDate === undefined) {
      setError(t('addEtf.badEntryDate'));
      return;
    }
    mut.mutate(
      {
        accountId: acctId,
        isin: String(f.get('isin')).trim().toUpperCase(),
        quantity: decimalInput(String(f.get('quantity') ?? ''), activeLocale()),
        costBasis: optionalDecimalInput(String(f.get('cost') ?? ''), activeLocale()),
        feesTotal: optionalDecimalInput(String(f.get('fees') ?? ''), activeLocale()),
        ter: decimalInput(String(f.get('ter') ?? ''), activeLocale()),
        entryDate,
      },
      {
        // Emptied on success only: a refusal leaves everything typed for the reader to correct.
        // `reset()` empties the boxes the form owns; the date box holds its own text.
        onSuccess: () => {
          form.reset();
          setEntry('');
        },
      },
    );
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
            onChange={(id) => {
              setAccountId(id);
              setAccountError(null);
            }}
            error={accountError}
          />
          <TextField
            id="e-isin"
            name="isin"
            label="ISIN"
            placeholder="ZZ0000123453"
            required
            spellCheck={false}
            autoComplete="off"
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              id="e-qty"
              name="quantity"
              inputMode="decimal"
              label={t('addEtf.quantity')}
              placeholder={t('addEtf.quantityPlaceholder')}
              required
            />
            <TextField
              id="e-cost"
              name="cost"
              inputMode="decimal"
              label={t('addEtf.costBasis')}
              placeholder={t('addEtf.costBasisPlaceholder')}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              id="e-fees"
              name="fees"
              inputMode="decimal"
              label={t('addEtf.fees')}
              placeholder={t('addEtf.feesPlaceholder')}
            />
            <TextField
              id="e-ter"
              name="ter"
              inputMode="decimal"
              label={t('addEtf.ter')}
              placeholder={t('addEtf.terPlaceholder')}
            />
          </div>
          {/* Optional, and last: it changes nothing about today's value, only where
              the rebuilt history of this line is allowed to begin. */}
          <DateField
            id="e-entry"
            label={t('addEtf.entryDate')}
            info={t('addEtf.entryDateHint')}
            value={parseDateInput(entry) ?? ''}
            onChange={(_iso, typed) => setEntry(typed)}
          />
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
          <Button type="submit" busy={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? t('addEtf.submitting') : t('addEtf.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}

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

/** Add a coin line (ticker + quantity) inside an existing crypto container.
 * The wallet is the account; the coins are its lines, like funds in a PEA. */
export function AddCryptoCard({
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
  const targets = (accounts ?? []).filter((a) => a.type === 'crypto_wallet' && !a.archived);
  // A target or nothing, since a link's `account=` becomes a path segment of the write; and
  // only a lone account goes without saying: the first of several is a guess.
  const acctId = targets.some((a) => a.id === accountId)
    ? accountId
    : targets.length === 1
      ? targets[0]!.id
      : '';
  const [accountError, setAccountError] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (body: {
      symbol: string;
      quantity?: string;
      costBasis?: string;
      entryDate?: string;
    }) =>
      api.post(`/accounts/${acctId}/crypto-holding`, {
        symbol: body.symbol,
        quantity: body.quantity,
        costBasis: body.costBasis,
        entryDate: body.entryDate,
      }),
    onSuccess: (_res, body) => {
      setError(null);
      setAdded(body.symbol.toUpperCase());
      onDone();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!acctId) {
      setAccountError(t('common:field.notChosen', { field: t('addLine.targetAccount') }));
      return;
    }
    const form = e.currentTarget;
    const f = new FormData(form);
    // Same rule as the fund form: blank sends nothing and the rebuilt history of the
    // line begins the day it is created; a date that is not one is refused here.
    const typed = entry.trim();
    const entryDate = typed === '' ? undefined : parseDateInput(typed);
    if (typed !== '' && entryDate === undefined) {
      setError(t('addCrypto.badEntryDate'));
      return;
    }
    mut.mutate(
      {
        symbol: String(f.get('symbol')).trim(),
        quantity: decimalInput(String(f.get('quantity') ?? ''), activeLocale()),
        costBasis: optionalDecimalInput(String(f.get('cost') ?? ''), activeLocale()),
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
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('addCrypto.title')}</h2>
      {accounts == null ? (
        /* Not "you have no account that can hold this" before the list of accounts has
          arrived: that notice sends the reader off to create a container they may well
          already own. It waits for the answer, and the answer is what tells the two
          apart. */
        <PendingRows label={t('addLine.loadingAccounts')} rows={4} />
      ) : targets.length === 0 ? (
        <NoTargetNotice
          message={t('addCrypto.noTarget')}
          links={[{ to: '/ajouter/crypto-wallet', label: t('add.tiles.cryptoWallet.title') }]}
        />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <TargetAccountField
            id="c-account"
            accounts={targets}
            value={acctId}
            onChange={(id) => {
              setAccountId(id);
              setAccountError(null);
            }}
            error={accountError}
          />
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
            <TextField
              id="c-symbol"
              name="symbol"
              label={t('addCrypto.symbol')}
              placeholder="BTC, ETH, SOL, ADA…"
              required
              spellCheck={false}
              autoComplete="off"
            />
            <TextField
              id="c-qty"
              name="quantity"
              inputMode="decimal"
              label={t('addCrypto.quantity')}
              placeholder={t('addCrypto.quantityPlaceholder')}
              required
            />
            <TextField
              id="c-cost"
              name="cost"
              inputMode="decimal"
              label={t('addCrypto.costBasis')}
              placeholder={t('addCrypto.costBasisPlaceholder')}
            />
          </div>
          <DateField
            id="c-entry"
            label={t('addCrypto.entryDate')}
            info={t('addCrypto.entryDateHint')}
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
          <p className="text-xs text-ink-faint">{t('addCrypto.tickerHint')}</p>
          <Button type="submit" busy={mut.isPending} className="mt-1 self-start">
            {mut.isPending ? t('addCrypto.submitting') : t('addCrypto.submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}

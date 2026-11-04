import { useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { spellDate } from '../lib/date';
import { activeLocale, formatEur } from '../lib/format';
import { dateLocale } from '../lib/preferences';
import { MoneyText } from '../lib/privacy';
import type { AccountRow } from '../lib/accounts';
import { Button, Card, Loading, Refusal, SectionTitle, Select, TextField } from './ui';
import { IconClose } from './icons';

interface Bank {
  name: string;
  country: string;
}

interface BankSyncStatus {
  enabled: boolean;
  accounts: {
    id: string;
    linked: boolean;
    bank: Bank | null;
    validUntil: string | null;
    choices: { uid: string; name: string | null }[];
    lastRead: string | null;
    reconnect: boolean;
    gap: { bank: string; difference: string; since: string; lasting: boolean } | null;
  }[];
}

const WARN_MS = 14 * 86_400_000;
// The countries the reading service covers.
const COUNTRIES =
  'AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK'.split(
    ' ',
  );
const OUTCOMES = ['reliee', 'refusee', 'plusieurs', 'aucun', 'echec'];

const refusal = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Undefined until known; the screens draw nothing until it says enabled. */
export function useBankSync() {
  return useQuery({
    queryKey: qk.bankSync(),
    queryFn: () => api.get<BankSyncStatus>('/bank-sync'),
  }).data;
}

/** Sends the browser to the bank's own page. */
function useBankAuth() {
  return useMutation({
    mutationFn: ({ accountId, bank }: { accountId: string; bank: Bank }) =>
      api.post<{ url: string }>(`/bank-sync/${accountId}/auth`, bank),
    onSuccess: ({ url }) => {
      if (/^https:\/\//.test(url)) window.location.assign(url);
    },
  });
}

const notice =
  'mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3';
const noticeButton =
  'shrink-0 rounded-[var(--radius-sm)] border px-3 py-1.5 text-sm text-ink hover:bg-surface pointer-coarse:min-h-9';

/**
 * Above every page: what the bank answered (`?banque=`, set by the return route), and the
 * consent's end once it is two weeks away.
 */
export function BankNotices() {
  const { t } = useTranslation();
  const status = useBankSync();
  const auth = useBankAuth();
  const [params, setParams] = useSearchParams();
  const outcome = params.get('banque');
  if (!status?.enabled) return null;
  const dismiss = () =>
    setParams(
      (p) => {
        p.delete('banque');
        return p;
      },
      { replace: true },
    );

  const withdrawn = status.accounts.find((a) => a.linked && a.reconnect);
  const ending =
    withdrawn ??
    status.accounts
      .filter((a) => a.linked && a.validUntil && Date.parse(a.validUntil) - Date.now() < WARN_MS)
      .sort((a, b) => a.validUntil!.localeCompare(b.validUntil!))[0];
  const ended = ending && (ending.reconnect || Date.parse(ending.validUntil!) <= Date.now());

  return (
    <>
      {outcome && OUTCOMES.includes(outcome) && (
        <div role="status" className={notice}>
          {outcome === 'plusieurs' ? (
            <BankChoice status={status} onDone={dismiss} />
          ) : (
            <p className="min-w-0 flex-1 text-sm text-ink">{t(`bankSync.outcome.${outcome}`)}</p>
          )}
          <button
            type="button"
            onClick={dismiss}
            aria-label={t('bankSync.dismiss')}
            className="shrink-0 self-start rounded-[var(--radius-sm)] p-1 text-ink-faint hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <IconClose width={16} height={16} aria-hidden />
          </button>
        </div>
      )}
      {ending && (
        <div role="status" className={notice}>
          <p className="min-w-0 flex-1 text-sm text-ink">
            <span className="font-medium">
              {t(ended ? 'bankSync.endedTitle' : 'bankSync.endingTitle')}
            </span>{' '}
            <span className="text-ink-soft">
              {t(
                withdrawn
                  ? 'bankSync.withdrawnBody'
                  : ended
                    ? 'bankSync.endedBody'
                    : 'bankSync.endingBody',
                {
                  bank: ending.bank?.name ?? t('bankSync.yourBank'),
                  date: ending.validUntil ? spellDate(ending.validUntil) : '',
                },
              )}
            </span>
          </p>
          {ending.bank && (
            <button
              type="button"
              className={noticeButton}
              disabled={auth.isPending}
              onClick={() => auth.mutate({ accountId: ending.id, bank: ending.bank! })}
            >
              {t(ended ? 'bankSync.reconnect' : 'bankSync.renew')}
            </button>
          )}
          {auth.isError && (
            <Refusal className="basis-full">{refusal(auth.error, t('common:actionError'))}</Refusal>
          )}
        </div>
      )}
    </>
  );
}

/** The session offered several current accounts: the reader says which one this is. */
function BankChoice({ status, onDone }: { status: BankSyncStatus; onDone: () => void }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const name = useId();
  const pending = status.accounts.find((a) => a.choices.length);
  const [uid, setUid] = useState('');
  const link = useMutation({
    mutationFn: () => api.post(`/bank-sync/${pending!.id}/link`, { uid }),
    onSuccess: () => {
      void qc.invalidateQueries();
      onDone();
    },
  });
  if (!pending) {
    return <p className="min-w-0 flex-1 text-sm text-ink">{t('bankSync.outcome.tooLate')}</p>;
  }
  return (
    <form
      className="flex min-w-0 flex-1 flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (uid && !link.isPending) link.mutate();
      }}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm text-ink">{t('bankSync.outcome.plusieurs')}</legend>
        {pending.choices.map((c, i) => (
          <label key={c.uid} className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
            <input
              type="radio"
              name={name}
              value={c.uid}
              checked={uid === c.uid}
              onChange={() => setUid(c.uid)}
            />
            {c.name ?? t('bankSync.unnamed', { n: i + 1 })}
          </label>
        ))}
      </fieldset>
      <Button type="submit" variant="outline" busy={link.isPending} className="w-fit">
        {t('bankSync.link')}
      </Button>
      {link.isError && <Refusal>{refusal(link.error, t('common:actionError'))}</Refusal>}
    </form>
  );
}

/** On a current account's own settings: whether a bank reads it, and the way to connect it. */
export function BankLinkCard({ account }: { account: AccountRow }) {
  const { t } = useTranslation();
  const status = useBankSync();
  const auth = useBankAuth();
  const qc = useQueryClient();
  const sync = useMutation({
    mutationFn: () => api.post<{ imported: number }>(`/bank-sync/${account.id}/sync`),
    onSettled: () => qc.invalidateQueries(),
  });
  const [picking, setPicking] = useState(false);
  const { data: creds } = useQuery({
    queryKey: qk.credentials(),
    queryFn: () => api.get<{ provider: string; readable: boolean }[]>('/credentials'),
    enabled: status?.enabled === true,
  });
  if (!status?.enabled) return null;
  const link = status.accounts.find((a) => a.id === account.id && a.linked);
  if (account.type !== 'checking' && !link) return null;
  const hasKey = creds?.some((c) => c.provider === 'enablebanking' && c.readable);
  const ended =
    link?.reconnect || (link?.validUntil != null && Date.parse(link.validUntil) <= Date.now());
  const connect = () => {
    if (link?.bank) auth.mutate({ accountId: account.id, bank: link.bank });
    else setPicking(true);
  };
  const words = {
    bank: link?.bank?.name ?? t('bankSync.yourBank'),
    date: link?.validUntil ? spellDate(link.validUntil) : '',
  };

  return (
    <Card>
      <SectionTitle title={t('bankSync.title')} info={t('bankSync.hint')} size="sm" />
      <p className="mt-2 text-sm text-ink-soft">
        {!link
          ? t('bankSync.notLinked')
          : link.reconnect
            ? t('bankSync.withdrawnBody', words)
            : ended
              ? t('bankSync.endedBody', words)
              : link.validUntil
                ? t('bankSync.linkedUntil', words)
                : t('bankSync.linked', words)}
        {link?.lastRead && !ended && (
          <>
            {' '}
            {t('bankSync.lastRead', {
              date: new Date(link.lastRead).toLocaleString(dateLocale(), {
                dateStyle: 'long',
                timeStyle: 'short',
              }),
            })}
          </>
        )}
      </p>
      {link?.gap && !ended && (
        <p className="mt-2 text-sm text-ink-soft">
          <MoneyText>
            {t(link.gap.lasting ? 'bankSync.gapLasting' : 'bankSync.gap', {
              bank: formatEur(Number(link.gap.bank)),
              difference: formatEur(Number(link.gap.difference)),
              date: spellDate(link.gap.since),
            })}
          </MoneyText>
        </p>
      )}
      {creds && !hasKey ? (
        <p className="mt-3 text-sm text-ink-soft">
          {t('bankSync.needKey')}{' '}
          <Link
            to="/reglages/acces"
            className="text-brand underline-offset-2 hover:underline pointer-coarse:min-h-9"
          >
            {t('bankSync.needKeyLink')}
          </Link>
        </p>
      ) : picking ? (
        <BankPicker accountId={account.id} onCancel={() => setPicking(false)} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {link && !ended && (
            <Button variant="outline" busy={sync.isPending} onClick={() => sync.mutate()}>
              {t('bankSync.sync')}
            </Button>
          )}
          <Button
            variant={link && !ended ? 'ghost' : 'outline'}
            busy={auth.isPending}
            onClick={connect}
          >
            {link ? t('bankSync.reconnect') : t('bankSync.connect')}
          </Button>
          {link?.bank && (
            <Button variant="ghost" onClick={() => setPicking(true)}>
              {t('bankSync.otherBank')}
            </Button>
          )}
        </div>
      )}
      {sync.isSuccess && (
        <p role="status" className="mt-2 text-sm text-ink-soft">
          {sync.data.imported
            ? t('bankSync.synced', { count: sync.data.imported })
            : t('bankSync.syncedNone')}
        </p>
      )}
      {(auth.isError || sync.isError) && (
        <Refusal className="mt-2">
          {refusal(auth.error ?? sync.error, t('common:actionError'))}
        </Refusal>
      )}
    </Card>
  );
}

function BankPicker({ accountId, onCancel }: { accountId: string; onCancel: () => void }) {
  const { t } = useTranslation();
  const auth = useBankAuth();
  const [country, setCountry] = useState('FR');
  const [query, setQuery] = useState('');
  const banks = useQuery({
    queryKey: qk.bankSync('banks', country),
    queryFn: () => api.get<string[]>(`/bank-sync/banks?country=${country}`),
    staleTime: Infinity,
  });
  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([activeLocale()], { type: 'region' });
    return COUNTRIES.map((c) => ({ value: c, label: names.of(c) ?? c })).sort((a, b) =>
      a.label.localeCompare(b.label, activeLocale()),
    );
  }, []);
  const needle = query.trim().toLocaleLowerCase();
  const shown = (banks.data ?? []).filter((n) => n.toLocaleLowerCase().includes(needle));

  return (
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-56">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('bankSync.country')}
          </span>
          <Select
            value={country}
            onChange={setCountry}
            options={countries}
            ariaLabel={t('bankSync.country')}
            fullWidth
          />
        </div>
        <div className="min-w-0 flex-1 basis-48">
          <TextField
            id={`bank-search-${accountId}`}
            label={t('bankSync.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>
      {banks.isPending ? (
        <Loading />
      ) : banks.isError ? (
        <Refusal>{refusal(banks.error, t('common:actionError'))}</Refusal>
      ) : (
        <ul
          aria-label={t('bankSync.banks')}
          className="max-h-64 overflow-y-auto rounded-[var(--radius-sm)] border p-1"
        >
          {shown.map((name) => (
            <li key={name}>
              <button
                type="button"
                disabled={auth.isPending}
                onClick={() => auth.mutate({ accountId, bank: { name, country } })}
                className="w-full rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-offset-[-2px] pointer-coarse:min-h-11"
              >
                {name}
              </button>
            </li>
          ))}
          {!shown.length && (
            <li className="px-3 py-2 text-sm text-ink-faint">{t('bankSync.noBank')}</li>
          )}
        </ul>
      )}
      {auth.isError && <Refusal>{refusal(auth.error, t('common:actionError'))}</Refusal>}
      <Button variant="ghost" onClick={onCancel} className="w-fit">
        {t('bankSync.cancel')}
      </Button>
    </div>
  );
}

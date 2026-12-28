import { useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../lib/api';
import { qk } from '../lib/queryKeys';
import { spellDate } from '../lib/date';
import { activeLocale } from '../lib/format';
import type { AccountRow } from '../lib/accounts';
import { Button, Card, LinkPill, Loading, Refusal, Select, TextField } from './ui';
import { failureOf, LoadError } from './LoadError';
import { IconAlert, IconCheck, IconClose, IconRefresh, IconTimer } from './icons';

interface Bank {
  name: string;
  country: string;
}

export interface BankSyncStatus {
  enabled: boolean;
  accounts: {
    id: string;
    linked: boolean;
    bank: Bank | null;
    validUntil: string | null;
    choices: { uid: string; name: string | null }[];
    lastRead: string | null;
    reconnect: boolean;
    nextRead: string | null;
    readsLeftToday: number | null;
    imported: number | null;
    failure: { at: string; reason: 'key' | 'busy' | 'unavailable' } | null;
    /** Past the authorisation's hour with the first read unfinished: only a renewal catches up. */
    historyOwed: boolean;
    gap: { bank: string; difference: string; since: string; lasting: boolean } | null;
  }[];
}

/** Where every automatic source is listed and managed. */
export const SYNCS_PATH = '/reglages/synchronisations';

export const WARN_MS = 14 * 86_400_000;
// The countries the reading service covers.
const COUNTRIES =
  'AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK'.split(
    ' ',
  );
const OUTCOMES = ['reliee', 'lecture-echouee', 'refusee', 'plusieurs', 'aucun', 'echec'];

export const refusal = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

/** The screens draw nothing until it says enabled, and a failure is not "disabled". */
export function useBankSync() {
  return useQuery({
    queryKey: qk.bankSync(),
    queryFn: () => api.get<BankSyncStatus>('/bank-sync'),
  });
}

/** Sends the browser to the bank's own page. */
export function useBankAuth() {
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
  const query = useBankSync();
  const status = query.data;
  const failure = failureOf(query);
  const auth = useBankAuth();
  const [params, setParams] = useSearchParams();
  const outcome = params.get('banque');
  // The bank's answer stays in the address until the status that reads it arrives.
  if (failure && outcome && OUTCOMES.includes(outcome))
    return (
      <div role="alert" className={notice}>
        <p className="min-w-0 flex-1 text-sm text-ink">{t('bankSync.outcomeUnread')}</p>
        <button
          type="button"
          onClick={failure.retrying ? undefined : failure.onRetry}
          aria-disabled={failure.retrying || undefined}
          className={noticeButton}
        >
          {t(failure.retrying ? 'loadError.retrying' : 'loadError.retry')}
        </button>
      </div>
    );
  if (!status?.enabled) return null;
  const answer = (next: string | null) =>
    setParams(
      (p) => {
        if (next) p.set('banque', next);
        else p.delete('banque');
        return p;
      },
      { replace: true },
    );
  const dismiss = () => answer(null);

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
            <BankChoice
              status={status}
              onDone={(read) => answer(read ? null : 'lecture-echouee')}
            />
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
              aria-disabled={auth.isPending || undefined}
              onClick={() =>
                !auth.isPending && auth.mutate({ accountId: ending.id, bank: ending.bank! })
              }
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
export function BankChoice({
  status,
  onDone,
}: {
  status: BankSyncStatus;
  onDone: (read: boolean) => void;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const name = useId();
  const pending = status.accounts.find((a) => a.choices.length);
  const [uid, setUid] = useState('');
  const link = useMutation({
    mutationFn: () => api.post<{ read: boolean }>(`/bank-sync/${pending!.id}/link`, { uid }),
    onSuccess: ({ read }) => {
      void qc.invalidateQueries();
      onDone(read);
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

export type BankLink = BankSyncStatus['accounts'][number];
export type BankState = 'ok' | 'waiting' | 'gap' | 'ending' | 'ended' | 'failed' | 'choosing';

/** One word for where a link stands, the most urgent first. */
export function bankState(link: BankLink): BankState {
  if (!link.linked) return 'choosing';
  if (link.reconnect || (link.validUntil && Date.parse(link.validUntil) <= Date.now()))
    return 'ended';
  if (link.failure) return 'failed';
  if (link.validUntil && Date.parse(link.validUntil) - Date.now() < WARN_MS) return 'ending';
  if (link.gap) return link.gap.lasting ? 'gap' : 'waiting';
  return 'ok';
}

const STATE_MARK: Record<BankState, [typeof IconCheck, string]> = {
  ok: [IconCheck, 'text-positive'],
  waiting: [IconTimer, 'text-ink-soft'],
  gap: [IconAlert, 'text-gold'],
  ending: [IconTimer, 'text-gold'],
  ended: [IconAlert, 'text-negative'],
  failed: [IconAlert, 'text-negative'],
  choosing: [IconTimer, 'text-ink-soft'],
};

export function SyncState({ state }: { state: BankState | 'onDemand' }) {
  const { t } = useTranslation();
  const [Icon, ink] = state === 'onDemand' ? [IconRefresh, 'text-ink-faint'] : STATE_MARK[state];
  return (
    <span className="inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)]">
      <Icon width={13} height={13} className={ink} aria-hidden />
      {t(`syncs.state.${state}`)}
    </span>
  );
}

/** On a current account's own settings: whether a bank reads it, and where that is managed. */
export function BankLinkCard({ account }: { account: AccountRow }) {
  const { t } = useTranslation();
  const query = useBankSync();
  const status = query.data;
  const failure = failureOf(query);
  if (failure && account.type === 'checking') return <LoadError {...failure} />;
  if (!status?.enabled) return null;
  const link = status.accounts.find((a) => a.id === account.id && a.linked);
  if (account.type !== 'checking' && !link) return null;
  return (
    <Card>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-soft">
        {link ? (
          <>
            <span className="text-ink">
              {t('bankSync.linked', { bank: link.bank?.name ?? t('bankSync.yourBank') })}
            </span>
            <SyncState state={bankState(link)} />
          </>
        ) : (
          t('bankSync.notLinked')
        )}
        <LinkPill to={SYNCS_PATH}>{t(link ? 'syncs.manage' : 'syncs.connectThere')}</LinkPill>
      </p>
    </Card>
  );
}

export function BankPicker({ accountId, onCancel }: { accountId: string; onCancel: () => void }) {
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
                aria-disabled={auth.isPending || undefined}
                onClick={() =>
                  !auth.isPending && auth.mutate({ accountId, bank: { name, country } })
                }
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

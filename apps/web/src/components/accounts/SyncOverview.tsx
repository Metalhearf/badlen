import { useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { accountCategoryOf } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { spellDate } from '../../lib/date';
import { formatEur } from '../../lib/format';
import { dateLocale } from '../../lib/preferences';
import { MoneyText } from '../../lib/privacy';
import type { AccountRow } from '../../lib/accounts';
import { STATIC_DEMO } from '../../demo/staticDemo';
import { Button, Card, Refusal, SectionTitle, Select } from '../ui';
import { IconCoins, IconLandmark } from '../icons';
import { ConfirmDeleteDialog } from '../ConfirmDeleteDialog';
import {
  BankChoice,
  BankPicker,
  bankState,
  refusal,
  SyncState,
  useBankAuth,
  useBankSync,
  type BankLink,
} from '../BankSync';

type BankStatus = NonNullable<ReturnType<typeof useBankSync>>;

const DAY = 86_400_000;
const when = (iso: string) =>
  new Date(iso).toLocaleString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const accountPath = (a: AccountRow) => `/${accountCategoryOf(a)}/compte/${a.id}`;
const rowClass = 'flex flex-col gap-2 py-4 first:pt-0 last:pb-0';

/**
 * Every source that keeps an account up to date by itself, and where each one stands:
 * the bank connections, then the wallets read off a chain.
 */
export function SyncOverview({
  accounts,
  bank,
}: {
  accounts: AccountRow[];
  bank: BankStatus | undefined;
}) {
  const { t } = useTranslation();
  const wallets = accounts.filter((a) => a.chain && !a.archived);
  return (
    <div className="flex flex-col gap-8">
      <p className="measure-line text-sm text-ink-soft">{t('syncs.intro')}</p>
      {bank?.enabled && <BankSection accounts={accounts} bank={bank} />}
      {wallets.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionTitle title={t('syncs.wallets')} info={t('syncs.walletsHint')} />
          <Card>
            <ul className="divide-y divide-line">
              {wallets.map((w) => (
                <WalletRow key={w.id} wallet={w} />
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

function BankSection({ accounts, bank }: { accounts: AccountRow[]; bank: BankStatus }) {
  const { t } = useTranslation();
  const [connecting, setConnecting] = useState(false);
  const { data: creds } = useQuery({
    queryKey: qk.credentials(),
    queryFn: () => api.get<{ provider: string; readable: boolean }[]>('/credentials'),
  });
  const hasKey = creds?.some((c) => c.provider === 'enablebanking' && c.readable);
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const shown = bank.accounts.filter((l) => byId.has(l.id) && (l.linked || l.choices.length));
  // One authorisation reads every account it opened, and they share its bank and its end.
  const groups = new Map<string, BankLink[]>();
  for (const l of shown) {
    const key = `${l.bank?.name}|${l.bank?.country}|${l.validUntil}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const connections = [...groups.values()];
  const free = accounts.filter(
    (a) => a.type === 'checking' && !a.archived && !shown.some((l) => l.id === a.id && l.linked),
  );

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionTitle title={t('syncs.banks')} info={t('bankSync.hint')} />
        {hasKey && free.length > 0 && !connecting && (
          <Button variant="outline" onClick={() => setConnecting(true)}>
            {t('syncs.connect')}
          </Button>
        )}
      </div>
      {creds && (
        <p className="text-sm text-ink-soft">
          {t(hasKey ? 'syncs.keyStored' : 'bankSync.needKey')}{' '}
          <Link
            to="/reglages/acces"
            className="text-brand underline-offset-2 hover:underline pointer-coarse:min-h-9"
          >
            {t(hasKey ? 'syncs.keyManage' : 'bankSync.needKeyLink')}
          </Link>
        </p>
      )}
      {connecting && <ConnectPanel free={free} onCancel={() => setConnecting(false)} />}
      {connections.map((links) => (
        <ConnectionCard
          key={links[0]!.id}
          links={links}
          accounts={byId}
          status={bank}
          canConnect={!!hasKey}
        />
      ))}
      {!connections.length && !connecting && (
        <Card>
          <p className="text-sm text-ink-soft">
            {t(free.length ? 'syncs.noLink' : 'syncs.noCurrent')}
          </p>
        </Card>
      )}
    </section>
  );
}

/** Which current account to link, then its bank. */
function ConnectPanel({ free, onCancel }: { free: AccountRow[]; onCancel: () => void }) {
  const { t } = useTranslation();
  const [id, setId] = useState(free[0]!.id);
  return (
    <Card>
      <SectionTitle title={t('syncs.connect')} size="sm" />
      {free.length > 1 && (
        <div className="mt-3 w-full sm:w-72">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('syncs.whichAccount')}
          </span>
          <Select
            value={id}
            onChange={setId}
            options={free.map((a) => ({ value: a.id, label: a.name }))}
            ariaLabel={t('syncs.whichAccount')}
            fullWidth
          />
        </div>
      )}
      {free.length === 1 && <p className="mt-2 text-sm text-ink">{free[0]!.name}</p>}
      <BankPicker key={id} accountId={id} onCancel={onCancel} />
    </Card>
  );
}

function ConnectionCard({
  links,
  accounts,
  status,
  canConnect,
}: {
  links: BankLink[];
  accounts: Map<string, AccountRow>;
  status: BankStatus;
  canConnect: boolean;
}) {
  const { t } = useTranslation();
  const auth = useBankAuth();
  const first = links[0]!;
  const until = first.validUntil;
  const left = until ? Math.ceil((Date.parse(until) - Date.now()) / DAY) : null;
  const ended = links.some((l) => bankState(l) === 'ended');
  const soon = !ended && left !== null && left <= 14;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <IconLandmark width={18} height={18} className="mt-0.5 shrink-0 text-ink-faint" />
          <div className="min-w-0">
            <h3 className="font-medium text-ink">{first.bank?.name ?? t('bankSync.yourBank')}</h3>
            {first.reconnect ? (
              <p className="text-sm text-ink-soft">{t('syncs.consentWithdrawn')}</p>
            ) : (
              until && (
                <p className="text-sm text-ink-soft">
                  {t(left! > 0 ? 'syncs.consent' : 'syncs.consentEnded', {
                    date: spellDate(until),
                  })}
                  {left! > 0 && (
                    <>
                      {' · '}
                      <span className={soon ? 'text-gold' : undefined}>
                        {t('syncs.daysLeft', { count: left! })}
                      </span>
                    </>
                  )}
                </p>
              )
            )}
          </div>
        </div>
        {first.bank && canConnect && (
          <Button
            variant={ended || soon ? 'outline' : 'ghost'}
            busy={auth.isPending}
            onClick={() => auth.mutate({ accountId: first.id, bank: first.bank! })}
          >
            {t(ended ? 'bankSync.reconnect' : 'syncs.renew')}
          </Button>
        )}
      </div>
      {auth.isError && (
        <Refusal className="mt-2">{refusal(auth.error, t('common:actionError'))}</Refusal>
      )}
      <ul className="mt-4 divide-y divide-line border-t border-line pt-4">
        {links.map((l) => (
          <BankRow key={l.id} link={l} account={accounts.get(l.id)!} status={status} />
        ))}
      </ul>
    </Card>
  );
}

function BankRow({
  link,
  account,
  status,
}: {
  link: BankLink;
  account: AccountRow;
  status: BankStatus;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const state = bankState(link);
  const sync = useMutation({
    mutationFn: () => api.post<{ imported: number }>(`/bank-sync/${account.id}/sync`),
    onSettled: () => qc.invalidateQueries(),
  });
  const drop = useMutation({
    mutationFn: () => api.del(`/bank-sync/${account.id}`),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries();
    },
  });

  return (
    <li className={rowClass}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <Link
          to={accountPath(account)}
          className="min-w-0 truncate font-medium text-ink hover:underline"
        >
          {account.name}
        </Link>
        <SyncState state={state} />
      </div>
      {link.linked && (
        <p className="text-sm text-ink-soft">
          {link.lastRead
            ? t('syncs.lastRead', { date: when(link.lastRead) })
            : t('syncs.neverRead')}
          {link.nextRead && ` · ${t('syncs.nextRead', { date: when(link.nextRead) })}`}
        </p>
      )}
      {state === 'failed' && (
        <p className="text-sm text-ink-soft">
          {t('syncs.failedOn', { date: when(link.failure!.at) })}{' '}
          {t(`syncs.failure.${link.failure!.reason}`)}
        </p>
      )}
      {link.gap && state !== 'ended' && (
        <p className="text-sm text-ink-soft">
          <MoneyText>
            {t(link.gap.lasting ? 'bankSync.gapLasting' : 'bankSync.gap', {
              bank: formatEur(Number(link.gap.bank)),
              difference: formatEur(Number(link.gap.difference)),
              date: spellDate(link.gap.since),
            })}
          </MoneyText>
        </p>
      )}
      {link.choices.length > 0 && (
        <div className="flex">
          <BankChoice status={status} onDone={() => undefined} />
        </div>
      )}
      {link.linked && (
        <div className="flex flex-wrap gap-2">
          {state !== 'ended' && (
            <Button variant="outline" busy={sync.isPending} onClick={() => sync.mutate()}>
              {t('bankSync.sync')}
            </Button>
          )}
          <Button variant="ghost" onClick={() => setConfirming(true)}>
            {t('syncs.disconnect')}
          </Button>
        </div>
      )}
      {sync.isSuccess && (
        <p role="status" className="text-sm text-ink-soft">
          {sync.data.imported
            ? t('bankSync.synced', { count: sync.data.imported })
            : t('bankSync.syncedNone')}
        </p>
      )}
      {sync.isError && <Refusal>{refusal(sync.error, t('common:actionError'))}</Refusal>}
      {confirming && (
        <ConfirmDeleteDialog
          title={t('syncs.disconnectTitle')}
          name={account.name}
          bodySuffix={t('syncs.disconnectBody')}
          confirmLabel={t('syncs.disconnect')}
          pendingLabel={t('syncs.disconnecting')}
          error={drop.isError ? refusal(drop.error, t('common:actionError')) : null}
          pending={drop.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={() => drop.mutate()}
        />
      )}
    </li>
  );
}

/** Nothing records a wallet's reads: it is read when asked, and its prices date its value. */
function WalletRow({ wallet }: { wallet: AccountRow }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const sync = useMutation({
    mutationFn: () => api.post(`/accounts/${wallet.id}/sync`),
    onSettled: () => qc.invalidateQueries(),
  });
  return (
    <li className={rowClass}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 items-center gap-3">
          <IconCoins width={18} height={18} className="shrink-0 text-ink-faint" />
          <Link
            to={accountPath(wallet)}
            className="min-w-0 truncate font-medium text-ink hover:underline"
          >
            {wallet.name}
          </Link>
          <span className="text-sm text-ink-soft">
            {wallet.chain === 'BTC' ? 'Bitcoin' : 'Ethereum'}
          </span>
        </div>
        <SyncState state="onDemand" />
      </div>
      {wallet.priceAsOf && (
        <p className="text-sm text-ink-soft">
          {t('syncs.priceAsOf', { date: spellDate(wallet.priceAsOf) })}
        </p>
      )}
      {!STATIC_DEMO && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" busy={sync.isPending} onClick={() => sync.mutate()}>
            {t('bankSync.sync')}
          </Button>
        </div>
      )}
      {sync.isSuccess && (
        <p role="status" className="text-sm text-ink-soft">
          {t('syncs.walletRead')}
        </p>
      )}
      {sync.isError && <Refusal>{refusal(sync.error, t('common:actionError'))}</Refusal>}
    </li>
  );
}

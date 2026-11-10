import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { accountCategoryOf } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { spellDate } from '../../lib/date';
import { formatEur } from '../../lib/format';
import { dateLocale } from '../../lib/preferences';
import { MoneyText } from '../../lib/privacy';
import type { AccountRow } from '../../lib/accounts';
import { STATIC_DEMO } from '../../demo/staticDemo';
import {
  Button,
  Card,
  LinkPill,
  Loading,
  Refusal,
  SectionTitle,
  Select,
} from '../../components/ui';
import { RowIconButton } from '../../components/RowIconButton';
import {
  IconCalendarSync,
  IconCoins,
  IconLandmark,
  IconRefresh,
  IconUnlink,
} from '../../components/icons';
import { ConfirmDeleteDialog } from '../../components/ConfirmDeleteDialog';
import { failureOf, LoadError } from '../../components/LoadError';
import {
  BankChoice,
  BankPicker,
  bankState,
  refusal,
  SyncState,
  useBankAuth,
  useBankSync,
  type BankSyncStatus,
  type BankLink,
} from '../../components/BankSync';
import { CredentialCard, type CredentialInfo } from './CredentialCard';

const DAY = 86_400_000;
const when = (iso: string) =>
  new Date(iso).toLocaleString(dateLocale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const accountPath = (a: AccountRow) => `/${accountCategoryOf(a)}/compte/${a.id}`;
const rowClass = 'flex flex-col gap-3 py-4 first:pt-0 last:pb-0';

/**
 * Every source that keeps an account up to date by itself, where each one stands, and the
 * keys Badlen reads them with: the bank connections, then the wallets read off a chain.
 */
export function SyncsTab() {
  const { t } = useTranslation();
  const bankQuery = useBankSync();
  const bank = bankQuery.data;
  const bankFailure = failureOf(bankQuery);
  const accountsQuery = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const accounts = accountsQuery.data;
  const { data: creds } = useQuery({
    queryKey: qk.credentials(),
    queryFn: () => api.get<CredentialInfo[]>('/credentials'),
  });
  const failure = failureOf(accountsQuery);
  if (failure) return <LoadError {...failure} />;
  if (!accounts) return <Loading />;
  return (
    <div className="flex flex-col gap-8">
      <div>
        {/* A phone already says it in its h1. */}
        <SectionTitle title={t('settings:tabs.syncs')} className="max-sm:hidden" />
        <p className="measure-line mt-1 text-sm text-ink-soft">{t('syncs.intro')}</p>
      </div>
      {bankFailure && <LoadError {...bankFailure} />}
      {bank?.enabled && <BankSection accounts={accounts} bank={bank} creds={creds} />}
      <WalletSection accounts={accounts} creds={creds} />
      <p className="measure-line text-xs text-ink-faint">{t('settings:providers.encryption')}</p>
    </div>
  );
}

function BankSection({
  accounts,
  bank,
  creds,
}: {
  accounts: AccountRow[];
  bank: BankSyncStatus;
  creds: CredentialInfo[] | undefined;
}) {
  const { t } = useTranslation();
  const [connecting, setConnecting] = useState(false);
  const [demo, setDemo] = useState(false);
  const key = creds?.find((c) => c.provider === 'enablebanking');
  const hasKey = !!key?.readable;
  const keyCard = <CredentialCard providerKey="enablebanking" current={key} />;
  // An archived account is read by nothing, like an archived wallet, so it is not listed.
  const byId = new Map(accounts.filter((a) => !a.archived).map((a) => [a.id, a]));
  const shown = bank.accounts.filter((l) => byId.has(l.id) && (l.linked || l.choices.length));
  // One authorisation reads every account it opened, and they share its bank and its end.
  const groups = new Map<string, BankLink[]>();
  for (const l of shown) {
    const k = `${l.bank?.name}|${l.bank?.country}|${l.validUntil}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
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
          <Button
            variant="outline"
            onClick={() => (STATIC_DEMO ? setDemo(true) : setConnecting(true))}
          >
            {t('syncs.connect')}
          </Button>
        )}
      </div>
      {demo && <DemoNote />}
      {/* The key comes first while there is none: nothing below works without it. */}
      {creds && !hasKey && keyCard}
      {connecting && <ConnectPanel free={free} onCancel={() => setConnecting(false)} />}
      {connections.map((links) => (
        <ConnectionCard
          key={links[0]!.id}
          links={links}
          accounts={byId}
          status={bank}
          canConnect={hasKey}
        />
      ))}
      {!connections.length && !connecting && (
        <Card>
          <p className="text-sm text-ink-soft">
            {t(free.length ? 'syncs.noLink' : 'syncs.noCurrent')}
          </p>
        </Card>
      )}
      {hasKey && keyCard}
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
  status: BankSyncStatus;
  canConnect: boolean;
}) {
  const { t } = useTranslation();
  const auth = useBankAuth();
  const first = links[0]!;
  const bankName = first.bank?.name ?? t('bankSync.yourBank');
  const until = first.validUntil;
  const left = until ? Math.ceil((Date.parse(until) - Date.now()) / DAY) : null;
  const ended = links.some((l) => bankState(l) === 'ended');
  const soon = !ended && left !== null && left <= 14;
  const [demo, setDemo] = useState(false);
  const renew = () =>
    STATIC_DEMO ? setDemo(true) : auth.mutate({ accountId: first.id, bank: first.bank! });

  return (
    <Card>
      <div className={clsx('flex items-start justify-between gap-3', ended && 'flex-wrap')}>
        <div className="flex min-w-0 items-start gap-3">
          <IconLandmark width={18} height={18} className="mt-0.5 shrink-0 text-ink-faint" />
          <div className="min-w-0">
            <h3 className="font-medium text-ink">{bankName}</h3>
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
        {/* Once the access is over, reconnecting is the one thing left to do on this card,
            so it is said in words; while it runs, renewing early is a quiet icon. */}
        {first.bank &&
          canConnect &&
          (ended ? (
            <Button variant="outline" busy={auth.isPending} onClick={renew}>
              {t('bankSync.reconnect')}
            </Button>
          ) : (
            <RowIconButton
              label={t('syncs.renewAt', { bank: bankName })}
              title={t('syncs.renew')}
              onClick={renew}
              disabled={auth.isPending}
            >
              <IconCalendarSync width={16} height={16} className={clsx(soon && 'text-gold')} />
            </RowIconButton>
          ))}
      </div>
      {auth.isError && (
        <Refusal className="mt-2">{refusal(auth.error, t('common:actionError'))}</Refusal>
      )}
      {demo && <DemoNote />}
      <ul className="mt-4 divide-y divide-line border-t border-line pt-4">
        {links.map((l) => (
          <BankRow key={l.id} link={l} account={accounts.get(l.id)!} status={status} />
        ))}
      </ul>
    </Card>
  );
}

/** The four figures under a row: label above, value below, two columns on a phone. */
function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-xs text-ink-faint">{label}</dt>
          <dd className="text-sm tabular-nums text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The account a row feeds, its value beside it, and its state under its name. */
function RowHead({
  account,
  extra,
  state,
  actions,
}: {
  account: AccountRow;
  extra?: ReactNode;
  state: ReactNode;
  actions: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <Link
            to={accountPath(account)}
            className="min-w-0 truncate font-medium text-ink hover:underline pointer-coarse:leading-9"
          >
            {account.name}
          </Link>
          {extra}
          <span className="text-sm tabular-nums text-ink-soft">
            <MoneyText>{formatEur(Number(account.valueEur))}</MoneyText>
          </span>
        </div>
        {state}
      </div>
      <div className="-mr-2 -mt-1 flex shrink-0 items-center gap-1">{actions}</div>
    </div>
  );
}

function BankRow({
  link,
  account,
  status,
}: {
  link: BankLink;
  account: AccountRow;
  status: BankSyncStatus;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const state = bankState(link);
  // The demonstration answers as a read that found nothing new, and asks no bank anything.
  const read = async () => {
    if (STATIC_DEMO) return { imported: 0 };
    return api.post<{ imported: number }>(`/bank-sync/${account.id}/sync`);
  };
  const sync = useMutation({ mutationFn: read, onSettled: () => qc.invalidateQueries() });
  const drop = useMutation({
    mutationFn: () => api.del(`/bank-sync/${account.id}`),
    onSuccess: () => {
      setConfirming(false);
      void qc.invalidateQueries();
    },
  });
  const none = t('syncs.none');

  return (
    <li className={rowClass}>
      <RowHead
        account={account}
        state={<SyncState state={state} />}
        actions={
          link.linked && (
            <>
              {state !== 'ended' && (
                <RowIconButton
                  label={t('syncs.syncNamed', { name: account.name })}
                  title={t('bankSync.sync')}
                  onClick={() => sync.mutate()}
                  disabled={sync.isPending}
                >
                  <IconRefresh
                    width={16}
                    height={16}
                    className={clsx(sync.isPending && 'animate-spin')}
                  />
                </RowIconButton>
              )}
              {/* Set apart and red under the pointer: the one action that stops a source. */}
              {state !== 'ended' && <span aria-hidden className="mx-1 h-5 w-px bg-line" />}
              <RowIconButton
                label={t('syncs.disconnectNamed', { name: account.name })}
                title={t('syncs.disconnect')}
                onClick={() => setConfirming(true)}
                danger
              >
                <IconUnlink width={16} height={16} />
              </RowIconButton>
            </>
          )
        }
      />
      {link.linked && (
        <Facts
          items={[
            [t('syncs.lastRead'), link.lastRead ? when(link.lastRead) : t('syncs.neverRead')],
            [t('syncs.nextRead'), link.nextRead ? when(link.nextRead) : none],
            [
              t('syncs.imported'),
              link.imported == null ? none : t('syncs.importedCount', { count: link.imported }),
            ],
            [
              t('syncs.readsLeft'),
              link.readsLeftToday == null
                ? none
                : t('syncs.readsLeftCount', { count: link.readsLeftToday }),
            ],
          ]}
        />
      )}
      {state === 'failed' && (
        <p className="text-sm text-ink-soft">
          {t('syncs.failedOn', { date: when(link.failure!.at) })}{' '}
          {t(`syncs.failure.${link.failure!.reason}`)}
        </p>
      )}
      {link.historyOwed && state !== 'ended' && (
        <p className="text-sm text-ink-soft">{t('syncs.historyOwed')}</p>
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

function WalletSection({
  accounts,
  creds,
}: {
  accounts: AccountRow[];
  creds: CredentialInfo[] | undefined;
}) {
  const { t } = useTranslation();
  const wallets = accounts.filter((a) => a.chain && !a.archived);
  // Typed by hand, so read by nothing yet: the address is given on the wallet's own tab.
  const typed = accounts.filter((a) => a.type === 'crypto_wallet' && !a.chain && !a.archived);
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle title={t('syncs.wallets')} info={t('syncs.walletsHint')} />
      <Card>
        {wallets.length ? (
          <ul className="divide-y divide-line">
            {wallets.map((w) => (
              <WalletRow key={w.id} wallet={w} />
            ))}
          </ul>
        ) : (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-soft">
            {t('syncs.noWallet')}
            <LinkPill to="/ajouter/crypto-wallet">{t('syncs.addWallet')}</LinkPill>
          </p>
        )}
        {typed.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
            {typed.map((w) => (
              <li
                key={w.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-soft"
              >
                {t('syncs.typedWallet', { name: w.name })}
                <LinkPill to={`${accountPath(w)}/reglages`}>{t('syncs.linkAddress')}</LinkPill>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <CredentialCard
        providerKey="moralis"
        current={creds?.find((c) => c.provider === 'moralis')}
      />
    </section>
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
  const lines = wallet.pricedHoldings + wallet.unpricedHoldings;
  return (
    <li className={rowClass}>
      <RowHead
        account={wallet}
        extra={
          <span className="inline-flex items-center gap-1 text-sm text-ink-soft">
            <IconCoins width={14} height={14} className="text-ink-faint" aria-hidden />
            {wallet.chain === 'BTC' ? 'Bitcoin' : 'Ethereum'}
          </span>
        }
        state={<SyncState state="onDemand" />}
        actions={
          !STATIC_DEMO && (
            <RowIconButton
              label={t('syncs.syncNamed', { name: wallet.name })}
              title={t('bankSync.sync')}
              onClick={() => sync.mutate()}
              disabled={sync.isPending}
            >
              <IconRefresh
                width={16}
                height={16}
                className={clsx(sync.isPending && 'animate-spin')}
              />
            </RowIconButton>
          )
        }
      />
      <Facts
        items={[
          [t('syncs.lines'), t('syncs.linesCount', { count: lines })],
          [t('syncs.pricesOf'), wallet.priceAsOf ? spellDate(wallet.priceAsOf) : t('syncs.none')],
          [t('syncs.unpriced'), String(wallet.unpricedHoldings)],
        ]}
      />
      {sync.isSuccess && (
        <p role="status" className="text-sm text-ink-soft">
          {t('syncs.walletRead')}
        </p>
      )}
      {sync.isError && <Refusal>{refusal(sync.error, t('common:actionError'))}</Refusal>}
    </li>
  );
}

/** What the demonstration says instead of opening a bank's page. */
function DemoNote() {
  const { t } = useTranslation();
  return (
    <p role="status" className="text-sm text-ink-soft">
      {t('syncs.demoOnly')}
    </p>
  );
}

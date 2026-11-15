import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { Button, Card, Refusal, Saved, SectionTitle, Select, TextField } from '../ui';
import { STATIC_DEMO } from '../../demo/staticDemo';

/** How long an unlink waits for its undo; the address lives on the server alone, so this is the only way back. */
export const UNLINK_DELAY_MS = 6000;

const CHAINS = [
  { value: 'BTC', label: 'Bitcoin' },
  { value: 'ETH', label: 'Ethereum' },
] as const;

/**
 * Where a crypto wallet's lines come from: typed by hand, or read off a public address.
 * Linking keeps the wallet, its lines and its past; unlinking keeps what the last read found.
 */
export function WalletAddress({
  account,
  onChanged,
}: {
  account: AccountRow;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const [open, setOpen] = useState(false);
  const [chain, setChain] = useState<'BTC' | 'ETH'>('BTC');
  const [done, setDone] = useState<string | null>(null);

  const link = useMutation({
    mutationFn: (address: string) => api.put(`/accounts/${account.id}/address`, { chain, address }),
    onSuccess: () => {
      setOpen(false);
      setDone(t('accounts.address.linked'));
      onChanged();
    },
  });
  const unlink = useMutation({
    mutationFn: () => api.del(`/accounts/${account.id}/address`),
    onSuccess: () => {
      setDone(t('accounts.address.unlinked'));
      onChanged();
    },
  });

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const refocus = useRef(false);
  const [unlinking, setUnlinking] = useState(false);
  const { mutate: unlinkNow } = unlink;
  // Leaving the page does not cancel an unlink the reader asked for.
  useEffect(
    () => () => {
      if (timer.current === undefined) return;
      clearTimeout(timer.current);
      unlinkNow();
    },
    [unlinkNow],
  );

  function startUnlink() {
    setDone(null);
    setUnlinking(true);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setUnlinking(false);
      unlinkNow();
    }, UNLINK_DELAY_MS);
  }

  function undoUnlink() {
    clearTimeout(timer.current);
    timer.current = undefined;
    refocus.current = true;
    setUnlinking(false);
  }

  if (account.type !== 'crypto_wallet') return null;
  // The demonstration asks no blockchain anything, as its sync button already does not.
  const writable = !account.archived && !STATIC_DEMO;
  const failed = link.error ?? unlink.error;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setDone(null);
    link.mutate(String(new FormData(e.currentTarget).get('address') ?? '').trim());
  }

  return (
    <Card>
      <SectionTitle
        title={t('accounts.address.title')}
        info={t('accounts.address.hint')}
        size="sm"
      />
      {open ? (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
          <div className="grid grid-cols-[8rem_1fr] gap-3 max-sm:grid-cols-1">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('addCryptoWallet.chain')}
              </span>
              <Select
                fullWidth
                value={chain}
                ariaLabel={t('addCryptoWallet.chain')}
                onChange={(v) => setChain(v as 'BTC' | 'ETH')}
                options={[...CHAINS]}
              />
            </label>
            <TextField
              id={`wallet-address-${account.id}`}
              name="address"
              label={t('addCryptoWallet.address')}
              placeholder={chain === 'BTC' ? 'bc1…' : '0x…'}
              required
              spellCheck={false}
              autoCapitalize="none"
              autoComplete="off"
            />
          </div>
          {/* The confirmation: what changes once the address is linked, said before it is. */}
          <p className="measure-line text-sm text-ink-soft">{t('accounts.address.confirm')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" busy={link.isPending}>
              {link.isPending ? t('accounts.address.linking') : t('accounts.address.submit')}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={link.isPending}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-soft">
            {account.chain
              ? t('accounts.address.readOn', {
                  chain: CHAINS.find((c) => c.value === account.chain)!.label,
                })
              : t('accounts.address.manual')}
          </p>
          {writable &&
            (unlinking ? (
              <div className="flex flex-wrap items-center gap-x-2">
                <p role="status" className="text-sm text-ink-soft">
                  {t('accounts.address.unlinking')}
                </p>
                <Button variant="ghost" size="sm" ref={(el) => el?.focus()} onClick={undoUnlink}>
                  {t('accounts.address.undo')}
                </Button>
              </div>
            ) : account.chain ? (
              <Button
                variant="outline"
                busy={unlink.isPending}
                ref={(el) => {
                  if (el && refocus.current) {
                    refocus.current = false;
                    el.focus();
                  }
                }}
                onClick={startUnlink}
              >
                {t('accounts.address.unlink')}
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  setDone(null);
                  link.reset();
                  setOpen(true);
                }}
              >
                {t('accounts.address.link')}
              </Button>
            ))}
        </div>
      )}
      {failed && (
        <Refusal className="mt-3">
          {failed instanceof ApiError ? failed.message : t('common:actionError')}
        </Refusal>
      )}
      {done && <Saved className="mt-3">{done}</Saved>}
    </Card>
  );
}

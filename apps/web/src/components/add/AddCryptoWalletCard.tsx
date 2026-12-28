import { useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '../../lib/api';
import { Button, Card, Chip, Select, TextField } from '../ui';
import { ACCOUNTS_PATH } from '../../lib/wealthAddress';

/** Open a crypto container: either a watched on-chain address (BTC/ETH, synced
 * automatically) or a plain manual wallet (Grimoire, an exchange…) you fill by hand. */
export function AddCryptoWalletCard({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation('wealth');
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'manual' | 'address'>('manual');
  const [chain, setChain] = useState<'BTC' | 'ETH'>('BTC');

  const mut = useMutation({
    mutationFn: (body: { name: string; institution?: string; address?: string }) =>
      api.post<{ id: string }>('/accounts', {
        name: body.name,
        type: 'crypto_wallet',
        institution: body.institution || undefined,
        ...(mode === 'address' ? { chain, address: body.address } : {}),
      }),
    onSuccess: (account) => {
      setError(null);
      onDone();
      // A watched address syncs its own lines; a manual wallet still needs them.
      navigate(mode === 'address' ? ACCOUNTS_PATH : `/ajouter/crypto?account=${account.id}`);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : t('common:actionError')),
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mut.mutate({
      name: String(f.get('name')),
      institution: String(f.get('institution') ?? ''),
      address: String(f.get('address') ?? '').trim(),
    });
  }

  return (
    <Card className="animate-rise">
      {/* The page heading already names this form, so the card leads with the choice. */}
      <div className="mb-4 flex w-fit gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5">
        <Chip active={mode === 'manual'} onClick={() => setMode('manual')}>
          {t('addCryptoWallet.modeManual')}
        </Chip>
        <Chip active={mode === 'address'} onClick={() => setMode('address')}>
          {t('addCryptoWallet.modeAddress')}
        </Chip>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="cw-name"
            name="name"
            label={t('addCryptoWallet.name')}
            placeholder={t('addCryptoWallet.namePlaceholder')}
            required
          />
          <TextField
            id="cw-inst"
            name="institution"
            label={t('addCryptoWallet.institution')}
            placeholder={t('addCryptoWallet.institutionPlaceholder')}
          />
        </div>
        {mode === 'address' && (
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
                options={[
                  { value: 'BTC', label: 'Bitcoin' },
                  { value: 'ETH', label: 'Ethereum' },
                ]}
              />
            </label>
            <TextField
              id="cw-address"
              name="address"
              label={t('addCryptoWallet.address')}
              placeholder={chain === 'BTC' ? 'bc1…' : '0x…'}
              required
              spellCheck={false}
              autoCapitalize="none"
              autoComplete="off"
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        )}
        <p className="text-xs text-ink-faint">
          {mode === 'address' ? t('addCryptoWallet.addressHint') : t('addCryptoWallet.manualHint')}
        </p>
        <Button type="submit" busy={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addCryptoWallet.submitting') : t('addCryptoWallet.submit')}
        </Button>
      </form>
    </Card>
  );
}

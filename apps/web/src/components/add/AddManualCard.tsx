import { useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { hasCashPocket, SAVINGS_PRODUCTS } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import { decimalInput } from '../../lib/decimal';
import { activeLocale } from '../../lib/format';
import { accountTypeLabel } from '../../lib/assetClasses';
import { Button, Card, Select, TextField } from '../ui';
import { ACCOUNTS_PATH } from '../../lib/wealthAddress';

/**
 * What the one amount this form asks for is called, per type, when "Solde" is the wrong
 * word for it.
 *
 * A loan is asked for what is left to repay and a property for what it is worth, and an
 * envelope is asked for its cash: the field writes a `ManualBalance` in all four cases,
 * but on a PEA or a compte-titres that row is the money waiting inside the envelope and
 * not what the envelope is worth, so calling it "Solde" here is what taught the reader
 * to state their espèces in a box that says something else. Types absent from the map
 * keep the default.
 */
const BALANCE_LABEL: Record<string, string> = {
  loan: 'balanceLoan',
  real_estate: 'balanceRealEstate',
  cto: 'balanceCash',
  pea: 'balanceCash',
};

const MANUAL_TYPES = [
  'checking',
  'savings',
  'cto',
  'pea',
  'av',
  'crowdlending',
  'real_estate',
  'loan',
  'other',
];

export function AddManualCard({ onDone, presetType }: { onDone: () => void; presetType?: string }) {
  const { t } = useTranslation('wealth');
  const [error, setError] = useState<string | null>(null);
  // The name of the account just created, the way the ETF and crypto forms already
  // name the line they just added. Creating the very first account is the one gesture
  // of the first hour, and it was the only one of the five that answered with nothing:
  // the fields cleared themselves and no word on the page said an account now exists.
  const [added, setAdded] = useState<string | null>(null);
  // When a category preselects the type (from the add hub), lock it and hide the picker.
  const [type, setType] = useState(presetType ?? 'checking');
  // Which regulated product a passbook is, asked here rather than only in the settings
  // tab: it is an attribute of the passbook, and a reader who states it while creating the
  // account never has to come back to finish. Empty is "not stated", which is a real
  // answer and the one every passbook starts in.
  const [savingsProduct, setSavingsProduct] = useState('');
  // Kept across presses: an account written before its balance was refused is finished, not doubled.
  const created = useRef<{ id: string; type: string } | null>(null);
  const mut = useMutation({
    mutationFn: async (body: {
      name: string;
      type: string;
      institution?: string;
      balance?: string;
      savingsProduct?: string;
    }) => {
      const fields = {
        name: body.name,
        institution: body.institution || undefined,
        savingsProduct: body.savingsProduct || undefined,
      };
      if (created.current?.type === body.type) {
        await api.patch(`/accounts/${created.current.id}`, fields);
      } else {
        const { id } = await api.post<{ id: string }>('/accounts', { ...fields, type: body.type });
        created.current = { id, type: body.type };
      }
      if (body.balance !== undefined) {
        await api.post(`/accounts/${created.current.id}/balance`, { balance: body.balance });
      }
      created.current = null;
      return body.name;
    },
    onSuccess: (name) => {
      setError(null);
      setAdded(name);
      onDone();
    },
    onError: (e) => {
      if (created.current) onDone();
      setError(e instanceof ApiError ? e.message : t('common:actionError'));
    },
  });

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAdded(null);
    const form = e.currentTarget;
    const f = new FormData(form);
    // Refused here, in the shape the route takes: the account is created before its balance
    // is written, so a figure the route refused would leave an account with no balance.
    const balance = decimalInput(String(f.get('balance') ?? ''), activeLocale());
    if (balance !== undefined && !/^-?\d+(\.\d{1,2})?$/.test(balance)) {
      const field = t(`addManual.${BALANCE_LABEL[type] ?? 'balanceDefault'}`);
      return setError(t('common:field.notAnAmount', { field }));
    }
    mut.mutate(
      {
        name: String(f.get('name')),
        type,
        institution: String(f.get('institution') ?? ''),
        balance,
        savingsProduct: type === 'savings' ? savingsProduct : undefined,
      },
      // Emptied on success only: a refusal leaves everything typed for the reader to correct.
      { onSuccess: () => form.reset() },
    );
  }

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('addManual.title')}</h2>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="m-name"
            name="name"
            label={t('addManual.name')}
            placeholder={t('addManual.namePlaceholder')}
            required
          />
          {!presetType && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t('addManual.type')}
              </span>
              <Select
                fullWidth
                value={type}
                onChange={setType}
                ariaLabel={t('addManual.type')}
                options={MANUAL_TYPES.map((mt) => ({
                  value: mt,
                  label: accountTypeLabel(mt),
                }))}
              />
            </label>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField
            id="m-inst"
            name="institution"
            label={t('addManual.institution')}
            placeholder={t('addManual.institutionPlaceholder')}
          />
          <TextField
            id="m-bal"
            name="balance"
            inputMode="decimal"
            label={t(`addManual.${BALANCE_LABEL[type] ?? 'balanceDefault'}`)}
            info={hasCashPocket(type) ? t('addManual.cashNote') : undefined}
            placeholder={t('addManual.balancePlaceholder')}
          />
        </div>
        {type === 'savings' && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
              {t('accounts.savingsProduct.title')}
            </span>
            <Select
              fullWidth
              value={savingsProduct}
              ariaLabel={t('accounts.savingsProduct.title')}
              onChange={setSavingsProduct}
              options={[
                { value: '', label: t('accounts.savingsProduct.unset') },
                ...SAVINGS_PRODUCTS.map((product) => ({
                  value: product,
                  label: t(`accounts.savingsProduct.${product}`),
                })),
              ]}
            />
            <span className="mt-1.5 block measure-line text-xs text-ink-faint">
              {t('accounts.savingsProduct.why')}
            </span>
          </label>
        )}
        {type === 'loan' && <p className="text-xs text-ink-faint">{t('addManual.loanNote')}</p>}
        {error && (
          <p role="alert" className="text-sm text-negative">
            {error}
          </p>
        )}
        {added && !error && (
          <p role="status" className="text-sm text-brand">
            {t('addManual.added', { name: added })}{' '}
            <Link to={ACCOUNTS_PATH} className="underline">
              {t('addManual.addedLink')}
            </Link>
          </p>
        )}
        <Button type="submit" busy={mut.isPending} className="mt-1 self-start">
          {mut.isPending ? t('addManual.submitting') : t('addManual.submit')}
        </Button>
      </form>
    </Card>
  );
}

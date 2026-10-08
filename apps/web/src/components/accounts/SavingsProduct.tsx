import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SAVINGS_PRODUCTS, savingsCapEur } from '@badlen/shared';
import { api, ApiError } from '../../lib/api';
import type { AccountRow } from '../../lib/accounts';
import { formatEur } from '../../lib/format';
import { Card, SectionTitle, Select } from '../ui';

/**
 * Which regulated product a passbook is, and what that says about its ceiling.
 *
 * The ceiling on a passbook is set per product and not per type: a Livret A stops at
 * 22 950 EUR and a livret jeune at 1 600, so an account row reading `type = 'savings'`
 * cannot carry one. The name cannot either, since two banks both call an in-house taxable
 * passbook "Livret". So it is stated, here and in the form that creates the account, and
 * until it is stated this card says Badlen does not know rather than reading the passbook
 * against the commonest product's figure.
 *
 * Saved on change and not behind a button: it is one choice out of seven, and a form
 * around a single select is a step the reader has no reason to take.
 *
 * Absent on every type that is not a passbook.
 */
export function SavingsProduct({
  account,
  onChanged,
}: {
  account: AccountRow;
  onChanged: () => void;
}) {
  const { t } = useTranslation('wealth');
  const stated = account.savingsProduct ?? '';
  const cap = savingsCapEur(stated);

  const mut = useMutation({
    mutationFn: (savingsProduct: string) =>
      api.patch(`/accounts/${account.id}`, { savingsProduct }),
    onSuccess: onChanged,
  });

  if (account.type !== 'savings') return null;

  return (
    <Card>
      <SectionTitle
        title={t('accounts.savingsProduct.title')}
        info={t('accounts.savingsProduct.why')}
        size="sm"
      />
      <div className="mt-3 max-w-md">
        <Select
          fullWidth
          ariaLabel={t('accounts.savingsProduct.title')}
          value={stated}
          onChange={(value) => mut.mutate(value)}
          options={[
            { value: '', label: t('accounts.savingsProduct.unset') },
            ...SAVINGS_PRODUCTS.map((product) => ({
              value: product,
              label: t(`accounts.savingsProduct.${product}`),
            })),
          ]}
        />
      </div>
      {/* What the choice above buys, said as a fact and not as a promise: the ceiling this
          passbook is read against, or the reason there is none to read it against. */}
      <p className="measure-line mt-2 text-sm text-ink-soft">
        {stated === ''
          ? t('accounts.savingsProduct.unknown')
          : cap === null
            ? t('accounts.savingsProduct.uncapped')
            : t('accounts.savingsProduct.capped', { cap: formatEur(cap, { decimals: 0 }) })}
      </p>
      {mut.isError && (
        <p role="alert" className="mt-2 text-sm text-negative">
          {mut.error instanceof ApiError ? mut.error.message : t('common:actionError')}
        </p>
      )}
    </Card>
  );
}

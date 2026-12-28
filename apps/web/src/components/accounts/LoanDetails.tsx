import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import type { AccountRow } from '../../lib/accounts';
import type { RealEstateResponse } from '../../lib/realEstate';
import { accountPath } from '../../lib/wealthScreen';
import { LoadError } from '../LoadError';
import { Card, Loading } from '../ui';
import { LoanBlock } from '../../pages/realEstate/LoanBlock';

/**
 * What the first tab of a loan opens on: the loan read the way /immobilier reads it,
 * capital still owed, the monthly split, the rate, the end date, the interest paid and the
 * schedule.
 *
 * It stands where the Performance card stands on every other stated account. A debt does
 * not perform: its curve is the repayment, so the figure that card led with was the
 * capital repaid, written in the green of a gain.
 */
export function LoanDetails({ account }: { account: AccountRow }) {
  const { t } = useTranslation('wealth');
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.realEstate(),
    queryFn: () => api.get<RealEstateResponse>('/real-estate'),
  });

  const loan = data?.loans.find((it) => it.accountId === account.id) ?? null;
  const property = data?.properties.find((p) => p.loan?.accountId === account.id) ?? null;

  return (
    <Card className="animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-lg tracking-tight">{t('accounts.loan.title')}</h2>
        {property && (
          <Link
            to={accountPath('immobilier', property.accountId)}
            className="text-sm text-ink-soft underline underline-offset-4 hover:text-ink pointer-coarse:inline-block pointer-coarse:min-h-9 pointer-coarse:leading-9"
          >
            {t('accounts.loan.funds', { property: property.name })}
          </Link>
        )}
      </div>
      {isError && !data ? (
        <LoadError inline onRetry={() => void refetch()} retrying={isFetching} />
      ) : isLoading ? (
        <Loading label={t('loading')} />
      ) : loan ? (
        <LoanBlock loan={loan} />
      ) : null}
    </Card>
  );
}

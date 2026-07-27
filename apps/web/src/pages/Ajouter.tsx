import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { AddManualCard, AddCryptoCard, AddEtfCard, type AccountRow } from '../components/AccountsManager';
import { Button, Card } from '../components/ui';

/** Real estate has its own rich sheet (surface, DPE, rooms, fees...), so this card
 * routes to the dedicated form on the Immobilier page rather than a generic account. */
function AddRealEstateCard() {
  const { t } = useTranslation('wealth');
  return (
    <Card className="animate-rise flex flex-col">
      <h3 className="mb-1 font-display text-lg tracking-tight">{t('add.realEstate.title')}</h3>
      <p className="mb-4 text-sm text-ink-soft">{t('add.realEstate.subtitle')}</p>
      <Link to="/immobilier?add=1" className="mt-auto">
        <Button className="w-full">{t('add.realEstate.cta')}</Button>
      </Link>
    </Card>
  );
}

/** Dedicated page to complete your wealth: pick what to add and fill the right
 * form (manual account, crypto address, or an ETF/fund line). Kept out of the
 * viewing dashboards so adding data is a focused flow of its own. */
export function Ajouter() {
  const { t } = useTranslation('wealth');
  const qc = useQueryClient();
  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const invalidate = () => {
    for (const key of ['accounts', 'dashboard', 'real-estate', 'positions', 'analytics', 'insights']) {
      void qc.invalidateQueries({ queryKey: [key] });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl tracking-tight">{t('add.title')}</h1>
          <p className="mt-1 max-w-prose text-sm text-ink-soft">{t('add.subtitle')}</p>
        </div>
        <Link to="/patrimoine" className="shrink-0 text-sm text-ink-faint hover:text-ink">
          {t('add.backToAccounts')}
        </Link>
      </header>

      <div className="grid grid-cols-3 gap-6 max-lg:grid-cols-1">
        <AddManualCard onDone={invalidate} />
        <AddCryptoCard onDone={invalidate} />
        <AddEtfCard accounts={accounts ?? []} onDone={invalidate} />
        <AddRealEstateCard />
      </div>
    </div>
  );
}

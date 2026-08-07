import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import type { AccountRow } from '../lib/accounts';
import { Card, Loading } from '../components/ui';
import { readDefaultWindow } from '../lib/prefs';
import { NetWorthOverviewCard, useDashboardData } from '../components/NetWorthOverviewCard';
import { CategoryCard } from '../components/accountsV2/CategoryCard';
import { CategoryDetail } from '../components/accountsV2/CategoryDetail';
import {
  ACCOUNTS_V2_PATH,
  CATEGORY_TABS,
  categoryTabPath,
  splitAccountsByCategory,
  type CategoryTabKey,
} from '../components/accountsV2/categories';

/**
 * The accounts screen rebuilt around categories, at /comptes-v2.
 *
 * A second address rather than a change to /comptes: the screen it replaces is the
 * one the owner uses every day, and this one is being built over several passes. The
 * two live side by side until this one is the better of the two.
 *
 * Three views behind one component, told apart by the URL:
 *   /comptes-v2                     the wealth curve, then the categories as cards
 *   /comptes-v2/:category           the same as below, landing on its first tab
 *   /comptes-v2/:category/:tab      one category, on one of its five tabs
 *
 * The category and the tab are in the address rather than in state, so a reader can
 * be sent a tab, reload on it, and walk back out of it with the browser as well as
 * with the link the screen itself carries.
 */
export function AccountsV2() {
  const { t } = useTranslation('wealth');
  const { category, tab } = useParams();
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);

  // The list of accounts, not the dashboard's own abridged copy: this screen needs
  // what a row carries about the freshness of its value, which that copy leaves out.
  const { data: accounts, isLoading: accountsLoading } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const { data: dashboard, isLoading: dashboardLoading } = useDashboardData(window);

  const split = useMemo(() => splitAccountsByCategory(accounts ?? []), [accounts]);

  if (accountsLoading || !accounts) return <Loading label={t('loading')} />;

  if (category) {
    const group = [...split.assets, ...split.liabilities].find((g) => g.key === category);
    // A category nobody has an account in has no card, so this address can only be
    // reached by hand. Back to the list rather than a page explaining a typo.
    if (!group) return <Navigate to={ACCOUNTS_V2_PATH} replace />;
    const known = CATEGORY_TABS.find((it) => it.slug === tab);
    if (!known) return <Navigate to={categoryTabPath(group.key, CATEGORY_TABS[0].slug)} replace />;
    return <CategoryDetail group={group} tab={known.key as CategoryTabKey} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">
          {t('v2.title')}
          <span className="ml-2 align-middle rounded-full border border-line px-2 py-0.5 text-xs font-medium uppercase tracking-wide text-ink-faint">
            {t('v2.badge')}
          </span>
        </h1>
        <p className="mt-1 text-sm text-ink-soft">{t('v2.subtitle')}</p>
      </div>

      {/* The same block the dashboard leads with, from the same component and the same
          answer: two curves of one wealth, drawn twice, would part company the day one
          of them was corrected. */}
      {dashboardLoading || !dashboard ? (
        <Card className="h-96 animate-rise">
          <Loading label={t('loading')} />
        </Card>
      ) : (
        <NetWorthOverviewCard
          data={dashboard}
          window={window}
          onWindowChange={setWindow}
          chartHeightClass="h-64 sm:h-72"
        />
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl tracking-tight">{t('v2.assetsTitle')}</h2>
        {split.assets.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('v2.empty')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {split.assets.map((group) => (
              <CategoryCard key={group.key} group={group} assetTotal={split.assetTotal} />
            ))}
          </div>
        )}
      </section>

      {/* Under a heading of their own, and never under "Actifs": a debt is not
          something owned, and adding one into a total of assets would understate every
          share drawn above it. The curve at the top of the page is where the two meet,
          which is exactly what its gross/net switch is for. */}
      {split.liabilities.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl tracking-tight">{t('v2.liabilitiesTitle')}</h2>
          <p className="max-w-prose text-sm text-ink-soft">{t('v2.liabilitiesNote')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {split.liabilities.map((group) => (
              <CategoryCard key={group.key} group={group} assetTotal={split.assetTotal} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

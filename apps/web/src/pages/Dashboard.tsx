import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TimeWindow } from '@badlen/shared';
import { Button, EmptyState, Select } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { readDefaultWindow } from '../lib/prefs';
import { categoryLabel } from '../lib/assetClasses';
import { AllocationCard } from '../components/AllocationCard';
import { ExpensesDonutCard } from '../components/ExpensesDonutCard';
import { NetWorthOverviewCard, useDashboardData } from '../components/NetWorthOverviewCard';
import { InsightsGrid } from '../components/InsightsGrid';
import { OnboardingCard } from '../components/progress/OnboardingCard';
import { GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/dashboard.json';

// Order of the category filter dropdown. Values are the API's account categories
// (ACCOUNT_CATEGORY in @badlen/shared), so they keep its spelling.
const CATEGORIES = [
  'all',
  'investissement',
  'courant',
  'livret',
  'crypto',
  'crowdlending',
  'autre',
];

export function Dashboard() {
  const { t } = useTranslation('wealth');
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const [category, setCategory] = useState('all');

  const { data, isError, isFetching, isLoading, refetch } = useDashboardData(window, category);

  // Before the blank card below, which is about a reader who owns nothing yet: with
  // the API down this page sat on "Chargement…" for ever, and it is the one every
  // session opens on.
  if (isError && !data) return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  // The page itself, rendered against sample answers with its ink taken away, rather
  // than a spinning ring alone on an empty screen for the 2,3 s this wait lasts under
  // Slow 3G. It renders *this* component, which is the point: a skeleton that cannot
  // drift from the page it stands for. Nothing is drawn for the first 200 ms, and the
  // nested copy meets `GhostContext` before it can ask for a skeleton of its own.
  if (isLoading || !data)
    return (
      <GhostPage fixture={ghostFixture} label={t('loading')}>
        <Dashboard />
      </GhostPage>
    );

  if (data.accounts.length === 0 && category === 'all') {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-display text-3xl tracking-tight">{t('dashboard.title')}</h1>
        <OnboardingCard />
        {/* Straight to the forms, not to /comptes. The button under the very first
            sentence a new reader is shown used to land on an accounts page that was
            itself empty, where the way in was a second button further down: two clicks
            and one dead page for the one gesture this card exists to ask for. */}
        <EmptyState
          title={t('dashboard.blank.title')}
          help={t('dashboard.blank.help')}
          action={
            <Link to="/ajouter">
              <Button>{t('dashboard.addAccount')}</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* The page's heading, announced but not drawn. Unlike every other page this one
          shows no title of its own — the design leads with the net-worth figure — so
          the only h1 lived in the empty-state branch above and the populated dashboard
          had no heading at all. The key is the one that branch already displays, so
          nothing new is worded and nothing on screen moves. */}
      <h1 className="sr-only">{t('dashboard.title')}</h1>
      {/* First-run guide, gone on its own once the first tier is complete */}
      <OnboardingCard />

      {/* Top row: net-worth chart (70%) beside allocation (30%), equal height */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-10">
        {/* Net-worth card: gross/net + category + window all live here */}
        <NetWorthOverviewCard
          data={data}
          window={window}
          onWindowChange={setWindow}
          chartHeightClass="h-72"
          className="h-full lg:col-span-7"
          controls={
            <Select
              value={category}
              onChange={setCategory}
              options={CATEGORIES.map((c) => ({
                value: c,
                label: c === 'all' ? t('dashboard.allCategories') : categoryLabel(c),
              }))}
            />
          }
        />

        {/* Allocation by asset / type / class (shared component) */}
        <AllocationCard
          accounts={data.accounts}
          netWorth={data.netWorth}
          className="h-full lg:col-span-3"
        />
      </div>

      {/* Where the money went, over the same window the row above is set to.
          A row of its own rather than a third card beside the allocation: the two
          rings answer different questions on different denominators, one a stock of
          what is owned today and the other a flow over a period, and side by side
          they read as two halves of one split. The window selector on the net-worth
          card drives both, which is why this sits directly under it. */}
      <ExpensesDonutCard window={window} />

      {/* Investor profile + headline figures (one personalizable grid) */}
      <InsightsGrid title={t('dashboard.insightsTitle')} />
    </div>
  );
}

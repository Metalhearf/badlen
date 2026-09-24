import { useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ACCOUNT_CATEGORIES, type TimeWindow } from '@badlen/shared';
import { Button, EmptyState, MultiSelect } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { readDefaultWindow } from '../lib/prefs';
import { usePersistentState } from '../lib/usePersistentState';
import { categoryOptions } from '../components/accounts/categories';
import { AllocationCard } from '../components/AllocationCard';
import { ExpensesDonutCard } from '../components/ExpensesDonutCard';
import { NetWorthOverviewCard, useDashboardData } from '../components/NetWorthOverviewCard';
import { InsightsGrid } from '../components/InsightsGrid';
import { OnboardingCard } from '../components/progress/OnboardingCard';
import { GhostFixtureProvider, GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/dashboard.json';

/**
 * Which categories the curve is filtered to, kept where the card's own line/stack
 * choice is kept and for the same reason: a filter the reader set two clicks ago and
 * finds reset on every reload is a filter they stop setting.
 *
 * Local, like `PREF_NW_VIEW_KEY` beside it, rather than an account preference synced
 * to the server. Two reasons, and the second is the decisive one: this is a reading of
 * one screen and not a setting of the account, and the demonstration account refuses
 * every write it makes (see the read-only guard), so a server-backed filter would 403
 * on the one account a visitor tries the product with.
 */
export const PREF_DASHBOARD_CATEGORIES_KEY = 'badlen:pref:dashboardCategories';

/**
 * What the API is asked for, from what is ticked.
 *
 * The empty set is the whole wealth, and that is a decision rather than a fallback: a
 * filter is a restriction, no restriction is everything, and the alternative -- an
 * empty chart under an empty pill -- costs a reader who unticked their last box the
 * whole page for one click, with nothing on screen saying how to get it back. The
 * route makes the same reading of an empty list, so the two ends agree.
 *
 * Sorted, so ticking Livrets then Crypto and ticking them the other way round are one
 * cache entry and one request rather than two.
 */
export function categoryParam(picked: string[]): string {
  return picked.length === 0 ? 'all' : [...picked].sort().join(',');
}

export function Dashboard() {
  const { t } = useTranslation('wealth');
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);
  const [categories, setCategories] = usePersistentState<string[]>(
    PREF_DASHBOARD_CATEGORIES_KEY,
    [],
  );
  // A category dropped from the domain since the reader last chose it would otherwise
  // sit in storage for ever, filtering on a name no account can carry.
  const picked = categories.filter((c) => ACCOUNT_CATEGORIES.includes(c));

  const { data, isError, isFetching, isLoading, refetch } = useDashboardData(
    window,
    categoryParam(picked),
  );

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

  if (data.accounts.length === 0 && picked.length === 0) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-display text-3xl tracking-tight">{t('dashboard.title')}</h1>
        <OnboardingCard />
        {/* Straight to the forms, not to /patrimoine. The button under the very first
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

  // The fixture is handed down as well: the spending ring and the tiles ask for their own
  // answers once this one is in, and draw themselves from it until theirs arrive.
  return (
    <GhostFixtureProvider fixture={ghostFixture}>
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
              <MultiSelect
                value={picked}
                onChange={setCategories}
                ariaLabel={t('dashboard.categoryFilter')}
                /* `all` is not one of them: no box means every category, so the way back
                 is the entry above the list rather than an eleventh value competing with
                 the ten. */
                options={categoryOptions()}
                emptyLabel={t('dashboard.allCategories')}
                // Two names fit the header at every width this card is drawn at; past that
                // the count is what a trigger 11rem wide can say without truncating the
                // second word of a label the reader picked.
                summarize={(p) =>
                  p.length <= 2
                    ? p.map((o) => o.label).join(', ')
                    : t('dashboard.someCategories', { count: p.length })
                }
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
    </GhostFixtureProvider>
  );
}

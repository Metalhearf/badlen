import { useChartMarkers } from '../components/timeline/ChartMarkers';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ACCOUNT_CATEGORIES, TIME_WINDOWS } from '@badlen/shared';
import { Button, EmptyState, MultiSelect } from '../components/ui';
import { LoadError } from '../components/LoadError';
import { readDefaultWindow } from '../lib/preferences';
import { overWindow } from '../lib/period';
import { usePersistentState } from '../lib/usePersistentState';
import { useMediaQuery } from '../lib/useMediaQuery';
import { categoryOptions } from '../lib/wealthScreen';
import { AllocationCard } from '../components/AllocationCard';
import { OverviewSplit, THREE_COLUMNS } from '../components/OverviewSplit';
import { ExpensesDonutCard, usePrefetchExpenses } from '../components/ExpensesDonutCard';
import { NetWorthOverviewCard, useDashboardData } from '../components/NetWorthOverviewCard';
import { TodoCard } from '../components/TodoCard';
import { InsightsGrid, usePrefetchInsightsGrid } from '../components/InsightsGrid';
import { GhostFixtureProvider, GhostPage } from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/dashboard.json';
import { OverviewGradient } from '../components/OverviewGradient';
import { useUrlPeriod } from '../lib/urlState';

/**
 * Which categories the curve is filtered to, kept where the card's own line/stack choice
 * is kept: a filter the reader finds reset on every reload is one they stop setting.
 *
 * Local rather than an account preference synced to the server, because this is a reading
 * of one screen and not a setting of the account, and because the demonstration account
 * refuses every write, so a server-backed filter would 403 on the one account a visitor
 * tries the product with.
 */
export const PREF_DASHBOARD_CATEGORIES_KEY = 'badlen:pref:dashboardCategories';

/**
 * What the API is asked for, from what is ticked.
 *
 * The empty set is the whole wealth, and that is a decision rather than a fallback: a
 * filter is a restriction and no restriction is everything, where an empty chart would
 * cost a reader who unticked their last box the whole page for one click. The route makes
 * the same reading of an empty list, so the two ends agree.
 *
 * Sorted, so ticking two categories either way round is one cache entry and one request.
 */
export function categoryParam(picked: string[]): string {
  return picked.length === 0 ? 'all' : [...picked].sort().join(',');
}

export function Dashboard() {
  const { t } = useTranslation('wealth');
  const wide = useMediaQuery(THREE_COLUMNS);
  const [period, setPeriod] = useUrlPeriod(TIME_WINDOWS, overWindow(readDefaultWindow()));
  const [categories, setCategories] = usePersistentState<string[]>(
    PREF_DASHBOARD_CATEGORIES_KEY,
    [],
  );
  // A category dropped from the domain since the reader last chose it would otherwise
  // sit in storage for ever, filtering on a name no account can carry.
  const picked = categories.filter((c) => ACCOUNT_CATEGORIES.includes(c));
  const markers = useChartMarkers();

  const { data, isError, isFetching, isLoading, isPlaceholderData, refetch } = useDashboardData(
    period,
    categoryParam(picked),
  );
  // The cards under the curve mount only once its answer is in; their requests need not wait.
  usePrefetchExpenses(period);
  usePrefetchInsightsGrid();

  // Before the blank card below, which is about a reader who owns nothing yet: with
  // the API down this page sat on "Chargement…" for ever, and it is the one every
  // session opens on.
  if (isError && !data) return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  // The page itself, rendered against sample answers with its ink taken away, rather than
  // a spinning ring on an empty screen. It renders *this* component, which is the point: a
  // skeleton that cannot drift from the page it stands for. The nested copy meets
  // `GhostContext` before it can ask for a skeleton of its own.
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
        {/* Straight to the forms, not to /patrimoine: the button under the first sentence
            a new reader is shown must not land on a page that is itself empty. */}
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
      <OverviewGradient />
      <div className="flex flex-col gap-6">
        {/* The page's heading, announced but not drawn: this page leads with the net-worth
          figure rather than a title, so without this the populated dashboard has no
          heading at all. The key is the one the empty-state branch above displays. */}
        <h1 className="sr-only">{t('dashboard.title')}</h1>
        {/* Top row: net-worth chart beside allocation, equal height, 70/30 until the
          reader moves the rule between them, and the spending beside them from a 1600px
          window. */}
        <OverviewSplit
          /* Net-worth card: gross/net + category + window all live here */
          left={
            <NetWorthOverviewCard
              markers={markers}
              busy={isPlaceholderData}
              data={data}
              period={period}
              onPeriodChange={setPeriod}
              /* The chart is what gives, so the row can keep one height whatever the
                 reader sets the rule to: a base of 10rem that grows into whatever the
                 header and the legend leave it. */
              chartHeightClass="h-40 min-h-40 flex-auto"
              className="flex h-full flex-col"
              controls={
                <MultiSelect
                  value={picked}
                  onChange={setCategories}
                  ariaLabel={t('dashboard.categoryFilter')}
                  /* `all` is not one of them: no box means every category, so the way
                   back is the entry above the list rather than an eleventh value
                   competing with the ten. */
                  options={categoryOptions()}
                  emptyLabel={t('dashboard.allCategories')}
                  // The trigger shows a funnel and a count, so this is heard and never
                  // read: no width to fit, and every ticked name is worth saying.
                  summarize={(p) =>
                    t('dashboard.categoryFilterActive', {
                      names: p.map((o) => o.label).join(', '),
                    })
                  }
                />
              }
            />
          }
          /* Allocation by asset / type / class (shared component) */
          right={
            <AllocationCard accounts={data.accounts} netWorth={data.netWorth} className="h-full" />
          }
          /* Where the money went, over the same window the curve is set to: a third card,
             drawn as bars, where the window has room for it. */
          third={wide && <ExpensesDonutCard period={period} compact className="h-full" />}
        />

        {/* Narrower, a row of its own, where the ring has the width it needs. */}
        {!wide && <ExpensesDonutCard period={period} />}

        <TodoCard />

        {/* Investor profile + headline figures (one personalizable grid) */}
        <InsightsGrid title={t('dashboard.insightsTitle')} />
      </div>
    </GhostFixtureProvider>
  );
}

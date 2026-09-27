import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import type { PositionsData } from '../lib/positions';
import { hasFiscalEstimate } from '../components/accounts/FiscalEstimate';
import { Button, Card, EmptyState, Loading, TabsBar } from '../components/ui';
import {
  GhostBlock,
  GhostFixtureProvider,
  GhostPage,
  useGhostBlock,
  useInGhost,
  type GhostFixture,
} from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/wealth.json';
import operationsGhostFixture from '../components/ghost/fixtures/transactions.json';
import linesGhostFixture from '../components/ghost/fixtures/lines.json';
import { readDefaultWindow } from '../lib/preferences';
import { IconPlus } from '../components/icons';
import { NetWorthOverviewCard, useDashboardData } from '../components/NetWorthOverviewCard';
import { CategoryCard } from '../components/accounts/CategoryCard';
import { CategoryDetail } from '../components/accounts/CategoryDetail';
import { AccountDetail } from '../components/accounts/AccountDetail';
import { HeldLinesOverview } from '../components/accounts/HeldLinesOverview';
import { OperationsOverview } from '../components/accounts/OperationsOverview';
import {
  ACCOUNTS_HOME_KEY,
  ACCOUNTS_LINES_KEY,
  ACCOUNTS_LINES_PATH,
  ACCOUNTS_OPERATIONS_KEY,
  ACCOUNTS_OPERATIONS_PATH,
  ACCOUNTS_PATH,
  accountTabPath,
  accountTabs,
  categoryTabPath,
  categoryTabs,
  holdsAnyLine,
  isDefaultCategoryTab,
  splitAccountsByCategory,
} from '../lib/wealthScreen';

/**
 * The sample answers this screen is drawn from: the panel's own, and not the section's.
 *
 * On `/operations` and on `/lignes` what arrives is the tab bar and that one panel, and
 * the wealth fixture answers neither of them. The panel therefore stayed on its loading
 * state inside the skeleton, where a nested `GhostPage` draws nothing, and the reader got
 * a bar of tabs over an empty page. Read from the panel rather than copied into the
 * wealth fixture: each panel already names the fixture that stands for it, both ship in
 * this route's chunk already, and a panel that comes to read a second route keeps one
 * place to say so.
 */
function fixtureFor(category: string | undefined): GhostFixture {
  if (category === ACCOUNTS_OPERATIONS_KEY) return operationsGhostFixture;
  if (category === ACCOUNTS_LINES_KEY) return linesGhostFixture;
  return ghostFixture;
}

/**
 * The wealth screen, built around categories, at /patrimoine.
 *
 * Seven views behind one component, told apart by the URL:
 *   /patrimoine                          the wealth curve, then the categories
 *   /operations                          every operation at once, filtered and paged
 *   /lignes                              every held line at once, and its gains
 *   /:category                           one category, on its first tab
 *   /:category/mouvements                one category, on its second tab
 *   /:category/compte/:accountId         the same as below, on its first tab
 *   /:category/compte/:accountId/:tab    one account, on one of its own tabs
 *
 * Only the home carries the name of the section; every other page sits at the root under
 * its own word. `:category` is one route per category rather than a parameter of the route
 * table, since a parameter at the root would take every address the app does not know
 * (see `ACCOUNTS_SECTIONS`).
 *
 * The real-estate category is the one exception, its body not being a table of accounts,
 * so `/immobilier` and its tab are routed to `RealEstate`. The address is the same shape,
 * and its own accounts stay under this screen like every other's.
 *
 * A category's first tab writes no segment, so `/investissement` is that category on its
 * Comptes tab; the long form is still answered here, with `replace`.
 *
 * A slug this screen does not recognise is sent to the first tab rather than drawing a
 * panel with nothing in it, which is also what answers a tab an account does not offer.
 *
 * The category, the account and the tab are in the address rather than in state, so a tab
 * of one account can be sent, reloaded and walked back out of with the browser. `compte`
 * is what keeps the third segment from being an account id and a tab slug at once.
 */
export function Accounts({
  category,
}: {
  /** The first segment of the address, when it is not the home: a category key, or one of
      the two readings crossing the envelopes. */
  category?: string;
} = {}) {
  const { t } = useTranslation('wealth');
  const { accountId, tab } = useParams();
  const fixture = fixtureFor(category);
  const [win, setWin] = useState<TimeWindow>(readDefaultWindow);

  // The list of accounts, not the dashboard's own abridged copy: this screen needs
  // what a row carries about the freshness of its value, which that copy leaves out.
  const { data: accounts, isLoading: accountsLoading } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  // Asked here and not only by the curve that draws it, so it is already on the wire while
  // the accounts are: the curve is only mounted once they are in.
  useDashboardData(win);
  /* Which tabs an account answers on depends on whether it has a latent tax to estimate,
     which is read off its lines. Asked for under the key every other view of that account
     already uses, so it costs no second request. */
  const { data: positions } = useQuery({
    queryKey: qk.positions(),
    queryFn: () => api.get<PositionsData>('/positions'),
    enabled: !!accountId,
  });

  const split = useMemo(() => splitAccountsByCategory(accounts ?? []), [accounts]);
  const inGhost = useInGhost();
  /* A redirect is an effect, and a skeleton is a picture: drawn against the sample
     accounts, an address naming the reader's own account finds nothing and would send
     the real page somewhere the reader never asked to go. Inside the skeleton that
     screen is simply not drawn. */
  const redirect = (to: string) => (inGhost ? null : <Navigate to={to} replace />);

  // The screen itself, rendered against the accounts the app already holds when the
  // sidebar has asked for them, and against the demonstration's otherwise. Nothing is
  // drawn for the first 200 ms, and the nested copy cannot ask for a skeleton of its own.
  if (accountsLoading || !accounts)
    return (
      <GhostPage fixture={fixture} label={t('loading')}>
        <Accounts category={category} />
      </GhostPage>
    );

  /* Before the first account there are no categories to list, and a curve of nothing over
     an empty heading says less than one card naming what this screen will hold. */
  if (accounts.length === 0) {
    return (
      <EmptyState
        title={t('accounts.blank.title')}
        help={t('accounts.blank.help')}
        action={
          <Link to="/ajouter">
            <Button>
              <IconPlus width={16} height={16} />
              {t('accounts.blank.action')}
            </Button>
          </Link>
        }
      />
    );
  }

  /**
   * The three readings that cross the envelopes, as a bar of tabs over the section's own
   * home: what the reader owns, every operation at once, every held line at once. The
   * categories are not here: they hang under Patrimoine in the sidebar, which is one
   * navigation instead of two.
   */
  const crossTabs = [
    { key: ACCOUNTS_HOME_KEY, label: t('accounts.railHome'), to: ACCOUNTS_PATH, end: true },
    {
      key: ACCOUNTS_OPERATIONS_KEY,
      label: t('accounts.operations.title'),
      to: ACCOUNTS_OPERATIONS_PATH,
    },
    ...(holdsAnyLine(accounts)
      ? [{ key: ACCOUNTS_LINES_KEY, label: t('accounts.lines.title'), to: ACCOUNTS_LINES_PATH }]
      : []),
  ];
  const frame = (selected: string, panel: ReactNode) => {
    const cross = crossTabs.some((it) => it.key === selected);
    // The fixture goes down with the panel: its curve, its performance card and its
    // analysis each answer after the accounts do, and draw themselves from it meanwhile.
    return (
      <GhostFixtureProvider fixture={fixture}>
        <div className="flex flex-col gap-6">
          {cross && (
            <TabsBar
              items={crossTabs.map((it) => ({
                key: it.key as never,
                label: it.label,
                to: it.to,
                end: it.end,
              }))}
            />
          )}
          <div role="tabpanel" aria-label={t('accounts.railLabel')} className="min-w-0">
            {panel}
          </div>
        </div>
      </GhostFixtureProvider>
    );
  };

  /* One of the two addresses under this screen that name no category, `operations` being
     deliberately a word no category is keyed on. Drawn unconditionally: unlike the lines
     below, this view has a first-run card of its own. */
  if (category === ACCOUNTS_OPERATIONS_KEY) {
    return frame(ACCOUNTS_OPERATIONS_KEY, <OperationsOverview />);
  }

  /* The other one: every held line at once. A reader who holds no line has no such tab, so
     the address goes back to the list rather than drawing a table of nothing. */
  if (category === ACCOUNTS_LINES_KEY) {
    if (!holdsAnyLine(accounts)) return redirect(ACCOUNTS_PATH);
    return frame(ACCOUNTS_LINES_KEY, <HeldLinesOverview />);
  }

  if (category) {
    const group = [...split.assets, ...split.liabilities].find((g) => g.key === category);
    // A category nobody has an account in has no card, so this address can only be
    // reached by hand. Back to the list rather than a page explaining a typo.
    if (!group) return redirect(ACCOUNTS_PATH);

    const tabs = categoryTabs(category);

    if (accountId) {
      // The account is looked for inside its category rather than in the whole list, so
      // an id borrowed from another category lands on the category it was asked under
      // instead of drawing a compte under a heading it does not belong to.
      const account = group.accounts.find((a) => a.id === accountId);
      if (!account) return redirect(categoryTabPath(group.key, tabs[0]!.slug));
      const taxable = hasFiscalEstimate(
        (positions?.positions ?? []).filter((p) => p.accountId === account.id),
        account.type,
        account.openedAt,
      );
      /* Two lists, and the pair is the point. `possible` is every slug an account of this
         shape could ever answer on, and a slug outside it is one nobody minted. `own` is
         what THIS account answers on today, which needs its lines: while those are on the
         wire the address is kept rather than redirected, or a reader landing on a tab would
         be bounced off it a tenth of a second before the answer that says it exists. */
      const possible = accountTabs(account, { taxable: true });
      const known = possible.find((it) => it.slug === tab);
      const own = accountTabs(account, { taxable });
      const onTab = own.find((it) => it.slug === tab);
      // A tab this account can never answer is not drawn, so its address is not one
      // either: it lands on the first tab, like a slug nobody ever minted.
      if (!known || (!onTab && positions))
        return redirect(accountTabPath(group.key, account.id, own[0]!.slug));
      return frame(
        group.key,
        <AccountDetail group={group} account={account} tab={(onTab ?? known).key} />,
      );
    }

    // An address naming no tab is the first tab, drawn here and not redirected to: the
    // default tab's segment is the one nobody writes, so this is where that screen
    // lives rather than a stop on the way to it.
    if (!tab) return frame(group.key, <CategoryDetail group={group} tab={tabs[0]!.key} />);

    // Two addresses come out on the short form above, and `replace` keeps either hop
    // out of the reader's history: a slug this category does not answer, and the first
    // tab's own slug, which is every bookmark taken before the segment was dropped.
    const known = tabs.find((it) => it.slug === tab);
    if (!known || isDefaultCategoryTab(known.slug))
      return redirect(categoryTabPath(group.key, tabs[0]!.slug));
    return frame(group.key, <CategoryDetail group={group} tab={known.key} />);
  }

  return frame(
    ACCOUNTS_HOME_KEY,
    <div className="flex flex-col gap-6">
      {/* The way to add something sits on the one screen the reader opens to look at what
          they own, rather than in the sidebar, which is for going places.

          The header pattern is the app's own: title and subtitle on the left, the one
          primary action on the right, `flex-wrap` so the phone stacks them rather than
          squeezing the label. `items-start` is what keeps the button level with the title
          rather than centred against the two lines under it. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* `basis-80` is what decides which line the button lands on: given that base the
            block asks for less than it can have, stays level with the button, and `grow`
            hands it back every pixel the button does not use. On a phone the base no
            longer fits beside the button and `flex-wrap` stacks them. */}
        <div className="min-w-0 grow basis-80">
          <h1 className="font-display text-3xl tracking-tight">{t('accounts.title')}</h1>
          <p className="measure-line mt-1 text-sm text-ink-soft">{t('accounts.subtitle')}</p>
        </div>
        <Link to="/ajouter">
          <Button>
            <IconPlus width={16} height={16} />
            {t('accounts.complete')}
          </Button>
        </Link>
      </div>

      {/* The same block the dashboard leads with, from the same component and the same
          answer: two curves of one wealth, drawn twice, would part company the day one
          of them was corrected. */}
      <WealthCurve window={win} onWindowChange={setWin} />

      <section className="flex flex-col gap-3">
        <h2 className="font-display text-xl tracking-tight">{t('accounts.assetsTitle')}</h2>
        {split.assets.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('accounts.empty')}</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {split.assets.map((group) => (
              <CategoryCard key={group.key} group={group} assetTotal={split.assetTotal} />
            ))}
          </div>
        )}
      </section>

      {/* Under a heading of their own, and never under "Actifs": a debt is not something
          owned, and adding one into a total of assets would understate every share drawn
          above it. The curve at the top of the page is where the two meet. */}
      {split.liabilities.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl tracking-tight">{t('accounts.liabilitiesTitle')}</h2>
          <p className="measure-line text-sm text-ink-soft">{t('accounts.liabilitiesNote')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {split.liabilities.map((group) => (
              <CategoryCard key={group.key} group={group} assetTotal={split.assetTotal} />
            ))}
          </div>
        </section>
      )}
    </div>,
  );
}

/**
 * The wealth curve at the head of the screen, from the one answer the dashboard reads. A
 * component of its own because, while that answer is on the wire, it draws itself as a
 * skeleton from the screen's sample answer, which a block can only do by rendering itself
 * again inside one.
 */
function WealthCurve({
  window: win,
  onWindowChange,
}: {
  window: TimeWindow;
  onWindowChange: (w: TimeWindow) => void;
}) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useDashboardData(win);
  const asGhost = useGhostBlock(isLoading || !data);
  if (asGhost)
    return (
      <GhostBlock label={t('loading')}>
        <WealthCurve window={win} onWindowChange={onWindowChange} />
      </GhostBlock>
    );
  if (!data)
    return (
      <Card className="h-96 animate-rise">
        <Loading label={t('loading')} />
      </Card>
    );
  return (
    <NetWorthOverviewCard
      data={data}
      window={win}
      onWindowChange={onWindowChange}
      chartHeightClass="h-64 sm:h-72"
    />
  );
}

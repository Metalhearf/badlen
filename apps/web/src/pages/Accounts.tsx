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
} from '../components/ghost/GhostPage';
import ghostFixture from '../components/ghost/fixtures/wealth.json';
import { readDefaultWindow } from '../lib/prefs';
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
} from '../components/accounts/categories';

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
 * its own word. `:category` is not a parameter of the route table but one route per
 * category, so the category arrives as a prop: a parameter at the root would take every
 * address the app does not know (see `ACCOUNTS_SECTIONS`).
 *
 * The real-estate category is the one exception and it is not here: it is the only one
 * whose body is not a table of accounts, so `/immobilier` and its tab are routed to
 * `RealEstate` instead. The address is the same shape as every other category's, and its
 * own accounts stay under this screen like every other's.
 *
 * The two shapes naming no tab are one segment short on purpose: a category's first tab
 * writes no segment, so `/investissement` is that category on its Comptes tab rather than
 * a hop towards `/investissement/comptes`, which says the same thing twice. Only the
 * short form is ever written, so one address names that screen; the long form is still
 * answered here, with `replace`.
 *
 * A slug this screen does not recognise is sent to the first tab rather than drawing a
 * panel with nothing in it. That is also what answers a tab an account does not offer:
 * an account with no latent gain has no Fiscalité tab, and its address lands on the
 * first one.
 *
 * The category, the account and the tab are in the address rather than in state, so a
 * reader can be sent a tab of one account, reload on it, and walk back out of it with
 * the browser as well as with the links the screen itself carries. `compte` is what
 * keeps the third segment from being an account id and a tab slug at once.
 *
 * The categories are not framed by a rail beside this panel any more: they are nested
 * under Patrimoine in the sidebar, which is one navigation instead of two. What that
 * gave back, measured on a seeded account: 232px of content width at 1280, and 149px
 * before the first figure at 390. What is left here is the bar of the three readings
 * that cross the envelopes.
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
  const [window, setWindow] = useState<TimeWindow>(readDefaultWindow);

  // The list of accounts, not the dashboard's own abridged copy: this screen needs
  // what a row carries about the freshness of its value, which that copy leaves out.
  const { data: accounts, isLoading: accountsLoading } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  // Asked here and not only by the curve that draws it, so it is already on the wire while
  // the accounts are: the curve is only mounted once they are in.
  useDashboardData(window);
  /* Which tabs an account answers on depends on whether it has a latent tax to
     estimate, and that is read off its lines. Asked for only on the address that opens
     one account, and under the key every other view of that account already uses, so it
     costs no second request. */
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
      <GhostPage fixture={ghostFixture} label={t('loading')}>
        <Accounts category={category} />
      </GhostPage>
    );

  /* Before the first account there are no categories to list, and a curve of nothing
     over a heading reading "Actifs" over nothing says less than one card that names what
     this screen will hold and carries the way to fill it. The same shape every other
     empty page of the app uses. */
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
   * home: what the reader owns, every operation at once, every held line at once.
   *
   * The categories are not here any more. They were a rail beside this panel -- ten
   * entries, 208px of column from `xl` up and 249px of chips on a phone -- and they are
   * nested under Patrimoine in the sidebar now, which is one navigation instead of two.
   * What that gave back, measured on the demonstration: 232px of content width at 1280,
   * and 149px before the first figure at 390.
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
      <GhostFixtureProvider fixture={ghostFixture}>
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

  /* One of the two addresses under this screen that name no category: every operation the
     reader owns, whichever account it moved through. Answered before the categories are
     looked through, since `operations` is deliberately a word no category is keyed on, and
     drawn unconditionally -- unlike the lines below, this view has a first-run card of its
     own that names the way to fill it, so there is nothing to bounce back to the list. */
  if (category === ACCOUNTS_OPERATIONS_KEY) {
    return frame(ACCOUNTS_OPERATIONS_KEY, <OperationsOverview />);
  }

  /* The other one: every held line at once, whichever envelope holds it. `lignes` is
     deliberately a word no category is keyed on either. A reader who holds no line has no
     such tab, so the address goes back to the list rather than drawing a table of nothing
     -- the same answer an empty category gets below. */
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
         shape could ever answer on, and a slug outside it is a slug nobody minted: back to
         the first tab. `own` is what THIS account answers on today, which needs its lines
         -- and while those are still on the wire the address is kept rather than
         redirected, or a reader landing straight on /fiscalite would be bounced off it a
         tenth of a second before the answer that says it exists. */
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
      {/* The way to add something used to be a filled button in the sidebar, above the
          navigation. A sidebar is for going places and this is not a place, so it now
          sits on the one screen the reader opens to look at what they own: the gap it
          names is visible from right here, under the same heading.

          The header pattern is the app's own (`Transactions`): title and subtitle on
          the left, the one primary action on the right, `flex-wrap` so the phone
          stacks them rather than squeezing the label. The `Link` carries no styling of
          its own and the `Button` carries all of it, including the 44px floor under a
          coarse pointer; `items-start` is what keeps the button level with the title
          rather than centred against the two lines under it. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        {/* `basis-80` is what decides which line the button lands on, and it is a
            measured number rather than a taste. The subtitle is 84 characters and asks
            for 540px of them, and the pair wrapped by 32px at 1280 back when a rail of
            categories beside this panel left it 752px. That rail is gone -- the
            categories are in the sidebar -- and the panel is 984px wide at that same
            window, so the pair fits on one line and this number is no longer what
            decides it there. It still is on a narrower window: given a 320px base the
            block asks for less than it can have, stays level with the button, and
            `grow` hands it back every pixel the button does not use. Below 564px of
            panel -- the phone -- the base no longer fits beside the button and
            `flex-wrap` stacks them. */}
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
      <WealthCurve window={window} onWindowChange={setWindow} />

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

      {/* Under a heading of their own, and never under "Actifs": a debt is not
          something owned, and adding one into a total of assets would understate every
          share drawn above it. The curve at the top of the page is where the two meet,
          which is exactly what its gross/net switch is for. */}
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
 * The wealth curve at the head of the screen, from the one answer the dashboard reads.
 *
 * A component of its own for one reason: while that answer is on the wire it draws itself
 * as a skeleton from the screen's sample answer, which a block can only do by rendering
 * itself again inside one. The same curve, the same height, and nothing below it moves
 * when the figure lands.
 */
function WealthCurve({
  window,
  onWindowChange,
}: {
  window: TimeWindow;
  onWindowChange: (w: TimeWindow) => void;
}) {
  const { t } = useTranslation('wealth');
  const { data, isLoading } = useDashboardData(window);
  const asGhost = useGhostBlock(isLoading || !data);
  if (asGhost)
    return (
      <GhostBlock label={t('loading')}>
        <WealthCurve window={window} onWindowChange={onWindowChange} />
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
      window={window}
      onWindowChange={onWindowChange}
      chartHeightClass="h-64 sm:h-72"
    />
  );
}

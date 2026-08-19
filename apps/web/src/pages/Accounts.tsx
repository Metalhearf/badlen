import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TimeWindow } from '@badlen/shared';
import { api } from '../lib/api';
import type { AccountRow } from '../lib/accounts';
import { Button, Card, EmptyState, Loading, TabsRail } from '../components/ui';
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
  ACCOUNTS_OPERATIONS_KEY,
  ACCOUNTS_OPERATIONS_PATH,
  ACCOUNTS_PATH,
  accountTabPath,
  accountTabs,
  accountsRail,
  categoryTabPath,
  categoryTabs,
  holdsAnyLine,
  isDefaultCategoryTab,
  splitAccountsByCategory,
} from '../components/accounts/categories';

/**
 * The accounts screen, built around categories, at /comptes.
 *
 * App.tsx keeps /comptes-v2 and /transactions pointing here, so no bookmark on either
 * address breaks.
 *
 * Seven views behind one component, told apart by the URL:
 *   /comptes                                    the wealth curve, then the categories
 *   /comptes/operations                         every operation at once, filtered and paged
 *   /comptes/lignes                             every held line at once, and its gains
 *   /comptes/:category                          one category, on its first tab
 *   /comptes/:category/transactions             one category, on its second tab
 *   /comptes/:category/compte/:accountId        the same as below, on its first tab
 *   /comptes/:category/compte/:accountId/:tab   one account, on one of its own two tabs
 *
 * The two shapes naming no tab are one segment short on purpose: a category's first tab
 * writes no segment, so `/comptes/investissement` is that category on its Comptes tab
 * rather than a hop towards `/comptes/investissement/comptes`, which says the same word
 * twice. Only the short form is ever written, so one address names that screen;
 * the long form is still answered here, with `replace`, because it is in bookmarks.
 *
 * A slug this screen does not recognise is redirected to the first tab rather than
 * drawing a panel with nothing in it, and that is what keeps three retired addresses
 * working: `/comptes/<categorie>/performance`, `/comptes/<categorie>/analyse` and
 * `/comptes/<categorie>/distribution` were tabs of their own until 2026-08-19 and are
 * rows of the first tab now, so a bookmark on any of them lands on the screen that
 * holds what it was taken for. The same holds one level down, for the same reason and
 * through the same branch.
 *
 * The category, the account and the tab are in the address rather than in state, so a
 * reader can be sent a tab of one account, reload on it, and walk back out of it with
 * the browser as well as with the links the screen itself carries. `compte` is what
 * keeps the fourth segment from being an account id and a tab slug at once.
 *
 * Every one of them is framed by the same rail, which is why it is drawn here and not in
 * any of them: it is what makes them one screen rather than seven. Without it, leaving
 * the bottom of a crypto account for the livrets is a climb back to the list and a
 * descent from it; the rail is the shortcut, and it costs no address -- every entry is a
 * link to one of the addresses above, so what it reaches stays shareable, reloadable, and
 * behind the browser's own back button.
 */
export function Accounts() {
  const { t } = useTranslation('wealth');
  const { category, accountId, tab } = useParams();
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
   * The rail, and the view of the moment beside it. `selected` is the entry the panel
   * belongs to, which is read off the address like everything else on this screen: a
   * reader who reloads on a tab of an account lands with that account's category lit,
   * and one who presses the browser's back button watches the lit entry follow.
   *
   * The panel is `min-w-0` because the views it holds carry tables of figures, and a
   * flex child that will not shrink pushes the whole page sideways. The rail is sticky
   * from `xl` up, where it is a column: a crypto account with forty lines is several
   * screens tall, and a shortcut that scrolls off the top is a shortcut the reader has
   * to scroll back up to use, which is the climb this exists to remove.
   */
  const frame = (selected: string, panel: ReactNode) => (
    <div className="flex flex-col gap-4 xl:flex-row xl:gap-6">
      <TabsRail
        layout="wrap"
        label={t('accounts.railLabel')}
        /* The icon accompanies the name, it never replaces it: the label is the same
           string in the column and in the row of chips this becomes below `xl`. Sized
           and marked here rather than in `accountsRail`, which is a list of places and
           holds no markup, and `aria-hidden` because the word beside it already says
           the entry -- a mark read out after its own label is one thing announced
           twice. No colour class, so the icon of the selected entry turns with its
           text instead of staying grey beside it.

           What it costs the fold, measured rather than reasoned: nothing at all from
           640px up, where the chips already sat two to a row and still do (105px at
           768px, 89px at 1024px, the 208px column above `xl`), and two rows on a
           phone, where the rail goes from 153px to 249px at 390px and from 153px to
           201px at 430px. The 190px this component's own `RAIL_LAYOUTS` refuses is
           about the tablet and laptop widths it names, and those are exactly the ones
           that do not move here. Every entry stays visible and nothing scrolls
           sideways, which is what that shape exists to keep. */
        items={accountsRail(split, {
          home: t('accounts.railHome'),
          lines: t('accounts.lines.title'),
          operations: t('accounts.operations.title'),
        }).map(({ icon: Icon, label, ...entry }) => ({
          ...entry,
          label: (
            <>
              <Icon aria-hidden width={17} height={17} className="shrink-0" />
              {label}
            </>
          ),
        }))}
        /* A line between the rail and what it opens, on whichever side the rail is:
           beside the panel from `xl` up, and under the strip below it, where the page
           it sits on already carries a bar of tabs of its own and the two would
           otherwise read as one list of ten. */
        className="max-xl:border-b max-xl:border-line max-xl:pb-3 xl:sticky xl:top-6 xl:self-start xl:border-r xl:border-line xl:pr-2"
      />
      <div role="tabpanel" aria-labelledby={`tab-${selected}`} className="min-w-0 flex-1">
        {panel}
      </div>
    </div>
  );

  // The one address under this screen that is not a category: every held line at once,
  // whichever envelope holds it. Answered before the categories are looked through, since
  // `lignes` is deliberately a word no category is keyed on. A reader who holds no line
  // has no such entry in the rail, so the address goes back to the list rather than
  // drawing a table of nothing -- the same answer an empty category gets below.
  /* The other address under this screen that is not a category: every operation the reader
     owns, whichever account it moved through. Answered before the categories are looked
     through, since `operations` is deliberately a word no category is keyed on, and drawn
     unconditionally -- unlike the lines above it, the view has a first-run card of its own
     that names the way to fill it, so there is nothing to bounce back to the list. */
  if (category === ACCOUNTS_OPERATIONS_KEY) {
    return frame(ACCOUNTS_OPERATIONS_KEY, <OperationsOverview />);
  }

  if (category === ACCOUNTS_LINES_KEY) {
    if (!holdsAnyLine(accounts)) return <Navigate to={ACCOUNTS_PATH} replace />;
    return frame(ACCOUNTS_LINES_KEY, <HeldLinesOverview />);
  }

  if (category) {
    const group = [...split.assets, ...split.liabilities].find((g) => g.key === category);
    // A category nobody has an account in has no card, so this address can only be
    // reached by hand. Back to the list rather than a page explaining a typo.
    if (!group) return <Navigate to={ACCOUNTS_PATH} replace />;

    const tabs = categoryTabs();

    if (accountId) {
      // The account is looked for inside its category rather than in the whole list, so
      // an id borrowed from another category lands on the category it was asked under
      // instead of drawing a compte under a heading it does not belong to.
      const account = group.accounts.find((a) => a.id === accountId);
      if (!account) return <Navigate to={categoryTabPath(group.key, tabs[0]!.slug)} replace />;
      const own = accountTabs(account);
      const onTab = own.find((it) => it.slug === tab);
      // A tab this account can never answer is not drawn, so its address is not one
      // either: it lands on the first tab, like a slug nobody ever minted.
      if (!onTab)
        return <Navigate to={accountTabPath(group.key, account.id, own[0]!.slug)} replace />;
      return frame(group.key, <AccountDetail group={group} account={account} tab={onTab.key} />);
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
      return <Navigate to={categoryTabPath(group.key, tabs[0]!.slug)} replace />;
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
            for 540px of them; the rail beside this panel leaves 752px at 1280, and
            540 + 12 + 232 is 784, so the pair wrapped by 32px on the very width most
            readers are at. Given a 320px base the block asks for less than it can have,
            stays level with the button, and `grow` hands it back every pixel the button
            does not use. Below 564px of panel -- the phone -- the base no longer fits
            beside the button and `flex-wrap` stacks them, which is the same answer as
            before. `measure` still bounds the sentence on a screen wide enough to run
            it past a readable line. */}
        <div className="min-w-0 grow basis-80">
          <h1 className="font-display text-3xl tracking-tight">{t('accounts.title')}</h1>
          <p className="measure mt-1 text-sm text-ink-soft">{t('accounts.subtitle')}</p>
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
          <p className="measure text-sm text-ink-soft">{t('accounts.liabilitiesNote')}</p>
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
 * The older address, /comptes-v2, kept pointing at this one.
 *
 * The same `<Navigate replace>` the other retired addresses in App.tsx use, with one
 * difference: this one has a tail to carry. Five shapes sat under /comptes-v2 -- a
 * category, one of its tabs, an account, one of the account's tabs -- and each of them
 * is in somebody's bookmarks and in the links they were sent, so the whole subtree has
 * to come out on the matching view here rather than on the top of the list. The query
 * and the fragment come along for the same reason.
 */
export function RedirectToAccounts() {
  const rest = useParams()['*'];
  const { search, hash } = useLocation();
  return <Navigate to={`${ACCOUNTS_PATH}${rest ? `/${rest}` : ''}${search}${hash}`} replace />;
}

/**
 * /transactions, the address the ledger of operations had while it was a page of its own,
 * kept pointing at the rail entry that holds it now.
 *
 * The query string is the reason this is a component rather than a bare `<Navigate to>`:
 * that page keeps what the reader is asking the list for in the address and nowhere else
 * (`transactionFilters.ts`), so `/transactions?recherche=plombier&sens=sorties` is a
 * bookmark on one question, and a redirect dropping the tail would answer a different one
 * while looking, from the outside, like it worked. `replace`, so the browser's back button
 * leaves for wherever the reader came from rather than bouncing through the old address.
 */
export function RedirectToOperations() {
  const { search, hash } = useLocation();
  return <Navigate to={`${ACCOUNTS_OPERATIONS_PATH}${search}${hash}`} replace />;
}

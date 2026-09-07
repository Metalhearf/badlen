import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import type { AccountRow } from '../../lib/accounts';
import { PriceFreshnessMark } from '../PriceFreshness';
import { ValueAgeMark } from '../ValueAge';
import { CategorySplit } from './AccountViews';
import { DetailRows } from './DetailRows';
import { MovementsTab } from './MovementsTab';
import { TabbedDetail } from './TabbedDetail';
import { PerformanceTab } from './PerformanceTab';
import { AnalysisTab } from './AnalysisTab';
import { AssetsTable } from './AssetsTable';
import { accountsAsAssets } from './assets';
import { useAccountVariations } from './performance';
import {
  ACCOUNTS_PATH,
  categoryRows,
  categoryTabPath,
  categoryTabs,
  isDefaultCategoryTab,
  LISTS_ACCOUNTS,
  type AccountCategoryGroup,
  type CategoryTabKey,
} from './categories';

/**
 * One category, opened: what it is worth, and the tabs it answers on.
 *
 * A link back to the section's home above the heading, and it is new: the way out used
 * to be the rail this panel sat beside, which led with that home and was on screen at
 * every width. The rail is gone -- its categories are in the sidebar now -- and on a
 * phone that sidebar is a drawer, so without this link leaving a category meant opening
 * the drawer first.
 *
 * Two tabs, at every category: what it holds, and what has moved through it. The three
 * that used to sit between them are the rows of the first one now (`DetailRows`), and
 * which of those are drawn depends on the category and on nothing written down about it:
 * `categoryRows` asks the accounts filed here whether the two optional rows have anything
 * to work from. A category of comptes courants therefore has no fee scanner at all, rather
 * than one explaining that a current account has no ongoing charge, and it will grow one
 * the day one of its accounts holds a security.
 */
export function CategoryDetail({
  group,
  tab,
}: {
  group: AccountCategoryGroup;
  tab: CategoryTabKey;
}) {
  const { t } = useTranslation('wealth');

  return (
    <TabbedDetail
      back={{ to: ACCOUNTS_PATH, label: t('accounts.backToWealth') }}
      title={group.label}
      subtitle={t('accounts.accountCount', { count: group.accounts.length })}
      amount={group.total}
      tabs={categoryTabs(group.key).map((it) => ({
        key: it.key,
        slug: it.slug,
        label: t(`accounts.tab.${it.labelKey}`),
        to: categoryTabPath(group.key, it.slug),
        end: isDefaultCategoryTab(it.slug),
      }))}
      tab={tab}
    >
      <CategoryPanel group={group} tab={tab} />
    </TabbedDetail>
  );
}

/**
 * The panel behind one tab of the category.
 *
 * A `switch` returning `ReactElement` rather than a chain of ternaries ending on a
 * fallback: with every tab built, a fallback would be a branch nothing can reach, and
 * the day a third key is added to `CategoryTabKey` it would silently draw the second
 * one's panel under the new name. Here the compiler refuses the file until the new key
 * has an answer, which is the same bargain the route inventories in the API make.
 */
function CategoryPanel({
  group,
  tab,
}: {
  group: AccountCategoryGroup;
  tab: CategoryTabKey;
}): ReactElement {
  switch (tab) {
    case 'assets': {
      const rows = categoryRows(group.accounts);
      return (
        <DetailRows
          // The same component the account one level down draws, on the same rule: what
          // this pot did once what its owner paid into it is taken back out.
          performance={<PerformanceTab scope={{ kind: 'category', categoryKey: group.key }} />}
          /* The same card as one level down, holding the same two readings behind the
             same selector: a category divides into its accounts, or into their sectors. */
          distribution={rows.distribution ? <CategorySplit group={group} /> : null}
          contents={<AccountList group={group} />}
          // And the same again for what the pot costs to hold and what it is made of.
          analysis={
            rows.analysis ? (
              <AnalysisTab scope={{ kind: 'category', categoryKey: group.key }} />
            ) : null
          }
        />
      );
    }
    case 'transactions':
      // The whole category as one perimeter: the movements of every account it holds,
      // interleaved in one calendar rather than listed account by account. That is the
      // question a reader asks of a category, and the route takes a set for that reason.
      return <MovementsTab accounts={group.accounts} />;
    /* A category offers neither of these two: `categoryTabs` never returns them, and
       `Accounts` sends a slug a perimeter does not answer back to its first tab. Both are
       here because the switch is exhaustive over the key, which is what refuses this file
       the day a level is given a tab nobody wired. */
    case 'fiscal':
    case 'settings':
      return <MovementsTab accounts={group.accounts} />;
  }
}

/**
 * The accounts of the category, as a table of assets.
 *
 * What each account carries is here rather than one line down: its share of the category,
 * its value, what it has gained since it was bought and what it has done since January.
 * A list of names and amounts would make the reader open five accounts to learn what one
 * screen can say, which is the same argument the category cards one level up are built on.
 *
 * Archived accounts are listed with the rest, faded and badged, because the total above
 * counts them: hiding them would leave a heading claiming a figure the rows below do not
 * add up to. They open like any other, an account being closed being a reason to read its
 * lines rather than a reason to be unable to.
 */
function AccountList({ group }: { group: AccountCategoryGroup }) {
  const { t } = useTranslation('wealth');
  // Year to date, because that is the column the reference names and the window a reader
  // compares accounts over. The tab beside this one is where any other window is chosen.
  const { data } = useAccountVariations('ytd');

  const rows = useMemo(() => {
    const moved = new Map((data?.accounts ?? []).map((it) => [it.accountId, it]));
    return accountsAsAssets(group.accounts, group.key, moved);
  }, [group, data]);

  return (
    <AssetsTable
      rows={rows}
      label={t('accounts.tab.accounts')}
      holds={LISTS_ACCOUNTS}
      storageKey="badlen:accounts:assets:category"
      emptyLabel={t('accounts.categoryEmpty')}
      valueNote={(row) => <AccountValueNote account={row.id} accounts={group.accounts} />}
    />
  );
}

/**
 * Why an account's figure is what it is, when that is worth a word: a price nobody
 * refreshed, or a balance somebody typed months ago. The same two marks the table this
 * screen replaced carried, for the same reason -- neither may read as current.
 */
function AccountValueNote({ account, accounts }: { account: string; accounts: AccountRow[] }) {
  const a = accounts.find((it) => it.id === account);
  if (!a) return null;
  return (
    <>
      <PriceFreshnessMark
        pricing={{
          pricedHoldings: a.pricedHoldings,
          unpricedHoldings: a.unpricedHoldings,
          asOf: a.priceAsOf,
          asOfByKind: a.priceAsOfByKind,
          foreignCurrency: a.foreignCurrency,
        }}
      />
      {/* A `span` and not a `div`: this hangs inside the value cell of the table and
          inside the amount of a record, both of which are phrasing content, and a block
          element there is one the browser closes early. */}
      {a.balanceAsOf && (
        <span className="block">
          <ValueAgeMark date={a.balanceAsOf} />
        </span>
      )}
    </>
  );
}

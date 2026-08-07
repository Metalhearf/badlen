import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { compareAmounts } from '@badlen/shared';
import { Card } from '../ui';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { accountTypeLabel } from '../../lib/assetClasses';
import type { AccountRow } from '../../lib/accounts';
import { AccountColorDot, ArchivedBadge } from '../accountsTable';
import { PriceFreshnessMark } from '../PriceFreshness';
import { ValueAgeMark } from '../ValueAge';
import { IconArrowRight } from '../icons';
import { CategoryDistribution } from './DistributionTab';
import { MovementsTab } from './MovementsTab';
import { PendingTab, TabbedDetail } from './TabbedDetail';
import { PerformanceTab } from './PerformanceTab';
import {
  ACCOUNTS_V2_PATH,
  CATEGORY_TABS,
  accountTabPath,
  accountTabs,
  categoryTabPath,
  type AccountCategoryGroup,
  type CategoryTabKey,
} from './categories';

/**
 * One category, opened: what it is worth, and the five tabs it answers on.
 *
 * Only the first tab is built. The other four are drawn, named and reachable by URL
 * because they are the shape of the screen rather than a promise about it, and each
 * says in one sentence what it will hold and that nothing is computed yet. What they
 * deliberately do not do is show a placeholder chart or a "coming soon": on a screen
 * of figures, a drawing that means nothing is worse than an empty panel, because the
 * reader has no way of knowing it means nothing.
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
      back={{ to: ACCOUNTS_V2_PATH, label: t('v2.back') }}
      title={group.label}
      subtitle={t('v2.accountCount', { count: group.accounts.length })}
      amount={group.total}
      tabs={CATEGORY_TABS.map((it) => ({
        key: it.key,
        slug: it.slug,
        label: t(`v2.tab.${it.key}`),
        to: categoryTabPath(group.key, it.slug),
      }))}
      tab={tab}
    >
      {tab === 'assets' ? (
        <AccountList group={group} />
      ) : tab === 'performance' ? (
        // The same component the account one level down draws, on the same rule: what
        // this pot did once what its owner paid into it is taken back out.
        <PerformanceTab scope={{ kind: 'category', categoryKey: group.key }} />
      ) : tab === 'transactions' ? (
        // The whole category as one perimeter: the movements of every account it holds,
        // interleaved in one calendar rather than listed account by account. That is the
        // question a reader asks of a category, and the route takes a set for that reason.
        <MovementsTab accounts={group.accounts} />
      ) : tab === 'distribution' ? (
        <CategoryDistribution group={group} />
      ) : (
        <PendingTab what={t(`v2.pendingWhat.${tab}`)} />
      )}
    </TabbedDetail>
  );
}

/**
 * The accounts of the category, one line each, largest first, and each one a way in.
 *
 * A list and not a table, and that is the point rather than a shortcut: the table on
 * the older screen is 42rem wide at its narrowest and cuts amounts in half on a
 * phone. Here the identity of the account may wrap and the amount may not, so the
 * figure stays whole at 390px and the line grows downwards instead of sideways.
 *
 * Archived accounts are listed with the rest, faded and badged, because the total
 * above counts them: hiding them behind a filter would leave a heading claiming a
 * figure the rows below do not add up to. They open like any other: an account being
 * closed is a reason to read its lines, not a reason to be unable to.
 */
function AccountList({ group }: { group: AccountCategoryGroup }) {
  const { t } = useTranslation('wealth');

  if (group.accounts.length === 0) {
    return <p className="text-sm text-ink-soft">{t('v2.categoryEmpty')}</p>;
  }

  return (
    <Card className="!p-0">
      <ul>
        {group.accounts.map((a) => (
          <li key={a.id} className="border-b border-line last:border-0">
            <AccountLink account={a} categoryKey={group.key} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** One account of the category, as the whole width of its own click target. */
function AccountLink({ account: a, categoryKey }: { account: AccountRow; categoryKey: string }) {
  const details = [accountTypeLabel(a.type), a.institution].filter(Boolean).join(' · ');
  return (
    <Link
      to={accountTabPath(categoryKey, a.id, accountTabs(a.type)[0]!.slug)}
      className={`flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand ${
        a.archived ? 'opacity-55' : ''
      }`}
    >
      <div className="min-w-0">
        <p className="break-words font-medium">
          <AccountColorDot assetClass={a.assetClass} />
          {a.name}
          {a.archived && <ArchivedBadge />}
        </p>
        <p className="mt-0.5 text-xs text-ink-faint">{details}</p>
      </div>
      <div className="flex shrink-0 items-start gap-2">
        <div
          className={`text-right tnum font-medium ${
            compareAmounts(a.valueEur, '0') < 0 ? 'text-negative' : ''
          }`}
        >
          <Money>{formatEur(a.valueEur)}</Money>
          {/* The same two qualifiers the older table carries, for the same reason: a
              figure resting on a price nobody refreshed, or on a balance somebody typed
              months ago, must not read as current. */}
          <PriceFreshnessMark
            pricing={{
              pricedHoldings: a.pricedHoldings,
              unpricedHoldings: a.unpricedHoldings,
              asOf: a.priceAsOf,
              asOfByKind: a.priceAsOfByKind,
              foreignCurrency: a.foreignCurrency,
            }}
          />
          {a.balanceAsOf && (
            <div>
              <ValueAgeMark date={a.balanceAsOf} />
            </div>
          )}
        </div>
        <IconArrowRight width={16} height={16} className="mt-0.5 shrink-0 text-ink-faint" />
      </div>
    </Link>
  );
}

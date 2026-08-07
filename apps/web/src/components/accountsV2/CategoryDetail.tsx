import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { compareAmounts } from '@badlen/shared';
import { Card, TabsBar } from '../ui';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { accountTypeLabel } from '../../lib/assetClasses';
import { AccountColorDot, ArchivedBadge } from '../accountsTable';
import { PriceFreshnessMark } from '../PriceFreshness';
import { ValueAgeMark } from '../ValueAge';
import { IconArrowLeft } from '../icons';
import {
  ACCOUNTS_V2_PATH,
  CATEGORY_TABS,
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
  const tabLabels: Record<CategoryTabKey, string> = {
    assets: t('v2.tab.assets'),
    performance: t('v2.tab.performance'),
    analysis: t('v2.tab.analysis'),
    transactions: t('v2.tab.transactions'),
    distribution: t('v2.tab.distribution'),
  };

  return (
    <div className="flex flex-col gap-6">
      {/* The way back, above the heading and reachable from the keyboard: a reader who
          opened a category from the list must not need the browser's own button to
          leave it. The padding is what makes it 44px tall for a thumb, and the
          negative margins put the text back where it would sit without it. */}
      <Link
        to={ACCOUNTS_V2_PATH}
        className="-mx-2 -my-3 inline-flex items-center gap-1.5 self-start px-2 py-3 text-sm text-ink-soft hover:text-ink"
      >
        <IconArrowLeft width={16} height={16} />
        {t('v2.back')}
      </Link>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div>
          <h1 className="font-display text-3xl tracking-tight">{group.label}</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {t('v2.accountCount', { count: group.accounts.length })}
          </p>
        </div>
        <p
          className={`tnum font-display text-2xl tracking-tight ${
            compareAmounts(group.total, '0') < 0 ? 'text-negative' : ''
          }`}
        >
          <Money>{formatEur(group.total)}</Money>
        </p>
      </div>

      <TabsBar
        items={CATEGORY_TABS.map((it) => ({
          key: it.key,
          label: tabLabels[it.key],
          to: categoryTabPath(group.key, it.slug),
        }))}
      />

      <div role="tabpanel" aria-label={tabLabels[tab]}>
        {tab === 'assets' ? (
          <AccountList group={group} />
        ) : (
          <PendingTab what={t(`v2.pendingWhat.${tab}`)} />
        )}
      </div>
    </div>
  );
}

/**
 * The accounts of the category, one line each, largest first.
 *
 * A list and not a table, and that is the point rather than a shortcut: the table on
 * the older screen is 42rem wide at its narrowest and cuts amounts in half on a
 * phone. Here the identity of the account may wrap and the amount may not, so the
 * figure stays whole at 390px and the line grows downwards instead of sideways.
 *
 * Archived accounts are listed with the rest, faded and badged, because the total
 * above counts them: hiding them behind a filter would leave a heading claiming a
 * figure the rows below do not add up to.
 */
function AccountList({ group }: { group: AccountCategoryGroup }) {
  const { t } = useTranslation('wealth');

  if (group.accounts.length === 0) {
    return <p className="text-sm text-ink-soft">{t('v2.categoryEmpty')}</p>;
  }

  return (
    <Card className="!p-0">
      <ul>
        {group.accounts.map((a) => {
          const typeLabel = accountTypeLabel(a.type);
          const details = [typeLabel, a.institution].filter(Boolean).join(' · ');
          return (
            <li
              key={a.id}
              className={`flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-0 ${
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
              <div
                className={`shrink-0 text-right tnum font-medium ${
                  compareAmounts(a.valueEur, '0') < 0 ? 'text-negative' : ''
                }`}
              >
                <Money>{formatEur(a.valueEur)}</Money>
                {/* The same two qualifiers the older table carries, for the same
                    reason: a figure resting on a price nobody refreshed, or on a
                    balance somebody typed months ago, must not read as current. */}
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
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** A tab that exists, is named, and says what it will hold and that it holds none of it yet. */
function PendingTab({ what }: { what: string }) {
  const { t } = useTranslation('wealth');
  return (
    <Card>
      <p className="max-w-prose text-sm text-ink-soft">{t('v2.pending', { what })}</p>
    </Card>
  );
}

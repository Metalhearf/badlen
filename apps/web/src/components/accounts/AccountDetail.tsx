import { useMemo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { compareAmounts, hasCashPocket } from '@badlen/shared';
import { accountTypeLabel } from '../../lib/assetClasses';
import type { AccountRow } from '../../lib/accounts';
import type { PositionRow } from '../../lib/positions';
import { formatEur } from '../../lib/format';
import { MoneyText } from '../../lib/privacy';
import { PriceFreshnessMark } from '../PriceFreshness';
import { ValueAgeMark } from '../ValueAge';
import { AccountContents } from './AccountContents';
import { AccountSettingsTab } from './AccountSettingsTab';
import { AccountSplit } from './AccountViews';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import type { PositionsData } from '../../lib/positions';
import { FiscalEstimate, hasFiscalEstimate } from './FiscalEstimate';
import { DetailRows } from './DetailRows';
import { MovementsTab } from './MovementsTab';
import { TabbedDetail } from './TabbedDetail';
import { PerformanceTab } from './PerformanceTab';
import { AnalysisTab } from './AnalysisTab';
import {
  accountRows,
  accountTabPath,
  accountTabs,
  categoryTabPath,
  categoryTabs,
  type AccountCategoryGroup,
  type CategoryTabKey,
} from './categories';

/**
 * One account, opened: what it is worth, what it holds, and the tabs it answers on.
 *
 * The level below a category, and deliberately the same screen: a reader following a
 * total down from the categories to Actions & Fonds to their PEA finds one bar in one
 * place all the way, which is the whole reason the frame is a component and not a
 * layout repeated twice. What changes here is what the first tab is called, since it
 * lists what this one account holds rather than a list of accounts; which rows that tab
 * draws, an account with no lines inside it having neither a ring nor an analysis, which
 * `accountRows` decides and says; and that it is somewhere to act rather than only to
 * read.
 *
 * The way back names the category rather than the list, and it is the one level that
 * still carries one: the sidebar reaches the section's home and every category directly,
 * so what it does not name is the step from an account to the category it is filed in.
 * The category itself carries one all the same, back to the section's home, since the
 * account it holds is the deeper of the two.
 */
export function AccountDetail({
  group,
  account,
  tab,
}: {
  group: AccountCategoryGroup;
  account: AccountRow;
  tab: CategoryTabKey;
}) {
  const { t } = useTranslation('wealth');
  const details = [accountTypeLabel(account.type), account.institution].filter(Boolean).join(' · ');
  /* Whether this account gets a Fiscalité tab, decided here because this is where its
     lines can be read, and answered by the same call the tab's own panel makes. From the
     cache in the ordinary case: the first tab asks the very same query. */
  const { data: positions } = useQuery({
    queryKey: qk.positions(),
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  const lines = useMemo(
    () => (positions?.positions ?? []).filter((p) => p.accountId === account.id),
    [positions, account.id],
  );
  const taxable = hasFiscalEstimate(lines, account.type, account.openedAt);
  // The cash part of the figure, and only when there is one to name: an account with no
  // pocket sends null, and a pocket nobody has put anything in sends a zero that is a
  // fact about the envelope rather than a caveat about the amount.
  const cash =
    hasCashPocket(account.type) && account.cashEur && compareAmounts(account.cashEur, 0) !== 0
      ? account.cashEur
      : null;

  return (
    <TabbedDetail
      back={{
        to: categoryTabPath(group.key, categoryTabs(group.key)[0]!.slug),
        label: t('accounts.backToCategory', { category: group.label }),
      }}
      title={account.name}
      subtitle={details}
      amount={account.valueEur}
      note={
        <>
          {/* Both qualifiers the list one level up carries, kept beside the figure they
              qualify: this is the screen where the reader decides whether to type a new
              value, so the reason to do so belongs next to the value. */}
          <PriceFreshnessMark
            pricing={{
              pricedHoldings: account.pricedHoldings,
              unpricedHoldings: account.unpricedHoldings,
              asOf: account.priceAsOf,
              asOfByKind: account.priceAsOfByKind,
              foreignCurrency: account.foreignCurrency,
            }}
          />
          {/* How old the stated figure is, and -- on an envelope that holds cash --
              what of the amount above it is. The two belong on one line: alone under a
              PEA worth 47 000 EUR, "il y a 11 jours" reads as an age for the whole
              figure, when it is the age of the 312 EUR waiting inside it. Naming the
              cash first is what gives the age something to be the age of. */}
          {account.balanceAsOf && (
            <div className={cash === null ? undefined : 'text-ink-soft'}>
              {cash !== null && (
                <>
                  <MoneyText>
                    {t('accounts.cash.share', { amount: formatEur(cash) })}
                  </MoneyText>{' '}
                </>
              )}
              <ValueAgeMark date={account.balanceAsOf} />
            </div>
          )}
        </>
      }
      tabs={accountTabs(account, { taxable }).map((it) => ({
        key: it.key,
        slug: it.slug,
        label: t(`accounts.tab.${it.labelKey}`),
        to: accountTabPath(group.key, account.id, it.slug),
      }))}
      tab={tab}
    >
      <AccountPanel account={account} tab={tab} lines={lines} />
    </TabbedDetail>
  );
}

/**
 * The panel behind one tab of the account.
 *
 * Exhaustive over the two keys for the same reason the category's own panel is: with
 * both built, a fallback would be a branch nothing can reach, and the day a third key
 * is added it would silently draw the second one's panel under the new name.
 */
function AccountPanel({
  account,
  tab,
  lines,
}: {
  account: AccountRow;
  tab: CategoryTabKey;
  lines: PositionRow[];
}): ReactElement {
  switch (tab) {
    case 'assets': {
      const rows = accountRows(account);
      return (
        <DetailRows
          // The category's own first tab draws this same component: one account and the
          // category it sits in are the same question a scale apart, and a reader who has
          // read the figure at one level must not have to learn it again at the other.
          performance={
            <PerformanceTab
              scope={{ kind: 'account', accountId: account.id, accountType: account.type }}
            />
          }
          /* Two readings of one question, behind a selector: the ring over the lines, and
             the sectors those same lines are in. See `AccountViews`. */
          distribution={rows.distribution ? <AccountSplit account={account} /> : null}
          contents={<AccountContents account={account} />}
          // The category draws this one too, for the same reason: the cost of holding a
          // pot and what it is made of are one question at either scale.
          analysis={
            rows.analysis ? (
              <AnalysisTab scope={{ kind: 'account', accountId: account.id }} />
            ) : null
          }
        />
      );
    }
    case 'transactions':
      // A perimeter of one, through the same component the category above uses: the two
      // levels ask the same question of the same route, and the only difference is how
      // many accounts the answer is about.
      return <MovementsTab accounts={[account]} />;
    // The estimate is not a fact about today, so it is not a reading of the curve of what
    // the account did: it is a question of its own, and it gets a tab.
    case 'fiscal':
      return (
        /* The rates it applies are the account's own: the shipped table, with whatever the
           reader corrected on the card at the foot of the Réglages tab laid over them. */
        <FiscalEstimate
          lines={lines}
          type={account.type}
          openedAt={account.openedAt}
          rates={account}
          archived={account.archived}
        />
      );
    case 'settings':
      return <AccountSettingsTab account={account} />;
  }
}

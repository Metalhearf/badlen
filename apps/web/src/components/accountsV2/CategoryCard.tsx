import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { compareAmounts, progressRatio } from '@badlen/shared';
import { formatEur, formatPercent } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { CATEGORY_COLOR } from '../../lib/assetClasses';
import { IconArrowRight } from '../icons';
import { CATEGORY_TABS, categoryTabPath, type AccountCategoryGroup } from './categories';

/**
 * A share of the assets, in whole percent, except when whole percent would call it
 * nothing. A 1 000 € wallet next to 375 000 € of everything else is 0.27 % and the
 * card said "0 % des actifs" over a bar that was visibly not empty: the reader is
 * being told the category weighs nothing while being shown that it does. One decimal
 * below the percent buys the honest figure and costs a character on six cards in a
 * hundred.
 */
function sharePercent(ratio: number): string {
  const pct = ratio * 100;
  return formatPercent(pct, pct < 1 ? 1 : 0);
}

/**
 * One category, as a card the whole of which is the click target.
 *
 * It is meant to be worth reading before it is opened, which is why the figure and
 * the count are on it rather than behind it: the reason for grouping accounts at all
 * is to see the health of the group, and a card carrying only a name would make the
 * reader open five of them to learn what one screen could have said.
 *
 * `assetTotal` is what the share is a share of, and it is passed in rather than
 * derived here so that every card on the screen divides by the same denominator.
 * Null share for a category worth nothing or less: a bar cannot draw a share of
 * assets for something that is not adding to them, and a 0 % bar would claim it did.
 */
export function CategoryCard({
  group,
  assetTotal,
}: {
  group: AccountCategoryGroup;
  assetTotal: string;
}) {
  const { t } = useTranslation('wealth');
  const color = CATEGORY_COLOR[group.key] ?? 'var(--c-other)';
  const sign = compareAmounts(group.total, '0');
  const ratio = sign > 0 ? progressRatio(group.total, assetTotal) : null;

  return (
    <Link
      to={categoryTabPath(group.key, CATEGORY_TABS[0].slug)}
      className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <div className="flex items-start justify-between gap-2">
        {/* `min-w-0` on the text side and `shrink-0` on the arrow: without both, a long
            category name pushes the arrow off a 390px card instead of wrapping. */}
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: color }}
            aria-hidden
          />
          <span className="font-medium">{group.label}</span>
        </div>
        <IconArrowRight width={16} height={16} className="mt-0.5 shrink-0 text-ink-faint" />
      </div>

      <p
        className={`tnum truncate font-display text-2xl tracking-tight ${
          sign < 0 ? 'text-negative' : ''
        }`}
      >
        <Money>{formatEur(group.total)}</Money>
      </p>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs text-ink-faint">
        <span>{t('v2.accountCount', { count: group.accounts.length })}</span>
        {ratio !== null && (
          <span className="tnum">{t('v2.shareOfAssets', { pct: sharePercent(ratio) })}</span>
        )}
      </div>

      {/* The share as a length as well as a figure, so the categories can be compared
          by eye down the column. Hidden from the reading order: it says nothing the
          line above has not already said in words. */}
      {ratio !== null && (
        <span aria-hidden className="block h-1 rounded-full bg-surface-2">
          <span
            className="block h-1 rounded-full"
            style={{ width: `${ratio * 100}%`, background: color }}
          />
        </span>
      )}
    </Link>
  );
}

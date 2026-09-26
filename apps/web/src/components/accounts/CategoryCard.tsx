import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { compareAmounts, progressRatio } from '@badlen/shared';
import { formatEur, formatPercent } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { CATEGORY_COLOR } from '../../lib/assetClasses';
import { CATEGORY_ICON, IconArrowRight } from '../icons';
import { SegmentedBar } from '../SegmentedBar';
import { categoryTabPath, categoryTabs, type AccountCategoryGroup } from '../../lib/wealthScreen';

/**
 * A share of the assets, in whole percent, except when whole percent would call it nothing:
 * "0 % des actifs" over a bar that is visibly not empty tells the reader the category
 * weighs nothing while showing them that it does.
 */
function sharePercent(ratio: number): string {
  const pct = ratio * 100;
  return formatPercent(pct, pct < 1 ? 1 : 0);
}

/**
 * One category, as a card the whole of which is the click target. The figure and the count
 * are on it rather than behind it: the reason for grouping accounts is to see the health
 * of the group, and a card carrying only a name would make the reader open five of them.
 *
 * `assetTotal` is passed in rather than derived here, so every card on the screen divides
 * by the same denominator. Null share for a category worth nothing or less: a bar cannot
 * draw a share of assets for something that is not adding to them.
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
  // Same fallback pair as the colour: a category the API grows and the web app has not
  // been told about yet is "something else", drawn and coloured as such.
  const Icon = CATEGORY_ICON[group.key] ?? CATEGORY_ICON.autre!;
  const sign = compareAmounts(group.total, '0');
  const ratio = sign > 0 ? progressRatio(group.total, assetTotal) : null;

  return (
    <Link
      to={categoryTabPath(group.key, categoryTabs(group.key)[0]!.slug)}
      className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <div className="flex items-start justify-between gap-2">
        {/* `min-w-0` on the text side and `shrink-0` on the arrow: without both, a long
            category name pushes the arrow off a 390px card instead of wrapping. */}
        <div className="flex min-w-0 items-center gap-2">
          {/* Uncoloured: the hue is on the bar, and an icon tinted with it would spend the
              colour twice while reading worse on the paler skins. */}
          <Icon width={17} height={17} className="mt-px shrink-0 text-ink-soft" />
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
        <span>{t('accounts.accountCount', { count: group.accounts.length })}</span>
        {ratio !== null && (
          <span className="tnum">{t('accounts.shareOfAssets', { pct: sharePercent(ratio) })}</span>
        )}
      </div>

      {/* The share as a length as well as a figure, so the categories can be compared
          by eye down the column. Still the share of the assets and nothing else: the
          bar changed how it is drawn, not what it measures. A category worth nothing or
          less has no bar at all, rail included — Passifs is not a share of the assets,
          and an empty rail under it would read as a share of zero. */}
      {ratio !== null && <SegmentedBar pct={ratio * 100} color={color} />}
    </Link>
  );
}

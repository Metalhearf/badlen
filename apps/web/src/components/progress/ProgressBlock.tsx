import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TierRing, tierMedal } from './TierRing';
import { RailTip } from '../HoverCard';
import { useAchievements } from '../../lib/achievements';

/**
 * Progress chip, right under the brand so it is the first thing seen: the mark of
 * the tier currently being worked on, how far along it is as an arc, its name, and
 * the share done as a figure.
 *
 * It once carried a second line reading "4/7 of tier 1". That went, and stays gone:
 * it drew the arc a second time in words and named the tier twice, on every page of
 * the app. What replaced it says something the arc cannot. The word above the name
 * says what the chip is about, which a tier name on its own never did, and the
 * percentage is exact where an arc is only an impression. Two short lines, both
 * shorter than the ring is tall, so the chip does not grow.
 *
 * Collapses to the ring alone in the narrow sidebar; the mobile drawer renders the
 * expanded shape.
 */
export function ProgressBlock({
  collapsed = false,
  onNavigate,
  className,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  className?: string;
}) {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  if (!data) return null;

  // The tier in progress, or the last one once everything is earned.
  const tier = data.tiers.find((x) => !x.complete) ?? data.tiers[data.tiers.length - 1];
  if (!tier) return null;
  const pct = tier.total ? (tier.done / tier.total) * 100 : 0;

  const chip = (
    <Link
      to="/progression"
      onClick={onNavigate}
      // Folded, the ring is the whole of the chip and the medal inside it is hidden
      // from the accessibility tree, so this is the link's only name. It used to be a
      // `title`, which drew the browser's own tooltip in the system font beside a rail
      // that now says its names in the app's card; `RailTip` below draws this one.
      aria-label={collapsed ? t('title') : undefined}
      className={clsx(
        // Folded, ring and padding come to 42px square, two short of the floor.
        'flex items-center gap-2.5 rounded-[var(--radius-sm)] border border-line transition-colors hover:border-line-strong hover:bg-surface-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        // `w-full` folded because the chip is no longer a block-level child of the
        // sidebar's column: it sits inside `RailTip`'s wrapper, whose items are as
        // wide as their contents, and the chip was as wide as the rail.
        collapsed ? 'w-full justify-center p-1.5' : 'px-2.5 py-2',
        className,
      )}
    >
      <TierRing pct={pct} size={collapsed ? 30 : 34} stroke={3}>
        {/* Left under the 12px text floor on purpose: this is the tier's medal, a
            glyph sized to the ring it sits inside and `aria-hidden` because the
            name beside it already says which tier this is. Nothing here is read,
            so there is no reading size to hold to, and the ring is 34px across. */}
        <span className="text-[0.7rem] leading-none" aria-hidden>
          {tierMedal(tier.tier)}
        </span>
      </TierRing>
      {!collapsed && (
        <span className="flex min-w-0 flex-1 flex-col">
          {/* The figure rides with the label rather than with the name: both are
              about the progression, and it leaves the name a line of its own, which
              is what keeps the longest of them off the ellipsis. Rounded, because
              the chip is a glance and the page it links to carries the exact count;
              `tnum` so it does not jitter as the share moves. */}
          <span className="flex items-baseline gap-1.5 text-[0.65rem] font-semibold uppercase leading-tight tracking-wider text-ink-faint max-md:text-xs">
            <span className="min-w-0 flex-1 truncate">{t('title')}</span>
            <span className="shrink-0 tnum">{t('percent', { pct: Math.round(pct) })}</span>
          </span>
          <span className="min-w-0 truncate text-xs font-medium text-ink">
            {t(`tiers.${tier.tier}.name`)}
          </span>
        </span>
      )}
    </Link>
  );

  // Only folded, for the reason the sidebar's entries give: open, the chip spells
  // "Progression" out on its own first line.
  return collapsed ? <RailTip label={t('title')}>{chip}</RailTip> : chip;
}

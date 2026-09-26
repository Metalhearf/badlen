import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TierRing, tierMedal } from './TierRing';
import { RailTip } from '../HoverCard';
import { useAchievements } from '../../lib/achievements';

/**
 * Progress chip, right under the brand so it is the first thing seen: the mark of the tier
 * being worked on, how far along it is as an arc, its name, and the share done as a figure.
 *
 * Two short lines, both shorter than the ring is tall, so the chip does not grow, and
 * neither of them draws the arc a second time in words: the word above the name says what
 * the chip is about, and the percentage is exact where an arc is only an impression.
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
      // Folded, the ring is the whole of the chip and the medal inside it is hidden from
      // the accessibility tree, so this is the link's only name. `RailTip` below draws it.
      aria-label={collapsed ? t('title') : undefined}
      className={clsx(
        // Folded, ring and padding come to 42px square, two short of the floor.
        'flex items-center gap-2.5 rounded-[var(--radius-sm)] border border-line transition-colors hover:bg-surface-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        // `w-full` folded because the chip is no longer a block-level child of the
        // sidebar's column: it sits inside `RailTip`'s wrapper, whose items are as
        // wide as their contents, and the chip was as wide as the rail.
        collapsed ? 'w-full justify-center p-1.5' : 'px-2.5 py-2',
        className,
      )}
    >
      <TierRing pct={pct} size={collapsed ? 30 : 34} stroke={3}>
        {/* Left under the phone text floor on purpose: this is the tier's medal, a glyph
            sized to the ring it sits inside and `aria-hidden` because the name beside it
            already says which tier this is. Nothing here is read. */}
        <span className="text-[0.7rem] leading-none" aria-hidden>
          {tierMedal(tier.tier)}
        </span>
      </TierRing>
      {!collapsed && (
        <span className="flex min-w-0 flex-1 flex-col">
          {/* The figure rides with the label rather than with the name, which leaves the
              name a line of its own and keeps the longest of them off the ellipsis.
              Rounded, the chip being a glance and the page it links to carrying the exact
              count; `tnum` so it does not jitter as the share moves. */}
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

import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TierRing, tierMedal } from './TierRing';
import { useAchievements } from '../../lib/achievements';

/**
 * Progress chip, right under the brand so it is the first thing seen: the mark of
 * the tier currently being worked on, how far along it is as an arc, and its name.
 * Nothing else. It used to carry a second line reading "4/7 of tier 1", which said
 * again what the arc already draws, less legibly, and on every page of the app.
 * Collapses to the ring alone in the narrow sidebar.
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

  return (
    <Link
      to="/progression"
      onClick={onNavigate}
      title={collapsed ? t('title') : undefined}
      className={clsx(
        'flex items-center gap-2.5 rounded-[var(--radius-sm)] border border-line transition-colors hover:border-line-strong hover:bg-surface-2',
        collapsed ? 'justify-center p-1.5' : 'px-2.5 py-2',
        className,
      )}
    >
      <TierRing pct={pct} size={collapsed ? 30 : 34} stroke={3}>
        <span className="text-[0.7rem] leading-none" aria-hidden>
          {tierMedal(tier.tier)}
        </span>
      </TierRing>
      {!collapsed && (
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">
          {t(`tiers.${tier.tier}.name`)}
        </span>
      )}
    </Link>
  );
}

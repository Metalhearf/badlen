import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card } from '../ui';
import { IconArrowRight, IconArrowUpRight, IconCheck, IconCircle, IconClose } from '../icons';
import { TierRing, tierMedal } from './TierRing';
import {
  ACHIEVEMENT_LINKS,
  ONBOARDING_DISMISSED_KEY as DISMISSED_KEY,
  useAchievements,
} from '../../lib/achievements';
import { usePersistentState } from '../../lib/usePersistentState';

/**
 * First-run card on the summary page: the seven steps of tier 1, with the first
 * already ticked. It disappears on its own once the tier is complete, and can be
 * dismissed for good before that.
 */
export function OnboardingCard() {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  const [dismissed, setDismissed] = usePersistentState<boolean>(DISMISSED_KEY, false);

  const tier = data?.tiers.find((x) => x.tier === 1);
  if (!data || !tier || tier.complete || dismissed) return null;

  const pct = tier.total ? (tier.done / tier.total) * 100 : 0;

  return (
    <Card className="animate-rise flex flex-wrap items-center gap-4">
      {/* The mark, not the fraction: the arc already carries the share done, and
          this is the very first place a newcomer meets it. */}
      <TierRing pct={pct} size={52} stroke={4.5}>
        <span className="text-sm leading-none" aria-hidden>
          {tierMedal(tier.tier)}
        </span>
      </TierRing>
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-lg tracking-tight">{t('onboarding.title')}</h2>
        <p className="text-sm text-ink-soft">{t('onboarding.body')}</p>
      </div>
      {/* Beside the dismiss on a wide row, where it costs no height; under the steps on a phone. */}
      <Link
        to="/progression"
        className="inline-flex shrink-0 items-center gap-2 rounded-[var(--radius-sm)] bg-brand px-4 py-2 text-sm font-medium text-paper hover:brightness-110 pointer-coarse:min-h-9 max-sm:order-last"
      >
        {t('onboarding.cta')}
        <IconArrowRight width={16} height={16} />
      </Link>
      <button
        type="button"
        aria-label={t('onboarding.dismiss')}
        onClick={() => setDismissed(true)}
        className="inline-flex shrink-0 items-center justify-center self-start text-ink-faint hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
      >
        <IconClose width={16} height={16} />
      </button>

      <ul className="grid basis-full gap-x-6 gap-y-1.5 sm:flex sm:flex-wrap sm:items-center">
        {tier.achievements.map((a) => {
          const to = ACHIEVEMENT_LINKS[a.key];
          const label = (
            <>
              {a.done ? (
                <IconCheck width={15} height={15} className="shrink-0 text-brand" />
              ) : (
                <IconCircle width={15} height={15} className="shrink-0 text-ink-faint" />
              )}
              <span
                className={clsx(
                  'truncate text-sm',
                  a.done ? 'text-ink-faint line-through' : 'text-ink-soft',
                )}
              >
                {t(`items.${a.key}.label`)}
              </span>
            </>
          );
          return (
            <li key={a.key} className="min-w-0">
              {/* Still to do and reachable in one click: the whole row goes there. Every row
                  shares the link's touch height, or done steps sit closer together. */}
              {to && !a.done ? (
                <Link
                  to={to}
                  className="group/step flex items-center gap-2 hover:text-brand pointer-coarse:min-h-9"
                >
                  {label}
                  <IconArrowUpRight
                    width={13}
                    height={13}
                    className="shrink-0 text-ink-faint opacity-0 transition-opacity group-hover/step:opacity-100"
                  />
                </Link>
              ) : (
                <span className="flex items-center gap-2 pointer-coarse:min-h-9">{label}</span>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

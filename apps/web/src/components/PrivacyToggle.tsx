import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconEye, IconEyeOff } from './icons';
import { signalAchievement } from '../lib/achievements';
import { usePrivacy } from '../lib/privacy';

/**
 * Privacy mode is reachable from two places: the user menu at the foot of the sidebar,
 * and the headline net-worth figure on the dashboard, which is where a banking
 * application puts it and so where a reader looks first. They are two doors onto the
 * one stored preference, so the wording and the achievement signal are written here
 * once instead of twice: masking from the figure and then opening the menu has to find
 * the menu already offering to show again.
 */
export function usePrivacyToggle() {
  const { hidden, toggle } = usePrivacy();
  const { t } = useTranslation();
  return {
    hidden,
    /** Names the direction, never the glyph: an eye on its own tells a reader nothing. */
    label: hidden ? t('menu.showAmounts') : t('menu.hideAmounts'),
    toggle: () => {
      // Trying privacy mode is one of the tier-2 achievements: only the browser knows
      // it happened. Either direction counts, and not just the switching-on: the
      // setting is remembered across devices, so whoever already had amounts masked
      // before this criterion existed would otherwise have to turn it off and on again
      // to earn a step they have plainly already taken.
      signalAchievement('privacy_tried');
      toggle();
    },
  };
}

/**
 * The compact control that sits just right of the euro sign on a headline figure. It
 * stays deliberately quiet — faint, small, no border — because the figure beside it is
 * the largest thing on the page and a second focal point there would fight it. The
 * live region carries the outcome: an accessible name that flips is not reliably
 * re-read, so the state is said out loud once it changes.
 */
export function PrivacyToggleButton({ className }: { className?: string }) {
  const { hidden, label, toggle } = usePrivacyToggle();
  const { t } = useTranslation();
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        title={label}
        className={clsx(
          // 28px beside a figure a reader wants to hide in a hurry. The eye keeps its
          // size; only the circle around it grows, and only for a thumb.
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand pointer-coarse:h-11 pointer-coarse:w-11',
          className,
        )}
      >
        {hidden ? <IconEye width={16} height={16} /> : <IconEyeOff width={16} height={16} />}
      </button>
      <span role="status" className="sr-only">
        {hidden ? t('privacy.amountsHiddenStatus') : t('privacy.amountsShownStatus')}
      </span>
    </>
  );
}

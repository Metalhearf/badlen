import { Link, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TierMark, TierRing } from './TierRing';
import { Dropdown } from '../Dropdown';
import { IconArrowUpRight, IconCircle } from '../icons';
import { ACHIEVEMENT_LINKS, useAchievements } from '../../lib/achievements';

const row =
  'flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-sm pointer-coarse:min-h-9 pointer-coarse:py-0';
// A phone lists this many steps, so that a tier of nine leaves most of the screen showing.
const PHONE_STEPS = 4;

/**
 * The progress ring of the top bar: the mark of the tier being worked on inside an arc of how
 * far along it is. Pressed, it opens what the sidebar's chip used to say and what is left to
 * do in that tier, each step leading where it gets done, then the way to the whole path.
 */
export function ProgressMenu({ buttonClassName }: { buttonClassName: string }) {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  const onPage = useLocation().pathname === '/progression';
  if (!data) return null;

  // The tier the page puts the reader on, or the last one once everything is earned.
  const tier =
    data.tiers.find((x) => x.tier === data.reachedTier + 1) ?? data.tiers[data.tiers.length - 1];
  if (!tier) return null;
  // The page's own figure: the whole path, so the ring and the page never disagree.
  const pct = data.pct;
  const name = t(`tiers.${tier.tier}.name`);
  // Rounded, the panel being a glance and the page it links to carrying the exact count.
  const percent = t('percent', { pct: Math.round(pct) });
  const left = tier.achievements
    .filter((a) => !a.done)
    .sort((a, b) => Number(!!a.cosmetic) - Number(!!b.cosmetic));

  return (
    <Dropdown
      ariaLabel={t('ringLabel', { name, percent })}
      current={onPage}
      buttonClassName={(open) => clsx(buttonClassName, (open || onPage) && 'bg-surface-2 text-ink')}
      panelClassName="max-md:inset-x-4 max-md:top-16 max-md:w-auto max-md:[--area:none] md:w-80"
      label={() => (
        <TierRing pct={pct} size={28} stroke={3}>
          <TierMark tier={tier.tier} className="h-3.5 w-3.5" />
        </TierRing>
      )}
    >
      {(close) => (
        <>
          <div className="flex items-center gap-3 px-3 pt-2 pb-3 md:pt-3">
            <TierRing pct={pct} size={44} stroke={4}>
              <TierMark tier={tier.tier} className="h-4 w-4" />
            </TierRing>
            <div className="min-w-0">
              <p className="text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint max-md:text-xs">
                {t('title')} · {percent}
              </p>
              <p className="truncate font-display text-lg leading-tight tracking-tight text-ink">
                {name}
              </p>
              <p className="text-xs text-ink-soft">
                {t('overallInAll', { done: data.done, total: data.total })}
              </p>
            </div>
          </div>
          {left.length > 0 && (
            <>
              <div className="mx-3 border-t border-line" />
              <p className="px-3 pt-2.5 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint max-md:text-xs">
                {t('stillToDo')}
              </p>
              <ul>
                {left.map((a, i) => {
                  const label = t(`items.${a.key}.label`);
                  const to = ACHIEVEMENT_LINKS[a.key];
                  const body = (
                    <>
                      <IconCircle width={16} height={16} className="shrink-0 text-ink-faint" />
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                    </>
                  );
                  return (
                    <li key={a.key} className={clsx(i >= PHONE_STEPS && 'max-md:hidden')}>
                      {to ? (
                        <Link
                          to={to}
                          onClick={close}
                          aria-label={t('goThere', { label })}
                          className={clsx(row, 'text-ink-soft hover:bg-surface-2 hover:text-ink')}
                        >
                          {body}
                          <IconArrowUpRight
                            width={14}
                            height={14}
                            className="shrink-0 text-ink-faint"
                          />
                        </Link>
                      ) : (
                        <span className={clsx(row, 'text-ink-soft')}>{body}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {left.length > PHONE_STEPS && (
                <p className="px-3 pb-1 text-xs text-ink-faint md:hidden">
                  {t('moreSteps', { count: left.length - PHONE_STEPS })}
                </p>
              )}
            </>
          )}
          <div className="mx-3 my-1 border-t border-line" />
          <Link
            to="/progression"
            onClick={close}
            className={clsx(row, 'font-medium text-brand hover:underline')}
          >
            <span className="flex-1">{t('seeProgress')}</span>
            <IconArrowUpRight width={14} height={14} className="shrink-0" />
          </Link>
        </>
      )}
    </Dropdown>
  );
}

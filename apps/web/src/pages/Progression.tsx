import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card, Loading } from '../components/ui';
import { IconArrowUpRight, IconCheck, IconCircle } from '../components/icons';
import { TierRing, tierMedal } from '../components/progress/TierRing';
import {
  ACHIEVEMENT_LINKS,
  useAchievements,
  type AchievementState,
  type TierState,
} from '../lib/achievements';
import { formatDate } from '../lib/prefs';
import { usePersistentState } from '../lib/usePersistentState';

function Achievement({ item }: { item: AchievementState }) {
  const { t } = useTranslation('progress');
  const counted = item.target !== undefined && item.target > 0;
  const to = ACHIEVEMENT_LINKS[item.key];
  return (
    <li className="flex items-start gap-2.5">
      {item.done ? (
        <IconCheck width={17} height={17} className="mt-0.5 shrink-0 text-brand" />
      ) : (
        <IconCircle width={17} height={17} className="mt-0.5 shrink-0 text-ink-faint" />
      )}
      <div className="min-w-0 flex-1">
        <p
          className={clsx(
            'flex items-center gap-1.5 text-sm',
            item.done ? 'text-ink' : 'text-ink-soft',
          )}
        >
          {t(`items.${item.key}.label`)}
          {/* Straight to the place where it gets done, while it is still to do. */}
          {to && !item.done ? (
            <Link
              to={to}
              aria-label={t('goThere', { label: t(`items.${item.key}.label`) })}
              className="inline-flex shrink-0 items-center justify-center text-ink-faint transition-colors hover:text-brand pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            >
              <IconArrowUpRight width={14} height={14} />
            </Link>
          ) : null}
        </p>
        <p className="text-xs leading-relaxed text-ink-faint">{t(`items.${item.key}.help`)}</p>
        {/* The fraction alone: it says how many are missing, which a bar of the same
            share never did, and it leaves the page with no bar on it. */}
        {counted && !item.done ? (
          <p className="mt-1 font-mono text-[0.7rem] max-md:text-xs text-ink-faint">
            {item.current}/{item.target}
          </p>
        ) : null}
        {item.done && item.unlockedAt ? (
          <p className="mt-0.5 font-mono text-[0.7rem] max-md:text-xs text-ink-faint">
            {t('unlockedOn', { date: formatDate(item.unlockedAt) })}
          </p>
        ) : null}
      </div>
    </li>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={clsx('shrink-0 text-ink-faint transition-transform', open && 'rotate-180')}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/**
 * One tier, folded or open. Folding is presentation only: a collapsed tier is not
 * locked, and someone who wants to start with the last one just opens it (their
 * choice is then remembered). The header carries enough to decide: ring, mark and
 * name. The ring is the summary card's, smaller, and it says the share done as a
 * number, which is what the bar it replaced never did. No fraction: the four tiers
 * hold 7, 7, 6 and 4 criteria, so `2/4` next to `3/7` invited a comparison that
 * means nothing, where percentages of each tier's own whole compare honestly. No
 * tier number either, since the name, the mark and the fixed order place it.
 */
function Tier({ tier, open, onToggle }: { tier: TierState; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation('progress');
  const pct = tier.total ? (tier.done / tier.total) * 100 : 0;

  return (
    <Card className={clsx('animate-rise flex flex-col gap-4', tier.complete && 'border-brand/40')}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex items-center gap-4 text-left"
      >
        <TierRing pct={pct} size={48} stroke={4}>
          <span className="font-mono text-[0.72rem] text-ink max-md:text-xs">
            {Math.round(pct)}%
          </span>
        </TierRing>
        <div className="min-w-0 flex-1">
          {/* The mark stays beside the name rather than inside the ring: the ring holds
              the number now, and the mark is how the reader tells the cards apart. */}
          <div className="flex items-center gap-2">
            <span className="text-xl leading-none" aria-hidden>
              {tierMedal(tier.tier)}
            </span>
            <h2 className="font-display text-lg tracking-tight">{t(`tiers.${tier.tier}.name`)}</h2>
          </div>
          <p className="mt-0.5 text-sm text-ink-soft">{t(`tiers.${tier.tier}.blurb`)}</p>
        </div>
        <Chevron open={open} />
      </button>

      {open ? (
        <>
          {/* No list at all rather than an empty one: a tier with nothing in it would
              otherwise leave a gap between the header and the consequence with nothing
              in it to explain the distance. */}
          {tier.achievements.length > 0 ? (
            <ul className="grid gap-3 md:grid-cols-2">
              {tier.achievements.map((a) => (
                <Achievement key={a.key} item={a} />
              ))}
            </ul>
          ) : null}

          {/* What the tier's criteria make possible in the app, in plain terms. It
              closes the card rather than opening it, so a tier reads in the order it
              happens: the tier, what it asks for, then what it changes. This row used
              to promise a badge and a sidebar title; the title never showed up and the
              badge was an emoji on the page already being read. Tier 4 says outright
              that nothing new opens, because nothing does: inventing a benefit there
              would put the empty promise straight back.

              The extra top margin is not decoration. The card spaces its parts 16px
              apart, which read as a break above a grid of criteria set 12px apart, and
              as one more criterion below it. 24px puts the consequence back outside
              the list it concludes, on one column as on two. */}
          <div className="mt-2 rounded-[var(--radius-sm)] bg-surface-2/70 px-3 py-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-mono text-[0.7rem] max-md:text-xs tracking-wide text-ink-faint uppercase">
                {t('capability')}
              </span>
              {tier.complete ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-brand">
                  <IconCheck width={13} height={13} />
                  {t('tierDone')}
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-ink-soft">{t(`tiers.${tier.tier}.capability`)}</p>
          </div>
        </>
      ) : null}
    </Card>
  );
}

/**
 * The gamified path through the app: four tiers of small steps, each one saying what
 * it makes usable rather than handing out a reward. Nothing is ever locked behind a
 * tier, and nothing requires owning a given product or reaching a given amount:
 * the nudge is a link to where the step gets done.
 *
 * The summary card keeps both its numbers on purpose. A fraction of a named whole
 * ("10 of 24 achievements") says something the ring cannot; a fraction of one tier,
 * which is what came off the tier cards, named a whole the reader has no reason to
 * hold, and the tier's own ring already carries its share as a percentage.
 */
export function Progression() {
  const { t } = useTranslation('progress');
  const { data, isLoading } = useAchievements();
  // Which tiers the reader has opened or folded by hand. Absent = the default,
  // which is "only the tier I am on".
  const [openTiers, setOpenTiers] = usePersistentState<Record<string, boolean>>(
    'badlen:progress:openTiers',
    {},
  );

  if (isLoading || !data) return <Loading label={t('loading')} />;

  // What to do next: the first unfinished step of the lowest unfinished tier.
  const nextTier = data.tiers.find((x) => !x.complete);
  const next = nextTier?.achievements.find((a) => !a.done);
  const defaultOpen = nextTier?.tier ?? data.tiers[data.tiers.length - 1]?.tier;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <Card className="animate-rise flex flex-col gap-5">
        <div className="flex items-center gap-5 max-sm:flex-col max-sm:items-start">
          <TierRing pct={data.pct} size={92} stroke={7}>
            <span className="font-mono text-lg text-ink">{data.pct}%</span>
          </TierRing>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs tracking-wide text-ink-faint uppercase">
              {data.reachedTier > 0
                ? t('currentTier', {
                    medal: tierMedal(data.reachedTier),
                    name: t(`tiers.${data.reachedTier}.name`),
                  })
                : t('noTierYet')}
            </p>
            <p className="mt-1 font-display text-2xl tracking-tight">
              {t('overall', { done: data.done, total: data.total })}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-ink-soft">
              {next ? (
                <>
                  {t('nextUp', { label: t(`items.${next.key}.label`) })}
                  {ACHIEVEMENT_LINKS[next.key] ? (
                    <Link
                      to={ACHIEVEMENT_LINKS[next.key]!}
                      className="inline-flex items-center gap-1 font-medium text-brand hover:underline pointer-coarse:min-h-11"
                    >
                      {t('goNow')}
                      <IconArrowUpRight width={14} height={14} />
                    </Link>
                  ) : null}
                </>
              ) : (
                t('allDone')
              )}
            </p>
          </div>
        </div>
      </Card>

      {data.tiers.map((tier) => (
        <Tier
          key={tier.tier}
          tier={tier}
          open={openTiers[String(tier.tier)] ?? tier.tier === defaultOpen}
          onToggle={() =>
            setOpenTiers((prev) => ({
              ...prev,
              [String(tier.tier)]: !(prev[String(tier.tier)] ?? tier.tier === defaultOpen),
            }))
          }
        />
      ))}
    </div>
  );
}

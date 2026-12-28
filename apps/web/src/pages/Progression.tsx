import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card, Loading } from '../components/ui';
import { failureOf, LoadError } from '../components/LoadError';
import { IconArrowUpRight, IconCheck, IconCircle } from '../components/icons';
import { TierMark, TierRing } from '../components/progress/TierRing';
import {
  ACHIEVEMENT_LINKS,
  useAchievements,
  type AchievementState,
  type TierState,
} from '../lib/achievements';
import { formatDate } from '../lib/preferences';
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
              className="inline-flex shrink-0 items-center justify-center text-ink-faint transition-colors hover:text-brand pointer-coarse:min-h-9 pointer-coarse:min-w-9"
            >
              <IconArrowUpRight width={14} height={14} />
            </Link>
          ) : null}
        </p>
        <p className="text-xs leading-relaxed text-ink-faint">{t(`items.${item.key}.help`)}</p>
        {/* The fraction alone: it says how many are missing, which a bar of the same
            share never did, and it leaves the page with no bar on it. */}
        {counted && !item.done ? (
          <p className="mt-1 tnum text-[0.7rem] max-md:text-xs text-ink-faint">
            {item.current}/{item.target}
          </p>
        ) : null}
        {item.done && item.unlockedAt ? (
          <p className="mt-0.5 tnum text-[0.7rem] max-md:text-xs text-ink-faint">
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
 * One step of the path, folded or open. Folding is presentation only: a collapsed tier is
 * not locked, and someone who wants to start with the last one just opens it (their choice
 * is then remembered). The ring is this step's node on the rail and says the share done as
 * a number, which a bar alone does not; the line under it is drawn plain and never fills,
 * a filling line claiming the next step is held behind this one when a later tier is
 * routinely further along than an earlier one. No fraction: the four tiers hold 7, 9, 7 and
 * 4 criteria, so `2/4` next to `3/7` invites a comparison that means nothing, where
 * percentages of each tier's own whole compare honestly. No tier number either, since the
 * name, the mark and the rail place it.
 */
function Tier({
  tier,
  current,
  open,
  onToggle,
}: {
  tier: TierState;
  /** The step the path puts the reader on: the one after the last tier closed. */
  current: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation('progress');
  const pct = tier.total ? (tier.done / tier.total) * 100 : 0;

  return (
    // The connector leaves from under the node and reaches the next one, so `-bottom-6` is
    // the list's own `gap-6`. Nothing is drawn past the last step.
    <li className="relative flex gap-4 before:absolute before:top-12 before:-bottom-6 before:left-6 before:w-px before:bg-line last:before:hidden">
      <TierRing
        pct={pct}
        size={48}
        stroke={4}
        // The disc is the card's own ground, so the figure inside the ring keeps an opaque
        // one off the page's grain, and the node reads as the small card it is.
        className={clsx(
          'rounded-full bg-surface',
          current && 'shadow-[0_0_0_4px_var(--brand-soft)]',
        )}
      >
        <span className="tnum text-[0.72rem] text-ink max-md:text-xs">{Math.round(pct)}%</span>
      </TierRing>

      <Card className="animate-rise flex min-w-0 flex-1 flex-col gap-4">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex items-center gap-4 text-left"
        >
          <div className="min-w-0 flex-1">
            {/* The mark is how the reader tells the cards apart; the chip beside it says
                where the step stands in words, so neither a colour nor a place on the rail
                carries that alone. */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <TierMark tier={tier.tier} className="h-5 w-5" />
              <h2 className="font-display text-lg tracking-tight">
                {t(`tiers.${tier.tier}.name`)}
              </h2>
              {tier.complete ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-brand">
                  <IconCheck width={13} height={13} />
                  {t('tierDone')}
                </span>
              ) : current ? (
                <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                  {t('youAreHere')}
                </span>
              ) : null}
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
              <span className="font-medium text-[0.7rem] max-md:text-xs tracking-wider text-ink-faint uppercase">
                {t('capability')}
              </span>
              <p className="mt-1 text-sm text-ink-soft">{t(`tiers.${tier.tier}.capability`)}</p>
            </div>
          </>
        ) : null}
      </Card>
    </li>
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
 * hold, and the tier's own ring already carries its share as a percentage. It keeps the
 * tier it names, too, which the rail below repeats in marks: the card is the one place
 * that states in a sentence where the reader stands and what to do next, and the rail is
 * built from that very figure rather than beside it.
 */
export function Progression() {
  const { t } = useTranslation('progress');
  const achievements = useAchievements();
  const { data, isLoading } = achievements;
  // Which tiers the reader has opened or folded by hand. Absent = the default,
  // which is "only the tier I am on".
  const [openTiers, setOpenTiers] = usePersistentState<Record<string, boolean>>(
    'badlen:progress:openTiers',
    {},
  );

  const failure = failureOf(achievements);
  if (failure) return <LoadError {...failure} />;
  if (isLoading || !data) return <Loading label={t('loading')} />;

  // Where the path puts the reader: the step after the last tier closed, which is the very
  // figure the summary card states. It marks a position and never a gate, nothing being
  // held behind it; once the four are closed it names none of them.
  const standing = data.tiers.find((x) => x.tier === data.reachedTier + 1);
  // Taste comes last: a newcomer is sent to add an account, not to choose a theme.
  const todo = standing?.achievements.filter((a) => !a.done) ?? [];
  const next = todo.find((a) => !a.cosmetic) ?? todo[0];
  const defaultOpen = standing?.tier ?? data.tiers[data.tiers.length - 1]?.tier;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <Card className="animate-rise flex flex-col gap-5">
        <div className="flex items-center gap-5 max-sm:flex-col max-sm:items-start">
          <TierRing pct={data.pct} size={92} stroke={7}>
            <span className="tnum text-lg text-ink">{data.pct}%</span>
          </TierRing>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-xs tracking-wider text-ink-faint uppercase">
              {data.reachedTier > 0
                ? t('currentTier', { name: t(`tiers.${data.reachedTier}.name`) })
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
                      className="inline-flex items-center gap-1 font-medium text-brand hover:underline pointer-coarse:min-h-9"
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

      {/* The four as one ordered list: the order is the whole of the drawing, and a list is
          how it survives for a reader who never sees the rail. */}
      <ol className="flex flex-col gap-6">
        {data.tiers.map((tier) => (
          <Tier
            key={tier.tier}
            tier={tier}
            current={tier.tier === standing?.tier}
            open={openTiers[String(tier.tier)] ?? tier.tier === defaultOpen}
            onToggle={() =>
              setOpenTiers((prev) => ({
                ...prev,
                [String(tier.tier)]: !(prev[String(tier.tier)] ?? tier.tier === defaultOpen),
              }))
            }
          />
        ))}
      </ol>
    </div>
  );
}

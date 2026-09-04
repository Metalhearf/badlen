import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { markAchievementsSeen, useAchievements } from '../../lib/achievements';
import { tierMedal } from './TierRing';
import { IconClose } from '../icons';

const LINGER_MS = 7000;

/** What one card announces: everything a single tier gained in the same read. */
interface Group {
  id: number;
  tier: number;
  keys: string[];
}

/**
 * Announces unlocks the user has not seen yet, then tells the API they were shown
 * so they never come back.
 *
 * One card per tier, not per criterion. The API only spares a burst on the very
 * first read (an existing user who already satisfies a dozen criteria has them
 * marked seen straight away); after that, everything earned between two reads
 * arrives in one answer. So finishing a tier, or just adding an account and giving it
 * a value in the same sitting, would otherwise stack a card per criterion down the
 * corner of the screen, seven of them on a freshly completed tier, covering the page
 * underneath.
 *
 * And one card per tier across reads too, not only within one, which is what the
 * grouping alone stopped being enough for. The answer used to be refetched once a
 * minute, so everything one gesture earned reached this component together whatever
 * shape the gesture had; it is now asked for again the moment a write lands, and a
 * single gesture is often several writes. Adding an account with a value is two of them
 * (`POST /accounts`, then `POST .../balance`), three when the form also dates it, and
 * each carries its own read: `first_account` raised a card, then `account_valued` raised
 * a second one under it, for one click on Enregistrer. So a group whose tier already has
 * a card on screen joins that card instead, and the card then reads what it has always
 * read for several criteria at once — the count, and the tier to look in. Measured in
 * chromium: one card saying "2 succès dans « Découverte »", 994 ms after the click.
 */
export function AchievementToasts() {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  const [shown, setShown] = useState<Group[]>([]);
  const handled = useRef(new Set<string>());
  const nextId = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Only cleared on unmount: a card is dismissed by its own timer, and cancelling
  // that timer whenever the achievements answer happens to change would leave the
  // card up for good.
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  useEffect(() => {
    if (!data) return;
    const fresh = data.unseen.filter((k) => !handled.current.has(k));
    if (!fresh.length) return;
    for (const k of fresh) handled.current.add(k);

    const tierOf = new Map(data.tiers.flatMap((x) => x.achievements).map((a) => [a.key, a.tier]));
    const byTier = new Map<number, string[]>();
    for (const key of fresh) {
      const tier = tierOf.get(key) ?? 1;
      byTier.set(tier, [...(byTier.get(tier) ?? []), key]);
    }
    const groups = [...byTier.entries()]
      .sort(([a], [b]) => a - b)
      .map(([tier, keys]) => ({ id: nextId.current++, tier, keys }));

    // Only the tiers with no card up yet are scheduled to leave: a group folded into a
    // visible card leaves with it, on the timer that card already has. Extending that
    // timer instead was the other option and is worse — a reader earning something
    // every few seconds would keep a card alive indefinitely.
    const fresher = new Set<number>();
    setShown((s) => {
      const next = [...s];
      for (const g of groups) {
        const at = next.findIndex((x) => x.tier === g.tier);
        if (at === -1) {
          next.push(g);
          fresher.add(g.id);
        } else {
          next[at] = { ...next[at]!, keys: [...next[at]!.keys, ...g.keys] };
        }
      }
      return next;
    });
    markAchievementsSeen(fresh);
    if (fresher.size) {
      timers.current.push(
        setTimeout(() => setShown((s) => s.filter((x) => !fresher.has(x.id))), LINGER_MS),
      );
    }
  }, [data]);

  if (!shown.length) return null;

  const dismiss = (id: number) => setShown((s) => s.filter((x) => x.id !== id));

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {shown.map(({ id, tier, keys }) => (
        <div
          key={id}
          className="animate-rise pointer-events-auto flex items-start gap-3 rounded-card border border-brand/40 bg-surface p-3 shadow-[var(--shadow-card)]"
        >
          <span className="text-xl leading-none" aria-hidden>
            {tierMedal(tier)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[0.7rem] max-md:text-xs tracking-wide text-brand uppercase">
              {t('toast.title', { count: keys.length })}
            </p>
            {/* A single unlock is worth naming; several are only worth counting, and
                the tier says where to look for them. */}
            <p className="truncate text-sm text-ink">
              {keys.length === 1
                ? t(`items.${keys[0]}.label`)
                : t('toast.group', { count: keys.length, tier: t(`tiers.${tier}.name`) })}
            </p>
            <Link
              to="/progression"
              className="text-xs font-medium text-brand hover:underline"
              onClick={() => dismiss(id)}
            >
              {t('toast.cta')}
            </Link>
          </div>
          <button
            type="button"
            aria-label={t('toast.close')}
            onClick={() => dismiss(id)}
            className="shrink-0 text-ink-faint hover:text-ink"
          >
            <IconClose width={15} height={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

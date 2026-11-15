import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { markAchievementsSeen, useAchievements } from '../../lib/achievements';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { TierMark } from './TierRing';
import { IconClose } from '../icons';

const LINGER_MS = 30000;
const TICK_MS = 100;
/** How many places the bar may rest at when the reader refuses movement. */
const REDUCED_STEPS = 6;

/** How many screens on view ask the corner to stay clear, and who to tell when that moves. */
let quieting = 0;
const listeners = new Set<() => void>();
const subscribe = (on: () => void) => (listeners.add(on), () => listeners.delete(on));

/**
 * Keeps the cards back while the caller is mounted: the recovery codes of a second factor
 * are read and copied once, and a card raised by that very gesture sat on their buttons.
 */
export function useQuietToasts(active = true) {
  useEffect(() => {
    if (!active) return;
    quieting++;
    listeners.forEach((on) => on());
    return () => {
      quieting--;
      listeners.forEach((on) => on());
    };
  }, [active]);
}

/** What one card announces: everything a single tier gained in the same read. */
interface Group {
  id: number;
  tier: number;
  keys: string[];
  /** Milliseconds this card has left. The bar and the departure read this same number,
   *  so what the reader watches run out is what is actually about to happen. */
  remaining: number;
}

/**
 * Announces unlocks the user has not seen yet, then tells the API they were shown so they
 * never come back.
 *
 * One card per tier, not per criterion: finishing a tier, or adding an account and giving
 * it a value in the same sitting, would otherwise stack a card per criterion down the
 * corner of the screen, covering the page underneath.
 *
 * And one card per tier across reads too, not only within one. The answer is asked for
 * again the moment a write lands, and a single gesture is often several writes, adding an
 * account with a value is two or three, so each would raise a card of its own. A group
 * whose tier already has a card on screen joins that card instead, and the card reads what
 * it has always read for several criteria at once: the count, and the tier to look in.
 */
export function AchievementToasts() {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  const [shown, setShown] = useState<Group[]>([]);
  // Whether the reader is on the stack: reading a card, or tabbing towards its link.
  const [hovered, setHovered] = useState(false);
  const quiet = useSyncExternalStore(subscribe, () => quieting > 0);
  const held = hovered || quiet;
  const reduced = useReducedMotion();
  const handled = useRef(new Set<string>());
  const nextId = useRef(0);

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
    const groups = [...byTier.entries()].sort(([a], [b]) => a - b);

    // A group folded into a visible card leaves on the time that card has left, rather
    // than winding it back up: a reader earning something every few seconds would
    // otherwise keep a card alive indefinitely.
    setShown((s) => {
      const next = [...s];
      for (const [tier, keys] of groups) {
        const at = next.findIndex((x) => x.tier === tier);
        if (at === -1) {
          next.push({ id: nextId.current++, tier, keys, remaining: LINGER_MS });
        } else {
          next[at] = { ...next[at]!, keys: [...next[at]!.keys, ...keys] };
        }
      }
      return next;
    });
    markAchievementsSeen(fresh);
  }, [data]);

  // One ticker for the whole stack, counting real elapsed time down and dropping whatever
  // reaches zero. The countdown lives in the state each card carries rather than in a
  // timer closed over the ids it was told to drop, which leaves a card raised in the
  // same breath as another is dismissed with no timer at all, and so on screen for good.
  useEffect(() => {
    if (!shown.length || held) return;
    let last = Date.now();
    const tick = setInterval(() => {
      const now = Date.now();
      const elapsed = now - last;
      last = now;
      setShown((s) =>
        s.map((x) => ({ ...x, remaining: x.remaining - elapsed })).filter((x) => x.remaining > 0),
      );
    }, TICK_MS);
    return () => clearInterval(tick);
  }, [shown.length, held]);

  if (!shown.length || quiet) return null;

  const dismiss = (id: number) => setShown((s) => s.filter((x) => x.id !== id));

  // Continuous for whoever accepts movement, a tenth of a second is about a pixel of
  // bar, and six resting places for whoever does not, which still says how much is
  // left without anything moving between them.
  const left = (remaining: number) => {
    const share = Math.max(0, Math.min(1, remaining / LINGER_MS));
    return reduced ? Math.ceil(share * REDUCED_STEPS) / REDUCED_STEPS : share;
  };

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {shown.map(({ id, tier, keys, remaining }) => (
        <div
          key={id}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setHovered(true)}
          onBlur={() => setHovered(false)}
          className="animate-rise pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-card border bg-surface p-3 shadow-[var(--shadow-card)]"
        >
          <TierMark tier={tier} className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-[0.7rem] max-md:text-xs tracking-wider text-brand uppercase">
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
              className="inline-flex items-center text-xs font-medium text-brand hover:underline pointer-coarse:min-h-9"
              onClick={() => dismiss(id)}
            >
              {t('toast.cta')}
            </Link>
          </div>
          <button
            type="button"
            aria-label={t('toast.close')}
            onClick={() => dismiss(id)}
            className="inline-flex shrink-0 items-center justify-center text-ink-faint hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
          >
            <IconClose width={15} height={15} />
          </button>
          {/* Out of the tree on purpose: a card that is read out says what was unlocked,
              and how long it has left is neither news nor something to hear. */}
          <span aria-hidden data-toast-timer className="absolute inset-x-0 bottom-0 h-[3px]">
            <span
              className="block h-full bg-brand/60"
              style={{ width: `${left(remaining) * 100}%` }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

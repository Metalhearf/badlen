import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { markAchievementsSeen, useAchievements } from '../../lib/achievements';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { TierMark } from './TierRing';
import { IconClose } from '../icons';

const LINGER_MS = 8000;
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

/** What the card announces: everything unlocked since it was raised. */
interface Group {
  /** The highest tier among the keys, which is where the reader is sent to look. */
  tier: number;
  /** Whether every key sits in `tier`, the only case where the tier can be named. */
  oneTier: boolean;
  keys: string[];
  /** Milliseconds this card has left. The bar and the departure read this same number,
   *  so what the reader watches run out is what is actually about to happen. */
  remaining: number;
}

/**
 * Announces unlocks the user has not seen yet, then tells the API they were shown so they
 * never come back.
 *
 * One card at a time, however many criteria a read holds or how many reads follow. A
 * tier finished, or an account added and valued in one sitting, is several criteria, and
 * a card each (or per tier) stacked four of them over 44 % of a phone. Whatever arrives
 * while the card is up joins it and reads what it reads for several at once: the count,
 * and the tier to look in when there is only one.
 */
export function AchievementToasts() {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  const [shown, setShown] = useState<Group | null>(null);
  // Whether the reader is on the stack: reading a card, or tabbing towards its link.
  const [hovered, setHovered] = useState(false);
  const quiet = useSyncExternalStore(subscribe, () => quieting > 0);
  const held = hovered || quiet;
  const reduced = useReducedMotion();
  const handled = useRef(new Set<string>());

  useEffect(() => {
    if (!data) return;
    const fresh = data.unseen.filter((k) => !handled.current.has(k));
    if (!fresh.length) return;
    for (const k of fresh) handled.current.add(k);

    const tierOf = new Map(data.tiers.flatMap((x) => x.achievements).map((a) => [a.key, a.tier]));

    // A group folded into the visible card leaves on the time that card has left, rather
    // than winding it back up: a reader earning something every few seconds would
    // otherwise keep a card alive indefinitely.
    setShown((s) => {
      const keys = [...(s?.keys ?? []), ...fresh];
      const tiers = keys.map((k) => tierOf.get(k) ?? 1);
      return {
        tier: Math.max(...tiers),
        oneTier: new Set(tiers).size === 1,
        keys,
        remaining: s?.remaining ?? LINGER_MS,
      };
    });
    markAchievementsSeen(fresh);
  }, [data]);

  // Real elapsed time, counted down in the state the card carries rather than in a timer
  // closed over what it was told to drop.
  const visible = shown !== null;
  useEffect(() => {
    if (!visible || held) return;
    let last = Date.now();
    const tick = setInterval(() => {
      const now = Date.now();
      const elapsed = now - last;
      last = now;
      setShown((s) => {
        if (!s) return s;
        const remaining = s.remaining - elapsed;
        return remaining > 0 ? { ...s, remaining } : null;
      });
    }, TICK_MS);
    return () => clearInterval(tick);
  }, [visible, held]);

  if (!shown || quiet) return null;

  const dismiss = () => setShown(null);

  // Continuous for whoever accepts movement, a tenth of a second is about a pixel of
  // bar, and six resting places for whoever does not, which still says how much is
  // left without anything moving between them.
  const left = (remaining: number) => {
    const share = Math.max(0, Math.min(1, remaining / LINGER_MS));
    return reduced ? Math.ceil(share * REDUCED_STEPS) / REDUCED_STEPS : share;
  };

  const { tier, oneTier, keys, remaining } = shown;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      <div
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
              : oneTier
                ? t('toast.group', { count: keys.length, tier: t(`tiers.${tier}.name`) })
                : t('toast.many', { count: keys.length })}
          </p>
          <Link
            to="/progression"
            className="inline-flex items-center text-xs font-medium text-brand hover:underline pointer-coarse:min-h-9"
            onClick={dismiss}
          >
            {t('toast.cta')}
          </Link>
        </div>
        <button
          type="button"
          aria-label={t('toast.close')}
          onClick={dismiss}
          className="inline-flex size-6 shrink-0 items-center justify-center text-ink-faint hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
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
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../../lib/api';
import { useAchievements } from '../../lib/achievements';
import { tierMedal } from './TierRing';
import { IconClose } from '../icons';

const LINGER_MS = 7000;

/**
 * Announces unlocks the user has not seen yet, then tells the API they were shown
 * so they never come back. Retroactive unlocks (an existing user opening the app
 * for the first time after this feature landed) are marked seen server-side, so
 * this never fires a dozen at once.
 */
export function AchievementToasts() {
  const { t } = useTranslation('progress');
  const { data } = useAchievements();
  const [shown, setShown] = useState<{ key: string; tier: number }[]>([]);
  const handled = useRef(new Set<string>());

  useEffect(() => {
    if (!data) return;
    const fresh = data.unseen.filter((k) => !handled.current.has(k));
    if (!fresh.length) return;
    for (const k of fresh) handled.current.add(k);
    const byKey = new Map(data.tiers.flatMap((x) => x.achievements).map((a) => [a.key, a.tier]));
    setShown((s) => [...s, ...fresh.map((key) => ({ key, tier: byKey.get(key) ?? 1 }))]);
    void api.post('/achievements/seen', { keys: fresh }).catch(() => {
      // Nothing to do: the celebration was shown, and the next read will retry.
    });
    const timer = setTimeout(
      () => setShown((s) => s.filter((x) => !fresh.includes(x.key))),
      LINGER_MS,
    );
    return () => clearTimeout(timer);
  }, [data]);

  if (!shown.length) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2"
    >
      {shown.map(({ key, tier }) => (
        <div
          key={key}
          className="animate-rise pointer-events-auto flex items-start gap-3 rounded-card border border-brand/40 bg-surface p-3 shadow-[var(--shadow-card)]"
        >
          <span className="text-xl leading-none" aria-hidden>
            {tierMedal(tier)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[0.7rem] tracking-wide text-brand uppercase">
              {t('toast.title')}
            </p>
            <p className="truncate text-sm text-ink">{t(`items.${key}.label`)}</p>
            <Link
              to="/progression"
              className="text-xs font-medium text-brand hover:underline"
              onClick={() => setShown((s) => s.filter((x) => x.key !== key))}
            >
              {t('toast.cta')}
            </Link>
          </div>
          <button
            type="button"
            aria-label={t('toast.close')}
            onClick={() => setShown((s) => s.filter((x) => x.key !== key))}
            className="shrink-0 text-ink-faint hover:text-ink"
          >
            <IconClose width={15} height={15} />
          </button>
        </div>
      ))}
    </div>
  );
}

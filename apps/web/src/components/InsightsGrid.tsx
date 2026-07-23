import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api } from '../lib/api';
import { usePersistentState } from '../lib/usePersistentState';
import { Card } from './ui';

type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

interface InsightCard {
  id: string;
  title: string;
  value: string;
  detail: string;
  tone: Tone;
  items?: { label: string; value: string }[];
}

const MEDALS = ['🥇', '🥈', '🥉'];

interface InsightsData {
  smicNetMonthly: number;
  cards: InsightCard[];
}

const TONE_VALUE: Record<Tone, string> = {
  positive: 'text-positive',
  negative: 'text-negative',
  neutral: 'text-ink',
  brand: 'text-brand',
};

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="m3 3 18 18" />}
    </svg>
  );
}

// Headline figures computed from the user's data. An optional title is rendered
// on the same row as the "personalize" toggle so the heading hugs the cards. The
// user can hide individual cards (persisted locally) via that toggle.
export function InsightsGrid({ title }: { title?: string }) {
  const { t } = useTranslation('analytics');
  const [hidden, setHidden] = usePersistentState<string[]>('badlen:insights:hidden', []);
  const [manage, setManage] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['insights'],
    queryFn: () => api.get<InsightsData>('/insights'),
  });

  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  if (data.cards.length === 0) {
    return (
      <Card className="animate-rise">
        <p className="py-6 text-sm text-ink-faint">{t('realisations.empty')}</p>
      </Card>
    );
  }

  const hiddenSet = new Set(hidden);
  const toggle = (id: string) =>
    setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]));
  const shown = manage ? data.cards : data.cards.filter((c) => !hiddenSet.has(c.id));
  const hiddenCount = data.cards.filter((c) => hiddenSet.has(c.id)).length;

  return (
    <div className="flex flex-col gap-3">
      <div className={clsx('flex items-center', title ? 'justify-between' : 'justify-end')}>
        {title && <h3 className="font-display text-lg tracking-tight">{title}</h3>}
        <button
          onClick={() => setManage((m) => !m)}
          className="flex items-center gap-1.5 text-xs text-ink-faint hover:text-ink"
        >
          <EyeIcon open={!manage} />
          {manage
            ? t('realisations.done')
            : hiddenCount > 0
              ? t('realisations.customizeHidden', { count: hiddenCount })
              : t('realisations.customize')}
        </button>
      </div>
      {shown.length === 0 ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">{t('realisations.allHidden')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-md:grid-cols-1">
          {shown.map((c) => {
            const isHidden = hiddenSet.has(c.id);
            return (
              <Card
                key={c.id}
                className={clsx('animate-rise relative flex flex-col gap-2', isHidden && 'opacity-45')}
              >
                {manage && (
                  <button
                    onClick={() => toggle(c.id)}
                    aria-label={isHidden ? t('realisations.show') : t('realisations.hide')}
                    title={isHidden ? t('realisations.show') : t('realisations.hide')}
                    className="absolute right-3 top-3 rounded p-1 text-ink-faint hover:bg-surface-2 hover:text-ink"
                  >
                    <EyeIcon open={!isHidden} />
                  </button>
                )}
                <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                  {c.title}
                </p>
                {c.items && c.items.length > 0 ? (
                  <ul className="mt-1 flex flex-col gap-2">
                    {c.items.map((it, i) => (
                      <li key={i} className="flex items-center gap-2.5 text-sm">
                        <span className="w-5 shrink-0 text-center text-base leading-none">
                          {MEDALS[i] ?? `${i + 1}`}
                        </span>
                        <span className="tnum shrink-0 font-medium text-ink">{it.value}</span>
                        <span className="truncate text-ink-soft">{it.label}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <>
                    <p
                      className={clsx(
                        'font-display text-3xl tracking-tight tnum',
                        TONE_VALUE[c.tone],
                      )}
                    >
                      {c.value}
                    </p>
                    <p className="text-sm text-ink-soft">{c.detail}</p>
                  </>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

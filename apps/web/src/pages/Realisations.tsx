import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { api } from '../lib/api';
import { Card } from '../components/ui';

type Tone = 'positive' | 'negative' | 'neutral' | 'brand';

interface InsightCard {
  id: string;
  title: string;
  value: string;
  detail: string;
  tone: Tone;
}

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

export function Realisations() {
  const { t } = useTranslation('analytics');
  const { data, isLoading } = useQuery({
    queryKey: ['insights'],
    queryFn: () => api.get<InsightsData>('/insights'),
  });

  if (isLoading || !data) return <p className="text-sm text-ink-faint">{t('loading')}</p>;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('realisations.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">
          {t('realisations.subtitle', { smic: data.smicNetMonthly })}
        </p>
      </div>

      {data.cards.length === 0 ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">{t('realisations.empty')}</p>
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-5 max-lg:grid-cols-2 max-md:grid-cols-1">
          {data.cards.map((c) => (
            <Card key={c.id} className="animate-rise flex flex-col gap-2">
              <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
                {c.title}
              </p>
              <p className={clsx('font-display text-3xl tracking-tight tnum', TONE_VALUE[c.tone])}>
                {c.value}
              </p>
              <p className="text-sm text-ink-soft">{c.detail}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

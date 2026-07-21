import { useQuery } from '@tanstack/react-query';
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
  const { data, isLoading } = useQuery({
    queryKey: ['insights'],
    queryFn: () => api.get<InsightsData>('/insights'),
  });

  if (isLoading || !data) return <p className="text-sm text-ink-faint">Chargement…</p>;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Réalisations</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Vos chiffres marquants, calculés sur vos données. Référence: SMIC net mensuel ≈{' '}
          {data.smicNetMonthly} € (approximatif).
        </p>
      </div>

      {data.cards.length === 0 ? (
        <Card className="animate-rise">
          <p className="py-6 text-sm text-ink-faint">
            Pas encore assez de données. Ajoutez des comptes et des transactions.
          </p>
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

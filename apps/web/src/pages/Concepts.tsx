import { useTranslation } from 'react-i18next';
import { Card } from '../components/ui';

interface Concept {
  emoji: string;
  title: string;
  body: string;
}

// Learning page: a grid of evergreen concept cards for the French investor.
export function Concepts() {
  const { t } = useTranslation('learn');
  const list = t('concepts.list', { returnObjects: true }) as Concept[];
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('concepts.title')}</h2>
        <p className="mt-1 max-w-prose text-sm text-ink-soft">{t('concepts.subtitle')}</p>
      </div>

      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        {list.map((c) => (
          <Card key={c.title} className="animate-rise flex flex-col gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-xl leading-none">{c.emoji}</span>
              <h3 className="font-display text-base tracking-tight">{c.title}</h3>
            </div>
            <p className="text-sm text-ink-soft">{c.body}</p>
          </Card>
        ))}
      </div>

      <p className="max-w-prose text-xs text-ink-faint">{t('concepts.note')}</p>
    </div>
  );
}

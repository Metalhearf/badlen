import { useTranslation } from 'react-i18next';
import { InvestmentPyramid } from '../components/advice/InvestmentPyramid';

// Standalone "savings pyramid": a learning page (moved out of Advice).
export function Pyramide() {
  const { t } = useTranslation('learn');
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('pyramide.title')}</h2>
        <p className="mt-1 max-w-prose text-sm text-ink-soft">{t('pyramide.subtitle')}</p>
      </div>
      <div className="mx-auto w-full max-w-3xl">
        <InvestmentPyramid />
      </div>
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { STATIC_DEMO } from './staticDemo';

/** Said before anyone types into the static demonstration: what they change lives in the tab. */
export function StaticDemoBanner() {
  const { t } = useTranslation();
  if (!STATIC_DEMO) return null;
  return (
    <div role="status" className="mb-6 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3">
      <p className="text-sm text-ink">
        <span className="font-medium">{t('demo.localTitle')}</span>{' '}
        <span className="text-ink-soft">{t('demo.localBody')}</span>
      </p>
    </div>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { STATIC_DEMO, isCountingOff, setCountingOff } from './staticDemo';

/** Said before anyone types into the static demonstration: what they change lives in the tab. */
export function StaticDemoBanner() {
  const { t } = useTranslation();
  const [off, setOff] = useState(isCountingOff);
  if (!STATIC_DEMO) return null;
  const toggle = () => {
    setCountingOff(!off);
    setOff(!off);
  };
  return (
    <div
      role="status"
      className="mb-6 space-y-1 rounded-[var(--radius-sm)] border bg-surface-2 px-4 py-3"
    >
      <p className="text-sm text-ink">
        <span className="font-medium">{t('demo.localTitle')}</span>{' '}
        <span className="text-ink-soft">{t('demo.localBody')}</span>
      </p>
      <p className="text-sm text-ink-soft">
        {off ? `${t('demo.countStopped')} ` : null}
        <button
          type="button"
          onClick={toggle}
          className="text-accent underline pointer-coarse:min-h-11"
        >
          {t(off ? 'demo.countUndo' : 'demo.countStop')}
        </button>
      </p>
    </div>
  );
}

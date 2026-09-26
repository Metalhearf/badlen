import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui';

/** The one-click way into the read-only demo, offered when the instance has seeded one. */
export function DemoEntry({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  const { t } = useTranslation('auth');
  return (
    <div className="mt-4">
      <div className="mb-4 flex items-center gap-3 text-xs text-ink-faint">
        <span className="h-px flex-1 bg-line" />
        {t('demo.or')}
        <span className="h-px flex-1 bg-line" />
      </div>
      <Button
        type="button"
        variant="outline"
        onClick={onClick}
        disabled={disabled}
        className="w-full"
      >
        {t('demo.cta')}
      </Button>
      <p className="mt-2 text-center text-xs text-ink-faint">{t('demo.hint')}</p>
    </div>
  );
}

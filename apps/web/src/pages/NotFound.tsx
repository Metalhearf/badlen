import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

/** Catch-all page for unknown routes. Rendered inside the app shell so an
 * authenticated user keeps the sidebar and can navigate back out. */
export function NotFound() {
  const { t } = useTranslation('common');
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="animate-rise flex max-w-md flex-col items-center text-center">
        <span className="font-display text-7xl font-semibold tracking-tight text-brand">
          {t('notFound.code')}
        </span>
        <h1 className="mt-4 font-display text-2xl tracking-tight">{t('notFound.title')}</h1>
        <p className="mt-2 text-sm text-ink-soft">{t('notFound.subtitle')}</p>
        <Link
          to="/"
          className="mt-6 rounded-[var(--radius-sm)] bg-brand px-4 py-2 text-sm font-medium text-paper transition-[filter] hover:brightness-110"
        >
          {t('notFound.cta')}
        </Link>
      </div>
    </div>
  );
}

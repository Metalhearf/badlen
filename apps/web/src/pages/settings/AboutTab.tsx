import { useTranslation } from 'react-i18next';
import { Card } from '../../components/ui';

export function AboutCard() {
  const { t } = useTranslation(['settings', 'common']);
  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('about.title')}</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-ink-faint">{t('about.application')}</dt>
        {/* Composed from the tagline the shell already shows under the product name,
            rather than written out a second time here. There was a second sentence
            describing the same product, "Badlen, gestionnaire de patrimoine" against
            "Votre bas-de-laine numérique", and two descriptions of one thing can only
            drift. One source now, and this line follows whatever the tagline becomes. */}
        <dd className="font-medium">
          {t('about.applicationValue', { tagline: t('app.tagline', { ns: 'common' }) })}
        </dd>
        <dt className="text-ink-faint">{t('about.version')}</dt>
        <dd className="tnum font-medium">{__APP_COMMIT__}</dd>
        <dt className="text-ink-faint">{t('about.license')}</dt>
        <dd className="font-medium">AGPL-3.0</dd>
        <dt className="text-ink-faint">{t('about.source')}</dt>
        <dd>
          <a
            href="https://github.com/Metalhearf/badlen"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-brand hover:underline"
          >
            github.com/Metalhearf/badlen
          </a>
        </dd>
      </dl>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
          {t('about.nameTitle')}
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">{t('about.nameStory')}</p>
      </div>

      <div className="mt-5 border-t border-line pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
          {t('about.disclaimerTitle')}
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">{t('about.disclaimer')}</p>
      </div>
    </Card>
  );
}

import { useTranslation } from 'react-i18next';

/** The editorial half of the sign-in screen, which the phone does not get. */
export function BrandPanel() {
  const { t } = useTranslation('auth');
  return (
    <div className="bg-grain relative hidden flex-col justify-between border-r border-line bg-surface p-12 md:flex">
      <div className="flex items-baseline gap-2">
        <span className="font-display text-3xl font-semibold tracking-tight">Badlen</span>
        <span className="h-2 w-2 rounded-full bg-brand" />
      </div>
      <div className="max-w-md">
        <h1 className="font-display text-5xl leading-[1.05] tracking-tight">
          {t('brand.headlinePre')} <span className="text-brand">{t('brand.headlineAccent')}</span>{' '}
          {t('brand.headlinePost')}
        </h1>
        <p className="mt-5 text-ink-soft">{t('brand.subtitle')}</p>
      </div>
      <p className="text-xs text-ink-faint">{t('brand.footer')}</p>
    </div>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BrandGradient } from '../../components/BrandGradient';
import { paletteStops } from '../../lib/paletteStops';

/** The editorial half of the sign-in screen, which the phone does not get. */
export function BrandPanel() {
  const { t } = useTranslation('auth');
  const [drawn, setDrawn] = useState(false);
  return (
    <div className="bg-grain relative isolate hidden flex-col justify-between border-r border-line bg-surface p-12 md:flex">
      <div className="flex items-center gap-2">
        <img src="/brand-mark.svg" alt="" className="h-9 w-9 shrink-0" />
        <span className="font-display text-3xl font-semibold tracking-tight">Badlen</span>
      </div>
      <div className="flex flex-1 items-center">
        <div className="max-w-md">
          <p className="font-display text-5xl leading-[1.05] tracking-tight">
            {t('brand.headlinePre')} <span className="text-brand">{t('brand.headlineAccent')}</span>{' '}
            {t('brand.headlinePost')}
          </p>
          <p className="mt-5 text-ink-soft">{t('brand.subtitle')}</p>
        </div>
      </div>
      {/* Its own band between the lead and the footer, so no height can put text over the light; no band, and the screen is as it was, where WebGL2 is missing. */}
      <div className={`relative -mx-12 shrink-0 ${drawn ? 'h-60' : 'h-0'}`}>
        <BrandGradient
          stops={paletteStops}
          crest={0.55}
          onDrawn={setDrawn}
          className="pointer-events-none absolute inset-0 -z-10 h-full w-full"
          style={{
            maskImage:
              'linear-gradient(to bottom, transparent 0, #000 45%, #000 75%, transparent 100%)',
          }}
        />
      </div>
      <p className="text-xs text-ink-faint">{t('brand.footer')}</p>
    </div>
  );
}

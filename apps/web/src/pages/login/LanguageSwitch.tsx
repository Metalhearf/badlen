import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Chip } from '../../components/ui';
import { PREF_LANG_KEY } from '../../lib/preferences';
import { writeStored } from '../../lib/storage';
import i18n, { switchLanguage } from '../../i18n';

/** Each language named in itself, as the language setting lists them. */
const LANGUAGE_NAMES = { fr: 'Français', en: 'English' } as const;

/**
 * The language switch above the form, reachable before signing in.
 *
 * The other language is a chunk to fetch, so the switch can fail, and it says so rather
 * than leaving two buttons that appear to do nothing.
 */
export function LanguageSwitch() {
  const { t } = useTranslation('auth');
  const [failed, setFailed] = useState(false);
  const current = i18n.language?.startsWith('en') ? 'en' : 'fr';

  function change(l: 'fr' | 'en') {
    setFailed(false);
    // The strings for `l` are fetched before anything is written down: the stored
    // preference has to name a language the app was able to show, or the next reload
    // starts by failing again. Written as they land and before they are applied, because
    // the figures on screen read that key and not i18next.
    void switchLanguage(l, () => void writeStored(PREF_LANG_KEY, l)).then((ok) => setFailed(!ok));
  }

  return (
    <div className="absolute right-4 top-4 flex flex-col items-end gap-1">
      {/* The framed group every view switch in the app is drawn in. `Chip` in ui.tsx
          holds why the chosen one is a 1px box and not a fill, and
          `chipContrast.test.tsx` measures it; `bg-surface` here is what puts these two
          on the ground those figures were measured against, this panel being
          `--paper` where the rest of the app asks from inside a card. */}
      <div
        className="flex gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5"
        role="group"
        aria-label={t('common:language.label')}
      >
        {(['fr', 'en'] as const).map((l) => (
          <Chip
            key={l}
            active={current === l}
            aria-pressed={current === l}
            aria-label={`${l.toUpperCase()}, ${LANGUAGE_NAMES[l]}`}
            lang={l}
            onClick={() => change(l)}
            className="uppercase"
          >
            {l}
          </Chip>
        ))}
      </div>
      {failed && (
        <p role="alert" className="max-w-48 text-right text-xs text-negative">
          {t('common:language.switchFailed')}
        </p>
      )}
    </div>
  );
}

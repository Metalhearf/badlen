import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider';
import { SKINS } from '../../theme/skins';
import { usePreference } from '../../lib/preferences';
import { formatDate, type DateFormat } from '../../lib/prefs';
import { Card, Chip, Select } from '../../components/ui';
import { signalAchievement } from '../../lib/achievements';
import i18n from '../../i18n';

// A day past the 12th so the day/month order is unambiguous in the option previews.
const DATE_SAMPLE = new Date(Date.UTC(2026, 0, 31));

/**
 * Start fetching the course text for the language the reader is not on.
 *
 * The import is dynamic so this page never links to the Learn chunk, and it is fired
 * from hover or focus rather than on idle: that is the moment the intent to switch is
 * known. It returns immediately unless the current language's course is already in
 * the store, which only happens once Learn has been opened — so a reader who never
 * opens the course pays nothing, and one who has finds the chapter translated instead
 * of watching i18next fall back on the way back to it.
 */
function prefetchOtherCourse(): void {
  void import('../../i18n/courseBundles').then(({ courseLoaded, registerCourse }) => {
    if (!courseLoaded(i18n.language)) return;
    void registerCourse(i18n.language === 'en' ? 'fr' : 'en');
  });
}

export function PreferencesCard({ windowLabels }: { windowLabels: Record<TimeWindow, string> }) {
  const { t } = useTranslation('settings');
  const { theme, mode, setMode, skin, setSkin } = useTheme();
  // The three of them follow the account now. The PREF_* keys stay the cache keys, so a
  // reader upgrading keeps what they had, and the non-React readers in lib/prefs.ts —
  // formatDate, the i18n bootstrap — still find what they expect where they expect it.
  const [win, setWin] = usePreference('window', '1y');
  const [dateFmt, setDateFmt] = usePreference('dateFormat', 'locale');
  const [lang, setLang] = usePreference('lang', 'fr');
  // Which palette the row is naming underneath itself. Null means "the selected one",
  // so the line always says something and never leaves the reader guessing which
  // swatch is which. Set on hover and on focus, so the keyboard reads the same.
  const [namedSkin, setNamedSkin] = useState<string | null>(null);
  const themeModes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: t('preferences.theme.light') },
    { key: 'dark', label: t('preferences.theme.dark') },
    { key: 'system', label: t('preferences.theme.system') },
  ];

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('preferences.title')}</h2>
      <div className="flex flex-col gap-6">
        <div>
          <p className="text-sm font-medium">{t('preferences.skin.label')}</p>
          <p className="mb-3 text-xs text-ink-faint">{t('preferences.skin.help')}</p>
          {/* Twelve palettes as one row of swatches rather than twelve labelled cards.
              The cards were four rows of them, about 450px and six rows below `sm`,
              which made the palette the tallest thing in Preferences — for a control
              most readers touch once. A swatch keeps what the cards were for, seeing
              the palettes side by side, and the name moves to the line underneath:
              it reads the hovered or focused one, falling back to the selected one, so
              it is never empty and the keyboard gets the same information as the mouse. */}
          <div
            className="flex flex-wrap gap-2"
            onMouseLeave={() => setNamedSkin(null)}
            role="group"
            aria-label={t('preferences.skin.label')}
          >
            {SKINS.map((s) => {
              const sw = s.swatches[theme] ?? s.swatches.dark ?? s.swatches.light!;
              const active = skin === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    // Picking a palette is a tier-1 achievement: a feature many
                    // users never find, and one click to try.
                    signalAchievement('theme_picked');
                    setSkin(s.id);
                  }}
                  onMouseEnter={() => setNamedSkin(s.id)}
                  onFocus={() => setNamedSkin(s.id)}
                  onBlur={() => setNamedSkin(null)}
                  aria-pressed={active}
                  // The name is the accessible name: `label` is a proper noun the app
                  // never translates, so nothing new is worded. `title` gives the mouse
                  // a native tooltip on top of the line below.
                  aria-label={s.label}
                  title={s.label}
                  className={clsx(
                    'h-7 w-7 shrink-0 rounded-full transition-transform',
                    active
                      ? 'ring-2 ring-brand ring-offset-2 ring-offset-surface'
                      : 'hover:scale-110 focus-visible:scale-110',
                  )}
                  style={{
                    // Three identifying colours in 28px: the page, a raised surface and
                    // the accent. The dots the cards showed turn to mud at this size,
                    // and background against accent is what tells two dark palettes
                    // apart. The inset ring keeps a pale palette from vanishing into
                    // the card behind it.
                    background: `linear-gradient(135deg, ${sw.bg} 0 40%, ${sw.surface} 40% 68%, ${sw.brand} 68% 100%)`,
                    boxShadow: 'inset 0 0 0 1px var(--line)',
                  }}
                />
              );
            })}
          </div>
          {/* Fixed height and truncation: the line changes on hover, and a name longer
              than the card must not push the rest of the panel around. */}
          <p className="mt-2 h-4 truncate text-xs font-medium">
            {SKINS.find((s) => s.id === (namedSkin ?? skin))?.label}
          </p>
        </div>
        <Pref label={t('preferences.appearance.label')} help={t('preferences.appearance.help')}>
          <div className="flex gap-1 rounded-full border border-line p-1">
            {themeModes.map((m) => (
              <Chip key={m.key} active={mode === m.key} onClick={() => setMode(m.key)}>
                {m.label}
              </Chip>
            ))}
          </div>
        </Pref>
        <Pref label={t('preferences.language.label')} help={t('preferences.language.help')}>
          {/* Reaching for the selector is the one moment the intent to switch is known,
              so the other language's course text is fetched here rather than on idle.
              Guarded on the course already being loaded, which only happens once Learn
              has been opened: a reader who never opens it downloads nothing extra, and
              one who has finds the chapter already translated instead of watching
              i18next fall back. Hover and focus both, so the keyboard path is covered. */}
          <div onMouseEnter={prefetchOtherCourse} onFocus={prefetchOtherCourse}>
            <Select
              value={lang}
              onChange={(v) => {
                setLang(v);
                void i18n.changeLanguage(v);
              }}
              align="right"
              options={[
                { value: 'fr', label: 'Français' },
                { value: 'en', label: 'English' },
              ]}
            />
          </div>
        </Pref>
        <Pref label={t('preferences.dateFormat.label')} help={t('preferences.dateFormat.help')}>
          <Select
            value={dateFmt}
            onChange={setDateFmt}
            align="right"
            options={(['locale', 'dmy', 'iso'] as DateFormat[]).map((f) => ({
              value: f,
              label: formatDate(DATE_SAMPLE, f),
            }))}
          />
        </Pref>
        <Pref
          label={t('preferences.defaultPeriod.label')}
          help={t('preferences.defaultPeriod.help')}
        >
          <Select
            value={win}
            onChange={setWin}
            align="right"
            options={TIME_WINDOWS.map((w) => ({ value: w, label: windowLabels[w] }))}
          />
        </Pref>
      </div>
    </Card>
  );
}

function Pref({ label, help, children }: { label: string; help: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-ink-faint">{help}</p>
      </div>
      {children}
    </div>
  );
}

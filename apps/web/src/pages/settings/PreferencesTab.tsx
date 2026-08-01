import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { mode, setMode, skin, setSkin } = useTheme();
  // The three of them follow the account now. The PREF_* keys stay the cache keys, so a
  // reader upgrading keeps what they had, and the non-React readers in lib/prefs.ts —
  // formatDate, the i18n bootstrap — still find what they expect where they expect it.
  const [win, setWin] = usePreference('window', '1y');
  const [dateFmt, setDateFmt] = usePreference('dateFormat', 'locale');
  const [lang, setLang] = usePreference('lang', 'fr');
  const themeModes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: t('preferences.theme.light') },
    { key: 'dark', label: t('preferences.theme.dark') },
    { key: 'system', label: t('preferences.theme.system') },
  ];

  return (
    <Card className="animate-rise">
      <h2 className="mb-4 font-display text-lg tracking-tight">{t('preferences.title')}</h2>
      <div className="flex flex-col gap-6">
        {/* The twelve palettes as one labelled dropdown, each entry reading "Palette
            <Name>". This gives up the one thing the swatch row it replaces had, which is
            seeing the colours: a native select can only show the names. That is the
            trade-off, and it is worth stating rather than hiding, because what pays for
            it is that choosing applies the palette at once — the whole interface repaints
            behind the open list, so the preview is the application itself rather than a
            28px approximation of it. The help line says so, so the reader knows to just
            try one.

            Native <select> rather than the hand-rolled Select used by the rows below, and
            deliberately so: this project carries no component library, and a native
            control brings keyboard handling, the platform picker on a phone and screen
            reader support with it, where a hand-rolled listbox asks for every one of
            those back. Its cost is that the open list is drawn by the browser and so does
            not follow the palette, which is a fair price for a control most readers touch
            once. */}
        <Pref
          htmlFor="pref-skin"
          label={t('preferences.skin.label')}
          help={t('preferences.skin.help')}
        >
          <select
            id="pref-skin"
            value={skin}
            onChange={(e) => {
              // Looked up rather than cast: a select can only hand back one of its own
              // option values, and going through the catalogue is what makes that a fact
              // the compiler checks instead of an assumption.
              const next = SKINS.find((s) => s.id === e.target.value);
              if (!next) return;
              // Picking a palette is a tier-1 achievement: a feature many users never
              // find, and one choice to try.
              signalAchievement('theme_picked');
              setSkin(next.id);
            }}
            className="rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
          >
            {SKINS.map((s) => (
              // `label` is a proper noun the app never translates; only the word in front
              // of it is worded, so a new palette adds no string to either locale.
              <option key={s.id} value={s.id}>
                {t('preferences.skin.option', { name: s.label })}
              </option>
            ))}
          </select>
        </Pref>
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

function Pref({
  label,
  help,
  htmlFor,
  children,
}: {
  label: string;
  help: string;
  /**
   * The id of a native control in this row. Given one, the visible label becomes a real
   * `<label>`: clicking the text focuses the control and the accessible name is the one
   * on screen. The rows driven by the hand-rolled Select cannot take it, since what they
   * would point at is a button.
   */
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="block text-sm font-medium">
            {label}
          </label>
        ) : (
          <p className="text-sm font-medium">{label}</p>
        )}
        <p className="text-xs text-ink-faint">{help}</p>
      </div>
      {children}
    </div>
  );
}

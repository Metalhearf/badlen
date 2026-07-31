import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider';
import { SKINS } from '../../theme/skins';
import { usePersistentState } from '../../lib/usePersistentState';
import {
  PREF_WINDOW_KEY,
  PREF_DATE_KEY,
  PREF_LANG_KEY,
  formatDate,
  type DateFormat,
} from '../../lib/prefs';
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
  const [win, setWin] = usePersistentState<TimeWindow>(PREF_WINDOW_KEY, '1y');
  const [dateFmt, setDateFmt] = usePersistentState<DateFormat>(PREF_DATE_KEY, 'locale');
  const [lang, setLang] = usePersistentState<string>(PREF_LANG_KEY, 'fr');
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
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-2">
            {SKINS.map((s) => {
              const sw = s.swatches[theme] ?? s.swatches.dark ?? s.swatches.light!;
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
                  aria-pressed={skin === s.id}
                  className={clsx(
                    'flex flex-col gap-2 rounded-[var(--radius-sm)] border p-2.5 text-left transition-colors',
                    skin === s.id
                      ? 'border-brand ring-1 ring-brand'
                      : 'border-line hover:border-line-strong',
                  )}
                >
                  <div
                    className="flex h-12 items-end gap-1 rounded-[var(--radius-sm)] px-2 py-2"
                    style={{ background: sw.bg, boxShadow: `inset 0 0 0 1px ${sw.surface}` }}
                  >
                    {sw.dots.map((c, i) => (
                      <span
                        key={i}
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ background: c }}
                      />
                    ))}
                    <span
                      className="ml-auto h-6 w-1.5 rounded-full"
                      style={{ background: sw.brand }}
                    />
                  </div>
                  <span className="text-xs font-medium">{s.label}</span>
                </button>
              );
            })}
          </div>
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

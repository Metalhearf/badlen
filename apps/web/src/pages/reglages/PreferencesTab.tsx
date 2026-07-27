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
import i18n from '../../i18n';

export function PreferencesCard({ windowLabels }: { windowLabels: Record<TimeWindow, string> }) {
  const { t } = useTranslation('settings');
  const { mode, setMode, skin, setSkin } = useTheme();
  // The light/dark toggle only makes sense for skins that ship both appearances.
  const dualMode = (SKINS.find((s) => s.id === skin)?.modes.length ?? 2) > 1;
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
      <h3 className="mb-4 font-display text-lg tracking-tight">{t('preferences.title')}</h3>
      <div className="flex flex-col gap-6">
        <div>
          <p className="text-sm font-medium">{t('preferences.skin.label')}</p>
          <p className="mb-3 max-w-prose text-xs text-ink-faint">{t('preferences.skin.help')}</p>
          <div className="grid grid-cols-3 gap-3 max-sm:grid-cols-2">
            {SKINS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSkin(s.id)}
                aria-pressed={skin === s.id}
                className={clsx(
                  'flex flex-col gap-2 rounded-[var(--radius-sm)] border p-2.5 text-left transition-colors',
                  skin === s.id ? 'border-brand ring-1 ring-brand' : 'border-line hover:border-line-strong',
                )}
              >
                <div
                  className="flex h-12 items-end gap-1 rounded-[var(--radius-sm)] px-2 py-2"
                  style={{ background: s.swatch.bg, boxShadow: `inset 0 0 0 1px ${s.swatch.surface}` }}
                >
                  {s.swatch.dots.map((c, i) => (
                    <span key={i} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
                  ))}
                  <span className="ml-auto h-6 w-1.5 rounded-full" style={{ background: s.swatch.brand }} />
                </div>
                <span className="flex items-center justify-between text-xs font-medium">
                  {s.label}
                  {s.modes.length === 1 && (
                    <span className="text-[10px] uppercase tracking-wider text-ink-faint">
                      {s.modes[0]}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
        {dualMode && (
          <Pref label={t('preferences.appearance.label')} help={t('preferences.appearance.help')}>
            <div className="flex gap-1 rounded-full border border-line p-1">
              {themeModes.map((m) => (
                <Chip key={m.key} active={mode === m.key} onClick={() => setMode(m.key)}>
                  {m.label}
                </Chip>
              ))}
            </div>
          </Pref>
        )}
        <Pref label={t('preferences.language.label')} help={t('preferences.language.help')}>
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
        </Pref>
        <Pref
          label={t('preferences.dateFormat.label')}
          help={t('preferences.dateFormat.help', { preview: formatDate(new Date(), dateFmt) })}
        >
          <Select
            value={dateFmt}
            onChange={setDateFmt}
            align="right"
            options={[
              { value: 'locale', label: t('preferences.dateFormat.locale') },
              { value: 'dmy', label: t('preferences.dateFormat.dmy') },
              { value: 'iso', label: t('preferences.dateFormat.iso') },
            ]}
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
        <Pref label={t('preferences.currency.label')} help={t('preferences.currency.help')}>
          <span className="tnum rounded-[var(--radius-sm)] border border-line px-3 py-2 text-sm text-ink-soft">
            EUR (€)
          </span>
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
        <p className="max-w-prose text-xs text-ink-faint">{help}</p>
      </div>
      {children}
    </div>
  );
}

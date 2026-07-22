import { type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type TimeWindow } from '@badlen/shared';
import { useTheme, type ThemeMode } from '../../theme/ThemeProvider';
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
  const { mode, setMode } = useTheme();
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

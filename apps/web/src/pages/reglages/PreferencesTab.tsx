import { type ReactNode } from 'react';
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
  const { mode, setMode } = useTheme();
  const [win, setWin] = usePersistentState<TimeWindow>(PREF_WINDOW_KEY, '1y');
  const [dateFmt, setDateFmt] = usePersistentState<DateFormat>(PREF_DATE_KEY, 'locale');
  const [lang, setLang] = usePersistentState<string>(PREF_LANG_KEY, 'fr');
  const themeModes: { key: ThemeMode; label: string }[] = [
    { key: 'light', label: 'Clair' },
    { key: 'dark', label: 'Sombre' },
    { key: 'system', label: 'Système' },
  ];

  return (
    <Card className="animate-rise">
      <h3 className="mb-4 font-display text-lg tracking-tight">Préférences</h3>
      <div className="flex flex-col gap-6">
        <Pref label="Apparence" help="Thème clair, sombre, ou suivant votre système.">
          <div className="flex gap-1 rounded-full border border-line p-1">
            {themeModes.map((t) => (
              <Chip key={t.key} active={mode === t.key} onClick={() => setMode(t.key)}>
                {t.label}
              </Chip>
            ))}
          </div>
        </Pref>
        <Pref label="Langue" help="Français ou anglais.">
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
        <Pref label="Format de date" help={`Aperçu : ${formatDate(new Date(), dateFmt)}`}>
          <Select
            value={dateFmt}
            onChange={setDateFmt}
            align="right"
            options={[
              { value: 'locale', label: 'Localité (fr-FR)' },
              { value: 'dmy', label: 'JJ/MM/AAAA' },
              { value: 'iso', label: 'AAAA-MM-JJ' },
            ]}
          />
        </Pref>
        <Pref label="Période par défaut" help="Fenêtre affichée à l'ouverture du tableau de bord et du patrimoine.">
          <Select
            value={win}
            onChange={setWin}
            align="right"
            options={TIME_WINDOWS.map((w) => ({ value: w, label: windowLabels[w] }))}
          />
        </Pref>
        <Pref label="Devise" help="Base de valorisation (multidevise à venir).">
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

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { SKINS, DEFAULT_SKIN, type SkinId } from './skins';

type Theme = 'light' | 'dark';
export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeCtx {
  theme: Theme; // effective light/dark currently applied
  mode: ThemeMode; // user preference (may be "system")
  setMode: (m: ThemeMode) => void;
  toggle: () => void;
  skin: SkinId; // active palette skin
  setSkin: (s: SkinId) => void;
}

const Ctx = createContext<ThemeCtx | null>(null);
const MODE_KEY = 'badlen-theme-mode';
const SKIN_KEY = 'badlen-skin';

function initialMode(): ThemeMode {
  const stored = localStorage.getItem(MODE_KEY);
  if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
  // Migrate the previous light/dark-only preference.
  const legacy = localStorage.getItem('badlen-theme');
  return legacy === 'light' || legacy === 'dark' ? legacy : 'system';
}

function initialSkin(): SkinId {
  const stored = localStorage.getItem(SKIN_KEY);
  return SKINS.some((s) => s.id === stored) ? (stored as SkinId) : DEFAULT_SKIN;
}

function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(initialMode);
  const [system, setSystem] = useState<Theme>(systemTheme);
  const [skin, setSkin] = useState<SkinId>(initialSkin);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const modePref: Theme = mode === 'system' ? system : mode;
  const skinDef = SKINS.find((s) => s.id === skin) ?? SKINS[0]!;
  // A single-appearance skin (e.g. Tokyo Night) pins the light/dark attribute so
  // components that read `theme` behave consistently with the palette on screen.
  const theme: Theme = skinDef.modes.length === 1 ? skinDef.modes[0]! : modePref;

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-skin', skin);
    localStorage.setItem(MODE_KEY, mode);
    localStorage.setItem(SKIN_KEY, skin);
  }, [theme, mode, skin]);

  return (
    <Ctx.Provider
      value={{
        theme,
        mode,
        setMode,
        toggle: () => setMode(theme === 'dark' ? 'light' : 'dark'),
        skin,
        setSkin,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}

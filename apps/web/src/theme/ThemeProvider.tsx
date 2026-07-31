import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { SKINS, DEFAULT_SKIN, type SkinId } from './skins';
import { usePreference } from '../lib/preferences';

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
  // Both follow the account now, seeded from the local cache so the first paint is already
  // in the right palette. The initial* functions stay as the fallback: they are what a
  // browser that has never held either value falls back to, legacy-key migration included.
  const [storedMode, setStoredMode] = usePreference('themeMode', initialMode());
  const [storedSkin, setStoredSkin] = usePreference('skin', initialSkin());
  const [system, setSystem] = useState<Theme>(systemTheme);

  // Both arrive as plain strings, from a JSON column the server only pattern-checks, so
  // they are validated here — which is also where an id from a build that shipped a
  // palette this one does not have gets turned back into the default.
  const mode: ThemeMode =
    storedMode === 'light' || storedMode === 'dark' || storedMode === 'system'
      ? storedMode
      : 'system';
  const skin: SkinId = SKINS.some((s) => s.id === storedSkin)
    ? (storedSkin as SkinId)
    : DEFAULT_SKIN;
  const setMode = (m: ThemeMode) => setStoredMode(m);
  const setSkin = (s: SkinId) => setStoredSkin(s);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Every skin ships both appearances, so the effective theme just follows the mode.
  const theme: Theme = mode === 'system' ? system : mode;

  // Only the attributes here: caching the two values is the preferences store's job now,
  // and writing them twice would have this effect fight it.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-skin', skin);
  }, [theme, skin]);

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

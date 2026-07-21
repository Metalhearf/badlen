import { useEffect, useState } from 'react';

/**
 * useState whose value is mirrored to localStorage, so it survives unmounting
 * (e.g. switching between the Outils calculators) and page reloads. Not synced
 * to the backend — purely local convenience.
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw !== null ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // storage unavailable (private mode, quota) — stay in-memory only.
    }
  }, [key, value]);
  return [value, setValue] as const;
}

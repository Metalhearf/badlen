import { useEffect, useState } from 'react';
import { readStoredJson, writeStoredJson } from './storage';

/**
 * useState whose value is mirrored to localStorage, so it survives unmounting
 * (e.g. switching between the Tools calculators) and page reloads. Not synced
 * to the backend, purely local convenience: a browser that refuses the store keeps
 * the value in memory for the life of the page and loses it on the next load.
 */
export function usePersistentState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => (readStoredJson(key) as T | null) ?? initial);
  useEffect(() => {
    writeStoredJson(key, value);
  }, [key, value]);
  return [value, setValue] as const;
}

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { setPreference, usePreference } from './preferences';

export interface Release {
  version: string;
  /** ISO day. */
  date: string;
  summary: string;
  highlights: string[];
}

/** The numeric part of a version: a pre-release counts as the release it leads to. */
function core(version: string): number[] {
  return version
    .split('-')[0]!
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
}

/** Positive when `a` is the newer, by major, minor and patch. */
export function compareVersions(a: string, b: string): number {
  const x = core(a);
  const y = core(b);
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

type RawRelease = { date?: unknown; summary?: unknown; highlights?: unknown };

/** The entries of a language's `whatsNew` bundle, newest first; anything malformed is skipped. */
export function parseReleases(bundle: unknown): Release[] {
  const raw = (bundle as { releases?: Record<string, RawRelease> } | undefined)?.releases ?? {};
  return Object.entries(raw)
    .flatMap(([version, entry]) => {
      if (typeof entry.summary !== 'string' || typeof entry.date !== 'string') return [];
      const highlights = Object.values((entry.highlights ?? {}) as Record<string, unknown>).filter(
        (h): h is string => typeof h === 'string',
      );
      return [{ version, date: entry.date, summary: entry.summary, highlights }];
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** An account that never read an entry has seen none; one past the newest has nothing to catch up on. */
export function isUnseen(latest: Release | undefined, seen: string): boolean {
  return latest !== undefined && (seen === '' || compareVersions(latest.version, seen) > 0);
}

let dialogOpen = false;
const listeners = new Set<() => void>();
const setDialogOpen = (next: boolean) => {
  dialogOpen = next;
  for (const notify of listeners) notify();
};

/** The one dialog, opened from the card, the rail and Settings, About. */
export function useWhatsNewDialog(): boolean {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => void listeners.delete(notify);
    },
    () => dialogOpen,
  );
}

export const closeWhatsNew = () => setDialogOpen(false);

/** Marks the newest entry as read, for the account, and opens the dialog. */
export function openWhatsNew(latest: Release | undefined): void {
  if (latest) setPreference('whatsNewSeen', latest.version);
  setDialogOpen(true);
}

/**
 * The entries in the language in use, loaded after the first paint from the
 * `whatsNew` bundle, and whether the newest one is still unseen.
 */
export function useWhatsNew() {
  const { i18n } = useTranslation();
  const lng = i18n.language;
  const [, loaded] = useState(0);
  useEffect(() => {
    let live = true;
    void import('../i18n/whatsNewBundles')
      .then(({ registerWhatsNew }) => registerWhatsNew(lng))
      .then(() => live && loaded((n) => n + 1))
      .catch(() => {
        // No chunk, no card; the next load tries again.
      });
    return () => {
      live = false;
    };
  }, [lng]);

  const [seen, setSeen] = usePreference('whatsNewSeen', '');
  const releases = parseReleases(i18n.getResourceBundle(lng, 'whatsNew'));
  const latest = releases[0];
  return {
    releases,
    latest,
    unseen: isUnseen(latest, seen),
    dismiss: () => latest && setSeen(latest.version),
    open: () => openWhatsNew(latest),
  };
}

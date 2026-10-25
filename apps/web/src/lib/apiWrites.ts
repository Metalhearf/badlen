/**
 * Who to tell when a write goes through. Its own module rather than exports on `lib/api`,
 * which many web suites replace wholesale without carrying new exports over.
 */

type WriteListener = (path: string) => void;

const listeners = new Set<WriteListener>();

/**
 * Told the path (query string included) of every write the API accepted, so a subscriber
 * can rule out a route it knows to be irrelevant.
 */
export function onApiWrite(fn: WriteListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Announces one accepted write; a throwing subscriber must not cost the caller its answer. */
export function notifyApiWrite(path: string): void {
  for (const fn of listeners) {
    try {
      fn(path);
    } catch {
      // Deliberately silent.
    }
  }
}

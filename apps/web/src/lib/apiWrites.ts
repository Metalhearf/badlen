/**
 * Who to tell when a write goes through, and nothing else.
 *
 * `lib/api` is the one place every write passes through, so a fact that follows from
 * "something was written" belongs there rather than beside each gesture: a criterion the
 * API derives from the reader's own rows is earned by the write itself, with nothing in
 * the browser to report.
 *
 * A module of its own rather than two more exports on `lib/api`, because the web suites
 * that replace that module wholesale do not carry its other exports over: a new export
 * there is an import that fails to resolve in every one of them. Here, a suite that mocks
 * the transport simply has no writes to be told about.
 */

type WriteListener = (path: string) => void;

const listeners = new Set<WriteListener>();

/**
 * Told the path of every write this application makes that the API accepted, so a
 * subscriber can rule out a route whose write it knows to be irrelevant. The path is the
 * one the call site wrote, and it may carry a query string.
 */
export function onApiWrite(fn: WriteListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Announces one accepted write. Called by `lib/api` and nowhere else.
 *
 * A subscriber that throws must not cost the caller its answer: the write worked, and
 * there is nothing to say about it to code that was only ever asking for the response.
 */
export function notifyApiWrite(path: string): void {
  for (const fn of listeners) {
    try {
      fn(path);
    } catch {
      // Deliberately silent: see above.
    }
  }
}

/**
 * Who to tell when a write goes through, and nothing else.
 *
 * `lib/api` is the one place every write in the application passes through: the eighty-odd
 * call sites all reach its verbs, so a fact that follows from "something was written"
 * belongs there rather than beside each gesture. `lib/achievements` is the one subscriber
 * so far, and what it needs is exactly that: a criterion the API derives from the reader's
 * own rows is earned by the write itself, with nothing in the browser to report, so the
 * answer holding it has to be asked for again the moment the write lands.
 *
 * It is a module of its own rather than two more exports on `lib/api` because thirty-seven
 * web suites replace that module wholesale, without carrying its other exports over. A new
 * export there is a new import that fails to resolve in every one of them, and the failure
 * lands on whichever module happened to read it. Here, a suite that mocks the transport
 * simply has no writes to be told about, which is what it was asking for.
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

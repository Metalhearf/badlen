/**
 * The one door to the browser's local stores.
 *
 * Seven modules reached `localStorage` directly, each with a tolerance of its own, and
 * one of them -- the theme, read at the root of the tree before anything else renders --
 * had none at all. A browser that refuses site data took the whole interface down there,
 * which is exactly what the preferences module had warned against two files away.
 *
 * The guard is a `try` around the access and not a `typeof` test, because the property
 * itself throws: Chrome with site data blocked raises a `SecurityError` on `localStorage`
 * before any method of it is called, so `typeof localStorage === 'undefined'` is not the
 * check, it is the throw. Nothing below ever propagates: a refused store means the
 * default value, not a blank page.
 *
 * What is stored is the reader's convenience and never their data: every figure comes
 * from the server, and these keys only decide which of them is shown first.
 */

function store(session: boolean): Storage | null {
  try {
    return session ? sessionStorage : localStorage;
  } catch {
    return null;
  }
}

export function readStored(key: string, { session = false } = {}): string | null {
  try {
    return store(session)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

/** Whether the value could be written. The callers that care are the ones that read it back. */
export function writeStored(key: string, value: string, { session = false } = {}): boolean {
  try {
    const target = store(session);
    if (!target) return false;
    target.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeStored(key: string, { session = false } = {}): void {
  try {
    store(session)?.removeItem(key);
  } catch {
    // Nothing was stored, so there is nothing to forget.
  }
}

/**
 * A stored JSON value, or `undefined` when there is none.
 *
 * A value an older build wrote in a shape this one cannot parse reads as absent rather
 * than as a failure, so the default stands until the reader chooses again. A stored
 * `null` reads as absent too, which no caller stores on purpose and every caller wants.
 */
export function readStoredJson(key: string, { session = false } = {}): unknown {
  const raw = readStored(key, { session });
  if (raw === null) return undefined;
  try {
    return (JSON.parse(raw) as unknown) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeStoredJson(key: string, value: unknown, { session = false } = {}): boolean {
  return writeStored(key, JSON.stringify(value), { session });
}

/**
 * Strips the quotes a JSON encoding left around a plain string.
 *
 * Four modules carried a line of their own for this, and it is not cosmetic: `"3m"` with
 * its quotes matches no time window, so the preference took effect nowhere. Both ends are
 * required, so a value that merely starts with a quote is left as it is and falls back to
 * the default rather than being trimmed into something it never said.
 */
export function unquote(raw: string): string {
  return raw.length > 1 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
}

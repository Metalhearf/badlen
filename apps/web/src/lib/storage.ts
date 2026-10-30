/**
 * The one door to the browser's local stores. A `try` around the access, not a `typeof`:
 * Chrome with site data blocked throws a `SecurityError` on reading `localStorage`
 * itself. Nothing propagates: a refused store means the default, not a blank page.
 *
 * Not only conveniences: the Tools calculators keep a typed salary or loan amount here,
 * which is why `clearStored` sweeps the prefix.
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
    // Nothing was stored.
  }
}

/** Every key this application writes starts with it, whether it goes on with `:` or `-`. */
const PREFIX = 'badlen';

/**
 * Forgets every local key this application wrote, except the ones named: a list of what
 * to remove is one somebody forgets to add a salary to.
 */
export function clearStored(keep: readonly string[]): void {
  const doomed: string[] = [];
  try {
    const target = store(false);
    if (!target) return;
    // Names first: `key(i)` shifts under a removal.
    for (let i = 0; i < target.length; i++) {
      const key = target.key(i);
      if (key !== null && key.startsWith(PREFIX) && !keep.includes(key)) doomed.push(key);
    }
  } catch {
    // A refused store holds nothing.
  }
  for (const key of doomed) removeStored(key);
}

/**
 * A stored JSON value, or `undefined` when there is none, unparsable (an older build's
 * shape), or `null`.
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
 * Strips the quotes a JSON encoding left around a plain string: `"3m"` with its quotes
 * matches no window. Both ends required.
 */
export function unquote(raw: string): string {
  return raw.length > 1 && raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
}

/** The French spellings the calculators' keys used to have, and what each is called now. */
const LEGACY_KEYS: Record<string, string> = {
  'salaire:brutMensuel': 'salary:monthlyGross',
  'salaire:statut': 'salary:status',
  'salaire:alsace': 'salary:alsace',
  'salaire:quotite': 'salary:workingTime',
  'salaire:mutuelleSalarie': 'salary:employeeCover',
  'salaire:mutuelleEmployeur': 'salary:employerCover',
  'salaire:tauxPas': 'salary:withholdingRate',
  'salaire-inflation:historique': 'salary-inflation:history',
  'salaire-inflation:base': 'salary-inflation:base',
  'salaire-inflation:periode': 'salary-inflation:period',
  'budget:revenus': 'budget:income',
  'budget:invest': 'budget:invest',
  'budget:depenses': 'budget:expenses',
  'pret:amount': 'loan:amount',
  'pret:years': 'loan:years',
  'pret:rate': 'loan:rate',
  'pret:insurance': 'loan:insurance',
  'sim:retBourse': 'sim:stockReturn',
  'sim:retAutre': 'sim:otherReturn',
  'sim:taxBourse': 'sim:stockTax',
  'sim:taxAutre': 'sim:otherTax',
};

/**
 * Moves a value typed under the old `badlen:outils:` prefix to its new key, once: a key
 * already holding a value wins, and the old one is dropped either way. The prefix alone
 * covers the keys whose tail did not change.
 */
export function adoptLegacyKeys(): void {
  const old: string[] = [];
  try {
    const target = store(false);
    for (let i = 0; target && i < target.length; i++) {
      const key = target.key(i);
      if (key?.startsWith('badlen:outils:')) old.push(key);
    }
  } catch {
    return;
  }
  for (const key of old) {
    const tail = key.slice('badlen:outils:'.length);
    const next = `badlen:tools:${LEGACY_KEYS[tail] ?? tail}`;
    const value = readStored(key);
    if (value !== null && readStored(next) === null) writeStored(next, value);
    removeStored(key);
  }
}

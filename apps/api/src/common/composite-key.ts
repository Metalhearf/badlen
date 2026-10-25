/**
 * The key of a `Map` whose entries are named by several strings a reader typed.
 * Length-prefixed rather than separated, so no value can forge a separator:
 * `compositeKey('a|b', 'c')` and `compositeKey('a', 'b|c')` differ. Never a NUL byte:
 * it made `grep` treat the file as binary.
 */
export function compositeKey(...parts: string[]): string {
  return parts.map((p) => `${p.length}:${p}`).join('|');
}

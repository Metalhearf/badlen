/**
 * The key of a `Map` whose entries are named by several strings at once.
 *
 * Three separators were in use for this one need: a space, a vertical bar, and, in the
 * restore, a literal NUL byte. The NUL is what this file is really about: it made `grep`
 * call an 1 880-line service binary and answer with a single line saying so instead of
 * with the matches, so the export code read as if it never mentioned an account, and a
 * test had to assert the byte was still there to explain why another test read the file
 * through `readFileSync`. A separator nobody can type is a poor reason for a source file
 * to stop being searchable.
 *
 * For the keys whose parts are values a reader typed: a category's name, a security's
 * name. `lotKey` in lot-quantity.ts joins two generated identifiers instead, which can
 * hold no separator at all, and keeps its space.
 *
 * The parts are length-prefixed rather than separated, which is what makes the key
 * injective without choosing a byte the values promise never to contain. A reader can name
 * a category `a|b`, and two parts of two keys can always be cut at the same place here:
 * `compositeKey('a|b', 'c')` and `compositeKey('a', 'b|c')` are different keys. The number
 * of parts is read back out of the key too, so keys of different arities never collide
 * either.
 */
export function compositeKey(...parts: string[]): string {
  return parts.map((p) => `${p.length}:${p}`).join('|');
}

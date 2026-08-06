// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A message nobody hears is a message that does not exist.
 *
 * Three times over this run the defect found was the same one: a sentence the
 * server took the trouble to write, rendered into the page, and announced to
 * nobody. A screen reader does not notice a `<p>` that turns up under a form after
 * a failed submit; it reads what it is told to read, and it is told by
 * `role="alert"` (interrupting, for a refusal) or `role="status"` (polite, for an
 * outcome that went well).
 *
 * Such a message has a recognisable shape in this codebase, and it is the shape
 * this sweep looks for: an element that is rendered only when something has
 * happened (`{error && …}`, `{saved && …}`, `{mut.isError && …}`), coloured by how
 * it went (`text-negative`, `text-positive`, `text-brand`), and holding one piece
 * of text: a message variable or a single `t(…)` call. An amount painted red is
 * not caught by this, because its text is a formatter call and not a sentence, and
 * that is the distinction that keeps the sweep quiet enough to stay read.
 *
 * What it deliberately cannot see: a message rendered without an outcome colour,
 * and a message handed to a child component as a prop. The second is why
 * `CodeError` in SecurityTab carries its own `role` at its own definition.
 */

const WEB_SRC = join(__dirname, '..');

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return tsxFiles(p);
    return name.endsWith('.tsx') && !name.endsWith('.test.tsx') ? [p] : [];
  });
}

/**
 * `{something && <p className="… text-negative">{message}`: the condition, the
 * outcome colour, and the single piece of text, in one match. The condition may
 * chain (`{added && !error && (`), and the text is either a bare name or one
 * `t(…)` call, whose own parentheses are allowed to nest once for its options.
 */
const OUTCOME =
  /\{\s*[\w.]+(?:\s*&&\s*!?[\w.()' ]+)*\s*&&\s*\(?\s*<(\w+)([^<>]*className=[^<>]*(?:text-positive|text-brand|text-negative)[^<>]*)>\s*\{?\s*(t\((?:[^()]|\([^()]*\))*\)|[A-Za-z_][\w.]*)/g;

/** `role="alert"`, `role="status"`, or a live region declared by hand. */
const ANNOUNCED = /\brole=(?:"|')(?:alert|status)(?:"|')|\baria-live=/;

/**
 * Coloured text that is not an outcome, with the reason it stays silent. Keyed by
 * `file:line` so that moving the code makes the exemption expire rather than
 * follow it unnoticed.
 */
const NOT_AN_OUTCOME: Record<string, string> = {
  'pages/settings/SecurityTab.tsx:143':
    'marque la session en cours dans la liste, un état permanent et non le résultat d’un geste',
  'pages/settings/AccountTab.tsx:345':
    'désigne celle des deux cases que le lecteur a choisie, un état et non le résultat d’un geste ; le bouton radio de la case le dit déjà par checked, que le lecteur d’écran annonce avec « 1 sur 2 », donc l’annoncer une deuxième fois ferait entendre deux fois le même choix',
};

describe('every outcome message is announced', () => {
  it('finds none rendered into silence', () => {
    const silent: string[] = [];

    for (const file of tsxFiles(WEB_SRC)) {
      const rel = file.slice(WEB_SRC.length + 1);
      const text = readFileSync(file, 'utf8');

      for (const m of text.matchAll(OUTCOME)) {
        // The line named is the one that opens the element, not the one that
        // opens the condition: it is the line an exemption would have to point at.
        const opens = m.index + m[0].indexOf(`<${m[1]}`);
        const at = `${rel}:${text.slice(0, opens).split('\n').length}`;
        if (ANNOUNCED.test(m[2]!) || at in NOT_AN_OUTCOME) continue;
        silent.push(`${at}  <${m[1]}> ${m[3]}`);
      }
    }

    expect(silent).toEqual([]);
  });

  it('keeps no exemption on a line that no longer says what it said', () => {
    for (const [at, reason] of Object.entries(NOT_AN_OUTCOME)) {
      const [rel, line] = at.split(':');
      const source = readFileSync(join(WEB_SRC, rel!), 'utf8').split('\n');
      expect(reason.length, `${at} sans raison écrite`).toBeGreaterThan(20);
      expect(source[Number(line) - 1], at).toMatch(/text-(positive|brand|negative)/);
    }
  });
});

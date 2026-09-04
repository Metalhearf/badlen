// @vitest-environment node
// Nothing here renders, so nothing here needs a browser. Building one costs about a
// second and a half per file on a busy machine and buys this file nothing.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A message nobody hears is a message that does not exist.
 *
 * The defect is always the same one: a sentence the server took the trouble to
 * write, rendered into the page, and announced to nobody. A screen reader does not
 * notice a `<p>` that turns up under a form after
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

/** One source line's worth of indentation and wrapping is not part of the code. */
const flatten = (code: string): string => code.replace(/\s+/g, ' ').trim();

type Coloured = {
  /** Path under `src/`, and the line the element opens on: for the report only. */
  rel: string;
  line: number;
  tag: string;
  attrs: string;
  text: string;
  /** Everything the sweep read, whitespace flattened. This is the exemption key. */
  code: string;
};

function colouredMessages(): Coloured[] {
  const found: Coloured[] = [];
  for (const file of tsxFiles(WEB_SRC)) {
    const rel = file.slice(WEB_SRC.length + 1);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(OUTCOME)) {
      // The line named is the one that opens the element, not the one that opens the
      // condition: it is the line a reader of the report has to go and look at.
      const opens = m.index + m[0].indexOf(`<${m[1]}`);
      found.push({
        rel,
        line: text.slice(0, opens).split('\n').length,
        tag: m[1]!,
        attrs: m[2]!,
        text: m[3]!,
        code: flatten(m[0]),
      });
    }
  }
  return found;
}

/**
 * Coloured text that is not an outcome, with the reason it stays silent.
 *
 * Keyed by the file and by the source of the element itself — the condition, the
 * tag, the class list and the one piece of text, exactly the four things the sweep
 * read to catch it — rather than by `file:line`. The point of a key that can expire
 * is that rewriting the exempted element makes the exemption stop applying, instead
 * of following the rewrite unnoticed; a line number does expire, but it also expires
 * on any insertion anywhere above, which is a false alarm and cost sixteen
 * recalibrations in thirty days. This key holds both halves of that bargain: it
 * cannot survive a change to the condition, the tag, the colour or the sentence,
 * which is the whole set of edits that could turn the element into a real outcome
 * message, and it does not notice a line inserted a hundred lines higher up.
 *
 * `keeps no exemption on an element that is not there any more` below is the other
 * half: it fails if an exemption matches no element, and if it matches more than one,
 * so a copy of the exempted element elsewhere in the same file has to be looked at
 * rather than being covered for free.
 */
const NOT_AN_OUTCOME: { rel: string; code: string; reason: string }[] = [
  {
    rel: 'pages/settings/SecurityTab.tsx',
    code: `{s.current && ( <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand"> {t('sessions.current')`,
    reason:
      'marque la session en cours dans la liste, un état permanent et non le résultat d’un geste',
  },
  {
    rel: 'pages/settings/AccountTab.tsx',
    code: `{selected && ( <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand"> {t('data.boxActive')`,
    reason:
      'désigne celle des deux cases que le lecteur a choisie, un état et non le résultat d’un geste ; le bouton radio de la case le dit déjà par checked, que le lecteur d’écran annonce avec « 1 sur 2 », donc l’annoncer une deuxième fois ferait entendre deux fois le même choix',
  },
];

const exempted = (m: Coloured): boolean =>
  NOT_AN_OUTCOME.some((e) => e.rel === m.rel && flatten(e.code) === m.code);

describe('every outcome message is announced', () => {
  it('finds none rendered into silence', () => {
    const silent = colouredMessages()
      .filter((m) => !ANNOUNCED.test(m.attrs) && !exempted(m))
      .map((m) => `${m.rel}:${m.line}  <${m.tag}> ${m.text}`);

    expect(silent).toEqual([]);
  });

  it('keeps no exemption on an element that is not there any more', () => {
    const found = colouredMessages();
    for (const e of NOT_AN_OUTCOME) {
      const hits = found.filter((m) => m.rel === e.rel && m.code === flatten(e.code));
      expect(
        e.reason.length,
        `${e.rel} — ${e.code} : exemption sans raison écrite`,
      ).toBeGreaterThan(20);
      // Zero: the element was rewritten or removed, and the exemption has to be
      // rewritten with it or dropped. More than one: two elements now answer to the
      // same reason, and only one of them was ever looked at.
      expect(hits.length, `${e.rel} — ${e.code}`).toBe(1);
    }
  });
});

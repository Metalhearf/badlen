// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { tree } from './sources';

/**
 * The guard on the section heading that is an interrogative clause.
 *
 * A heading names what is under it, so a reader who is scanning can decide whether to
 * stop. "What it totals" names nothing: the title is the question and the answer is
 * inside, so the reader pays two readings for one section. The sweep that landed with
 * this test found thirty-eight of them across the documentation site, on twenty-six of
 * its fifty-five pages, and the shape was always the same one.
 *
 * The line is grammatical rather than a matter of taste, which is what makes it worth a
 * test. The forbidden form is the interrogative pronoun standing where the subject or
 * the object belongs: `What`, `Where`, `Which`, `Who`, and in French `Ce que`, `Ce qui`,
 * `Ce qu'`, `Où`, `Qui`, `Quel` with the fronted spellings French adds on top
 * (`Vers quoi`, `D'où`, `À quelle`). Nothing names its subject, so nothing is announced.
 *
 * `Why`, `When` and `How` are a different object and are left alone. There the pronoun
 * is circumstantial and the subject is already in the title: "Why every account is
 * listed" says the section is about the list of accounts and only the angle is
 * interrogative. One reading is enough, so those headings stay.
 *
 * A heading may be a whole question, in the reader's own person, with its question mark,
 * and this guard accepts one. That heading belongs on the FAQ and on the troubleshooting
 * page, which is where a reader arrives carrying a question of their own; nothing else
 * on the site should be written that way, and nothing here can tell the difference.
 *
 * Three things it cannot do, so that the next reader does not trust it for them:
 *
 *  1. It judges a form, never a quality. It cannot tell whether "The total" is a better
 *     heading than "What it totals", and it will take a noun phrase that announces a
 *     count the section does not contain. Writing "The six metrics" over five metrics
 *     passes here and is worse than the heading it replaced.
 *  2. It does not see the clause in disguise. "Everything it totals" and "All that it
 *     holds" are the same heading with the pronoun swapped, and both pass.
 *  3. It reads headings and nothing else. The same reflex writes the frontmatter
 *     `description:` of a page and the column header of a table, and the sweep found it
 *     in both. Neither is read here.
 *
 * It holds a form, not a page. The form is what came back thirty-eight times.
 */

const REPO = join(__dirname, '..', '..', '..', '..');
const DOCS = join(REPO, 'docs', 'src', 'content', 'docs');

/**
 * The openings refused, by the language of the page carrying them.
 *
 * French is not the English list translated. It fronts the preposition where English
 * leaves it at the end, so "What the proxy points at" is "Vers quoi pointe le proxy" and
 * the English list sees nothing. The pairing of the two trees, page by page, is what
 * found those; a prefix list alone missed two of them and will miss the next one.
 *
 * `Combien` is deliberately absent. Its English twin is "How many", which names its
 * subject and is a heading this rule keeps.
 */
const REFUSED: { lang: 'en' | 'fr'; opening: RegExp }[] = [
  { lang: 'en', opening: /^(?:What|Where|Which|Who)(?=[\s,:'’]|$)/ },
  { lang: 'fr', opening: /^Ce qu(?:e|i|['’])/ },
  {
    lang: 'fr',
    opening:
      /^(?:Quels?|Quelles?|Où|Qui|Vers quoi|D['’]où|À quelle|À quoi|De quoi|En quoi)(?=[\s,:'’]|$)/,
  },
];

/**
 * The headings that keep one of those openings, and why.
 *
 * These are data rather than a cleverer regex on purpose, as on the em dash: an
 * exception hidden inside a pattern is an exception nobody can count. Each one is named
 * by its page and its own text, never by a line number. A line number is the obvious
 * anchor and the wrong one here, because inserting a paragraph higher up the page moves
 * the heading without changing a word of it and the exemption would then excuse
 * whatever had drifted into its place. The text is what the rule judges, so the text is
 * what the exemption names.
 */
const KEPT: { where: string; heading: string; why: string }[] = [
  {
    where: 'docs/introduction.mdx',
    heading: 'Where to go from here',
    why: 'the universal closing heading of a documentation page, and read as a signpost rather than as a question',
  },
  {
    where: 'fr/docs/introduction.mdx',
    heading: 'Où aller ensuite',
    why: 'the French twin of the same signpost',
  },
  {
    where: 'fr/docs/administration/backups.md',
    heading: 'À quelle fréquence',
    why: 'a cadence, readable on its own; its English twin is "How often", which this rule keeps',
  },
];

const EXEMPT = new Set(KEPT.map((k) => `${k.where}  ${k.heading}`));

interface Heading {
  /** What a failure names: the page, and the heading's own text. */
  where: string;
  level: number;
  text: string;
}

/**
 * Every ATX heading of every documentation page, frontmatter and code blocks left out.
 *
 * A fenced block holds shell comments and Markdown samples that open on a `#`, and the
 * YAML frontmatter holds the page title, which is not a section heading and is written
 * as a field rather than as one. Reading either would report headings no reader ever
 * meets.
 */
function headings(): Heading[] {
  return tree(DOCS, (file) => file.endsWith('.md') || file.endsWith('.mdx')).flatMap(
    ({ file, text }) => {
      const found: Heading[] = [];
      let fence: string | null = null;
      let frontmatter = false;
      text.split('\n').forEach((line, i) => {
        if (i === 0 && line.trim() === '---') {
          frontmatter = true;
          return;
        }
        if (frontmatter) {
          if (line.trim() === '---') frontmatter = false;
          return;
        }
        const opened = /^\s*(```+|~~~+)/.exec(line);
        if (opened) {
          const token = opened[1][0].repeat(3);
          if (fence === null) fence = token;
          else if (fence === token) fence = null;
          return;
        }
        if (fence !== null) return;
        const heading = /^(#{2,6})\s+(.*?)\s*$/.exec(line);
        if (heading) found.push({ where: file, level: heading[1].length, text: heading[2] });
      });
      return found;
    },
  );
}

/** Whether a heading opens on a pronoun standing where its subject belongs. */
function isClause({ where, text }: Heading): boolean {
  if (text.endsWith('?')) return false;
  const lang = where.startsWith('fr/') ? 'fr' : 'en';
  return REFUSED.some((r) => r.lang === lang && r.opening.test(text));
}

describe('a section heading', () => {
  it('is really being read, on both sides of the site', () => {
    // A walk that found nothing would pass the assertion below in silence. These are
    // floors, not counts: they move with every page written.
    const all = headings();
    expect(all.filter((h) => !h.where.startsWith('fr/')).length).toBeGreaterThan(200);
    expect(all.filter((h) => h.where.startsWith('fr/')).length).toBeGreaterThan(200);
  });

  it('names what is under it rather than asking about it', () => {
    expect(
      headings()
        .filter(isClause)
        .filter((h) => !EXEMPT.has(`${h.where}  ${h.text}`))
        .map((h) => `${h.where}  ${'#'.repeat(h.level)} ${h.text}`),
    ).toEqual([]);
  });

  it('still carries each heading that was kept on purpose', () => {
    // An exemption outlives what it excused: a heading rewritten or a page renamed
    // leaves a line in KEPT that quietly excuses nothing, and the next clause to land
    // under that name is excused by it.
    const clauses = new Set(
      headings()
        .filter(isClause)
        .map((h) => `${h.where}  ${h.text}`),
    );
    expect([...EXEMPT].filter((key) => !clauses.has(key))).toEqual([]);
  });
});

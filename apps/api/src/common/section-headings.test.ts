// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { tree } from './sources';

/**
 * The guard on the section heading that is an interrogative clause: "What it totals"
 * names nothing, so the reader pays two readings for one section.
 *
 * Refused: the pronoun standing where the subject or object belongs (`What`, `Where`,
 * `Which`, `Who`; `Ce que`, `Où`, `Quel`, `Vers quoi`...). `Why`, `When` and `How` keep
 * their subject in the title and stay. A whole question with its question mark is
 * accepted, for the FAQ and troubleshooting pages.
 *
 * It judges a form, never a quality, misses the clause in disguise ("Everything it
 * totals"), and reads headings only, not frontmatter descriptions or table headers.
 */

const REPO = join(__dirname, '..', '..', '..', '..');
const DOCS = join(REPO, 'docs', 'src', 'content', 'docs');

/**
 * The openings refused. Every page is read against both lists: an English heading left
 * on a French page is the commonest residue of a half-finished translation. French
 * fronts the preposition ("Vers quoi pointe le proxy"). `Combien` is absent: its twin
 * "How many" names its subject.
 */
const REFUSED: { opening: RegExp }[] = [
  { opening: /^(?:What|Where|Which|Who)(?=[\s,:'’]|$)/ },
  { opening: /^Ce qu(?:e|i|['’])/ },
  {
    opening:
      /^(?:Quels?|Quelles?|Où|Qui|Vers quoi|D['’]où|À quelle|À quoi|De quoi|En quoi)(?=[\s,:'’]|$)/,
  },
];

/**
 * The headings that keep one of those openings, and why. Named by page and text, never
 * by line number, so an exemption cannot drift onto another heading.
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

/** Every ATX heading of every documentation page, frontmatter and code blocks left out. */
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
function isClause({ text }: Heading): boolean {
  if (text.endsWith('?')) return false;
  return REFUSED.some((r) => r.opening.test(text));
}

describe('a section heading', () => {
  it('is really being read, on both sides of the site', () => {
    // A walk that found nothing would pass in silence. Floors, not counts.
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
    // An exemption that excuses nothing would excuse the next clause landing under it.
    const clauses = new Set(
      headings()
        .filter(isClause)
        .map((h) => `${h.where}  ${h.text}`),
    );
    expect([...EXEMPT].filter((key) => !clauses.has(key))).toEqual([]);
  });
});

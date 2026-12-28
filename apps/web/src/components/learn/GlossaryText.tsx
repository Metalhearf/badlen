import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HintText } from '../HoverCard';
import { yearFigureValues } from '../../lib/yearFigures';
import { useUiLocale } from '../../lib/useUiLocale';

/**
 * Inline glossary: financial terms met in the course text are underlined and
 * explained in a hover card, so a reader never has to leave the chapter to look
 * one up. Entries and their match forms come from the `learn` glossary, which is
 * also what the concept cards render as their vocabulary (`lexicon.ts`). That is
 * why the list stayed a list when the Glossary tab went: it is read here too, and
 * a term dropped from it would stop explaining itself mid-chapter.
 */
interface GlossaryEntry {
  term: string;
  def: string;
  /** Exact forms to look for in running text. Falls back to the term itself. */
  aliases?: string[];
}

export interface Matcher {
  regex: RegExp | null;
  byAlias: Map<string, GlossaryEntry>;
}

/** A span of `text` to turn into a hover card. */
export interface Hit {
  start: number;
  end: number;
  entry: GlossaryEntry;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Aliases of a term when none are declared: "TER / frais courants" gives both. */
function defaultAliases(term: string): string[] {
  return term
    .split('/')
    .map((part) => part.replace(/\([^)]*\)/g, '').trim())
    .filter((part) => part.length >= 4 || /^[A-Z]{2,5}$/.test(part));
}

function buildMatcher(entries: GlossaryEntry[]): Matcher {
  const byAlias = new Map<string, GlossaryEntry>();
  for (const e of entries) {
    for (const alias of e.aliases?.length ? e.aliases : defaultAliases(e.term)) {
      const key = alias.toLowerCase();
      if (key && !byAlias.has(key)) byAlias.set(key, e);
    }
  }
  const aliases = [...byAlias.keys()].sort((a, b) => b.length - a.length);
  if (!aliases.length) return { regex: null, byAlias };
  // Letter/digit boundaries rather than \b, so accents and apostrophes behave.
  const regex = new RegExp(
    `(?<![\\p{L}\\p{N}])(${aliases.map(escape).join('|')})(?![\\p{L}\\p{N}])`,
    'giu',
  );
  return { regex, byAlias };
}

export function useGlossaryMatcher(): Matcher {
  const { t } = useTranslation('learn');
  const lang = useUiLocale();
  const fig = useMemo(() => yearFigureValues(lang), [lang]);
  const list = t('glossary.list', { returnObjects: true, fig });
  const entries = Array.isArray(list) ? (list as GlossaryEntry[]) : [];
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the list comes from the locale bundle, so it changes only with the language
  return useMemo(() => buildMatcher(entries), [lang]);
}

/**
 * Decides, for a whole block of text, which occurrences get a hover card: the
 * first one per term, so a chapter is not peppered with dotted underlines. Pure
 * on purpose, and computed before rendering, since deciding while rendering
 * would depend on how many times React chooses to call a component.
 */
export function planBlock(texts: string[], matcher: Matcher): Hit[][] {
  const plan: Hit[][] = texts.map(() => []);
  if (!matcher.regex) return plan;
  const seen = new Set<string>();
  texts.forEach((text, i) => {
    if (!text) return;
    for (const m of text.matchAll(matcher.regex!)) {
      const entry = matcher.byAlias.get(m[0].toLowerCase());
      if (!entry || seen.has(entry.term)) continue;
      seen.add(entry.term);
      const start = m.index ?? 0;
      plan[i]!.push({ start, end: start + m[0].length, entry });
    }
  });
  return plan;
}

/** Renders `text`, wrapping the spans chosen by `planBlock` into hover cards. */
export function GlossaryText({ text, hits }: { text: string; hits?: Hit[] }) {
  if (!hits?.length) return <>{text}</>;
  const out: ReactNode[] = [];
  let last = 0;
  hits.forEach((h, i) => {
    if (h.start > last) out.push(text.slice(last, h.start));
    out.push(
      <HintText key={i} title={h.entry.term} text={h.entry.def}>
        {text.slice(h.start, h.end)}
      </HintText>,
    );
    last = h.end;
  });
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

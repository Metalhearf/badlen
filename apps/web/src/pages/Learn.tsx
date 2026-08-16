import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { foldForSearch } from '@badlen/shared';
import { signalAchievement } from '../lib/achievements';
import { Card, TabsBar } from '../components/ui';
import { IconChevronLeft, IconClose, IconSearch } from '../components/icons';
import { InvestmentPyramid } from '../components/advice/InvestmentPyramid';
import { CourseIndex, CourseChapterView } from '../components/learn/CourseView';
import { conceptBridge } from '../components/learn/bridges';
import { conceptCrossRefs, glossaryCrossRefs, termSlug } from '../components/learn/crossRefs';
import { conceptOfTermSlug, conceptVocabulary } from '../components/learn/lexicon';
import { CrossRefs } from '../components/learn/CrossRefs';
import { ToolBridge } from '../components/learn/ToolBridge';
// Registers the `learn` and `course` locale bundles this page reads.
import '../components/learn/bundles';

interface Concept {
  emoji: string;
  title: string;
  body: string;
}
interface Term {
  term: string;
  def: string;
}

// Learning space: one page, three tabs (Course, Concepts, Pyramid), URL-driven so
// each is deep-linkable. The course is the landing tab since it is the substance of
// the section. Reading a chapter (/apprendre/cours/:slug) drops the page title and
// the tab strip: the chapter carries its own compact bar, so the reader is not three
// levels deep in chrome.
//
// There were four. The Glossary tab held sixty definitions in alphabetical order, an
// order that only helps a reader who already knows the word, and it repeated on its
// own terms what the concept cards said as ideas. Its content moved under the cards
// (`components/learn/lexicon.ts`) and its address redirects, so nothing was lost but
// the tab.
export function Learn() {
  const { t } = useTranslation('learn');
  const { pathname } = useLocation();
  const { slug } = useParams();

  // The path segments stay French (they are bookmarked URLs); the view ids they
  // map to are English. Do not "fix" one side to match the other.
  const view = pathname.endsWith('/concepts')
    ? 'concepts'
    : pathname.endsWith('/pyramide')
      ? 'pyramid'
      : 'course';

  // Two of the discovery achievements: the pyramid and the concept cards are only
  // ever seen from here, and the API cannot know a tab was opened.
  useEffect(() => {
    if (slug) return;
    if (view === 'pyramid') signalAchievement('pyramid_visited');
    if (view === 'concepts') signalAchievement('concept_read');
  }, [view, slug]);

  if (slug) return <CourseChapterView />;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <TabsBar
        items={[
          { key: 'course', label: t('tabs.course'), to: '/apprendre', end: true },
          { key: 'concepts', label: t('tabs.concepts'), to: '/apprendre/concepts' },
          { key: 'pyramid', label: t('tabs.pyramid'), to: '/apprendre/pyramide' },
        ]}
      />

      {view === 'course' && <CourseIndex />}
      {view === 'concepts' && <ConceptsView />}
      {view === 'pyramid' && <PyramidView />}
    </div>
  );
}

/** A concept card and the state one search leaves it in. */
interface Shown {
  concept: Concept;
  /** Index in `concepts.list`, which is what the cross references and the lexicon key on. */
  index: number;
  /** The terms to render under the card: the ones the search matched, or all of them. */
  vocabulary: Term[];
  /** How many of them the search matched, zero when nothing was typed. */
  hits: number;
}

/**
 * The one page of the Learn area that is not the course: the ideas, and the words each
 * idea is made of, in the same place.
 *
 * The glossary used to be the tab next door, sixty definitions deep and sorted A to Z.
 * The alphabet answers "where is the word I already know" and nothing else, so a reader
 * who had just met "enveloppe fiscale" on a card had to guess which of PEA, PER, CTO,
 * assurance-vie or fonds euro to look up, one at a time, on another screen. Filing each
 * term under the idea it belongs to answers the question they actually had, and it costs
 * the reader who does know the word nothing, because the search is still here and now
 * reads the cards as well as the definitions.
 *
 * Collapsed by default, and that is what keeps the page a page: sixteen cards with their
 * vocabulary open is the four screens the glossary already was. Closed, the whole thing
 * fits in about a third of the height the glossary alone used to take on a phone, and a
 * search opens exactly the groups it found something in.
 */
function ConceptsView() {
  const { t, i18n } = useTranslation('learn');
  const lang = i18n.language;
  const list = t('concepts.list', { returnObjects: true }) as Concept[];
  const terms = t('glossary.list', { returnObjects: true }) as Term[];

  // The definitions, by the exact wording the lexicon files them under. One of the two
  // orders has to be looked up rather than walked: the locale list is sorted for its own
  // language, the lexicon is ordered by meaning, and it is the lexicon a card reads.
  const defOf = useMemo(() => new Map(terms.map((it) => [it.term, it.def])), [terms]);

  // A card can be named on the way in and the reader lands on the term inside it. The
  // query is `?terme=` and the value is a term slug, which is what it was when the
  // glossary owned the address: links already shared keep working, they just arrive here.
  const [params] = useSearchParams();
  const wanted = params.get('terme');
  const target = useRef<HTMLDivElement>(null);

  // Folded on both sides through the function the operation search uses, so "epargne"
  // finds "Épargne" and "assurance vie" finds "assurance-vie". Trimmed after the fold and
  // not before it, because the fold turns a separator into a space: a lone hyphen would
  // otherwise be a term that matches every card. No debounce: the whole thing is in memory
  // and the filter is a substring test over sixteen cards and sixty rows.
  const [query, setQuery] = useState('');
  const needle = foldForSearch(query).trim();

  // Matched on the definitions as well as on the cards, because a reader who could already
  // name the idea would not be searching for it: someone arriving with "impôt sur la
  // plus-value" has to reach the entries that explain it under other names.
  const shown = useMemo<Shown[]>(() => {
    const all = list.map((concept, index) => {
      const vocabulary = conceptVocabulary(index, lang).map((term) => ({
        term,
        def: defOf.get(term) ?? '',
      }));
      if (!needle) return { concept, index, vocabulary, hits: 0 };
      const matched = vocabulary.filter((v) =>
        foldForSearch(`${v.term}\n${v.def}`).includes(needle),
      );
      const idea = foldForSearch(`${concept.title}\n${concept.body}`).includes(needle);
      if (!idea && !matched.length) return null;
      // A card matched on its own words keeps its whole vocabulary, so the reader is not
      // shown an idea with its words hidden; a card matched only through a term shows that
      // term rather than the twelve around it.
      return {
        concept,
        index,
        vocabulary: matched.length ? matched : vocabulary,
        hits: matched.length,
      };
    });
    return all.filter((c): c is Shown => c !== null);
  }, [defOf, lang, list, needle]);

  const termHits = shown.reduce((n, c) => n + c.hits, 0);

  // Which groups are open. A card the search found a term in opens itself, and so does the
  // one a `?terme=` link names; anything the reader then clicks wins over both. The map is
  // emptied when the term changes, so a group closed during one search does not stay shut
  // through the next one and hide what was just found.
  const [toggled, setToggled] = useState<Record<number, boolean>>({});
  useEffect(() => setToggled({}), [needle]);

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    // Focused as well as scrolled: whoever is listening rather than looking is then read
    // the term they asked for instead of being dropped at the top of the page. The row is
    // not in the tab order, so this costs nothing to anyone else.
    el.focus();
  }, [wanted, list, needle]);

  return (
    <div className="flex flex-col gap-4">
      <Card className="animate-rise flex flex-col gap-3">
        <div className="relative">
          <IconSearch
            width={16}
            height={16}
            aria-hidden
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) setQuery('');
            }}
            aria-label={t('concepts.search.label')}
            placeholder={t('concepts.search.placeholder')}
            className="no-native-clear w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface py-2.5 pl-10 pr-10 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none pointer-coarse:min-h-11"
          />
          {query && (
            <button
              type="button"
              aria-label={t('concepts.search.clear')}
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <IconClose width={14} height={14} />
            </button>
          )}
        </div>
        {/* Only while something is typed. "16 of 16" said nothing and said it on every
            visit, and the count is only ever read against a filter. */}
        {needle !== '' && shown.length > 0 && (
          <p className="tnum text-xs text-ink-faint">
            {t('concepts.search.count', { count: shown.length, total: list.length })}
            {termHits > 0 ? ` ${t('concepts.search.terms', { count: termHits })}` : ''}
          </p>
        )}
      </Card>

      {shown.length === 0 ? (
        <Card className="animate-rise">
          {/* A filter that matches nothing says so, and says it with the words that were
              typed: a page answering an unknown term with a blank screen would read as
              broken rather than as empty. */}
          <p className="text-sm text-ink">{t('concepts.search.empty', { query: query.trim() })}</p>
          <p className="mt-1.5 text-sm text-ink-soft">{t('concepts.search.emptyHint')}</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-3 text-sm font-medium text-brand hover:underline"
          >
            {t('concepts.search.clear')}
          </button>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
          {shown.map((card) => (
            <ConceptCard
              key={card.concept.title}
              card={card}
              open={toggled[card.index] ?? (card.hits > 0 || card.index === wantedCard(wanted))}
              onToggle={(next) => setToggled((was) => ({ ...was, [card.index]: next }))}
              wanted={wanted}
              target={target}
            />
          ))}
        </div>
      )}
      <p className="text-xs text-ink-faint">{t('concepts.vocabulary.note')}</p>
      <p className="text-xs text-ink-faint">{t('concepts.note')}</p>
    </div>
  );
}

/** The card a `?terme=` link names, or nothing when it names no term this page holds. */
const wantedCard = (slug: string | null): number | undefined =>
  slug ? conceptOfTermSlug(slug) : undefined;

function ConceptCard({
  card,
  open,
  onToggle,
  wanted,
  target,
}: {
  card: Shown;
  open: boolean;
  onToggle: (next: boolean) => void;
  wanted: string | null;
  target: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation('learn');
  const { concept, index, vocabulary } = card;
  const region = `vocabulaire-${index}`;
  return (
    <Card className="animate-rise flex flex-col gap-2">
      <div className="flex items-center gap-2.5">
        <span className="text-xl leading-none">{concept.emoji}</span>
        <h2 className="font-display text-base tracking-tight">{concept.title}</h2>
      </div>
      <p className="text-sm text-ink-soft">{concept.body}</p>
      <CrossRefs refs={conceptCrossRefs(index)} />
      <ToolBridge bridge={conceptBridge(index)} />

      {/* Pinned to the bottom of the card so the disclosures of a row line up rather than
          each sitting under its own text, which is what the cross references used to do
          before there was something below them. */}
      <div className="mt-auto border-t border-line pt-2.5">
        <button
          type="button"
          onClick={() => onToggle(!open)}
          aria-expanded={open}
          aria-controls={region}
          className="flex w-full items-center gap-2 py-1 text-left text-sm text-ink-soft transition-colors hover:text-ink pointer-coarse:min-h-11"
        >
          <IconChevronLeft
            width={14}
            height={14}
            aria-hidden
            className={clsx('shrink-0 transition-transform', open ? 'rotate-90' : '-rotate-90')}
          />
          <span className="font-medium">{t('concepts.vocabulary.label')}</span>
          <span className="tnum ml-auto text-xs text-ink-faint">
            {t('concepts.vocabulary.count', { count: vocabulary.length })}
          </span>
        </button>
        {open && (
          <dl id={region} className="mt-2 flex flex-col gap-3">
            {vocabulary.map((it) => {
              const slug = termSlug(it.term);
              const named = slug === wanted;
              return (
                <div
                  key={it.term}
                  id={slug}
                  ref={named ? target : undefined}
                  tabIndex={named ? -1 : undefined}
                  className={clsx(
                    'scroll-mt-4',
                    named &&
                      'rounded-[var(--radius-sm)] bg-brand/[0.06] px-3 py-2 outline-2 outline-brand/40',
                  )}
                >
                  <dt className="text-sm font-medium text-ink">{it.term}</dt>
                  <dd className="mt-0.5 text-sm text-ink-soft">
                    {it.def}
                    <CrossRefs refs={glossaryCrossRefs(it.term)} className="mt-2.5" />
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </div>
    </Card>
  );
}

function PyramidView() {
  const { t } = useTranslation('learn');
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-soft">{t('pyramid.intro')}</p>
      <InvestmentPyramid />
    </div>
  );
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { foldForSearch } from '@badlen/shared';
import { signalAchievement } from '../lib/achievements';
import { Card, TabsBar } from '../components/ui';
import { IconClose, IconSearch } from '../components/icons';
import { InvestmentPyramid } from '../components/advice/InvestmentPyramid';
import { CourseIndex, CourseChapterView } from '../components/learn/CourseView';
import { conceptBridge } from '../components/learn/bridges';
import { conceptCrossRefs, glossaryCrossRefs, termSlug } from '../components/learn/crossRefs';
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

// Learning space: one page, four tabs (Course, Concepts, Glossary, Pyramid),
// URL-driven so each is deep-linkable. The course is the landing tab since it is
// the substance of the section. Reading a chapter (/apprendre/cours/:slug) drops
// the page title and the tab strip: the chapter carries its own compact bar, so
// the reader is not three levels deep in chrome.
export function Learn() {
  const { t } = useTranslation('learn');
  const { pathname } = useLocation();
  const { slug } = useParams();

  // The path segments stay French (they are bookmarked URLs); the view ids they
  // map to are English. Do not "fix" one side to match the other.
  const view = pathname.endsWith('/concepts')
    ? 'concepts'
    : pathname.endsWith('/glossaire')
      ? 'glossary'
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
          { key: 'glossary', label: t('tabs.glossary'), to: '/apprendre/glossaire' },
          { key: 'pyramid', label: t('tabs.pyramid'), to: '/apprendre/pyramide' },
        ]}
      />

      {view === 'course' && <CourseIndex />}
      {view === 'concepts' && <ConceptsView />}
      {view === 'glossary' && <GlossaryView />}
      {view === 'pyramid' && <PyramidView />}
    </div>
  );
}

function ConceptsView() {
  const { t } = useTranslation('learn');
  const list = t('concepts.list', { returnObjects: true }) as Concept[];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        {list.map((c, i) => (
          <Card key={c.title} className="animate-rise flex flex-col gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-xl leading-none">{c.emoji}</span>
              <h2 className="font-display text-base tracking-tight">{c.title}</h2>
            </div>
            <p className="text-sm text-ink-soft">{c.body}</p>
            {/* Pinned to the bottom of the card so the bridged cards of a row
                line up rather than each sitting under its own text. */}
            <CrossRefs refs={conceptCrossRefs(i)} className="mt-auto pt-3.5" />
            <ToolBridge
              bridge={conceptBridge(i)}
              className={conceptCrossRefs(i).length ? '' : 'mt-auto pt-3.5'}
            />
          </Card>
        ))}
      </div>
      <p className="text-xs text-ink-faint">{t('concepts.note')}</p>
    </div>
  );
}

/**
 * The initial a term is filed under, folded so that "Épargne" files under E, and `#`
 * for anything starting on a digit or a symbol.
 */
function initialOf(term: string): string {
  const first = foldForSearch(term).charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
}

function GlossaryView() {
  const { t } = useTranslation('learn');
  const list = t('glossary.list', { returnObjects: true }) as Term[];
  // A pointer at a list of sixty alphabetical entries is barely a pointer, so a term can
  // be named on the way in and the reader lands on it. `?terme=` rather than a hash so
  // the tab keeps its French path and one query does the naming.
  const [params] = useSearchParams();
  const wanted = params.get('terme');
  const target = useRef<HTMLDivElement>(null);

  // Sixty terms over four screens answered "what does this word mean" with a scroll, so
  // the question is asked here instead. Matched on the definition as well as on the term,
  // because a reader who could already name the term would not be looking it up: someone
  // arriving with "impôt sur la plus-value" has to reach the entries that explain it
  // under other names.
  //
  // Folded on both sides through the same function the operation search uses, so "epargne"
  // finds "Épargne" and nobody has to know where the accents fall. No debounce: the whole
  // list is in memory already and the filter is a substring test over sixty rows.
  const [query, setQuery] = useState('');
  const needle = foldForSearch(query.trim());
  const shown = useMemo(
    () =>
      needle ? list.filter((it) => foldForSearch(`${it.term}\n${it.def}`).includes(needle)) : list,
    [list, needle],
  );

  useEffect(() => {
    const el = target.current;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    // Focused as well as scrolled: whoever is listening rather than looking is then read
    // the term they asked for instead of being dropped at the top of the list. The row is
    // not in the tab order, so this costs nothing to anyone else.
    el.focus();
  }, [wanted, list]);

  // The letters the shown terms actually start on, in order.
  //
  // A search answers "what does this word mean"; it does not answer "what is in here",
  // and that second question is why the index is worth its row: it turns four screens of
  // undifferentiated rows into named sections a reader can aim at. Not an A-to-Z strip
  // with half of it greyed out either. It offers the letters this glossary has, and it
  // narrows with the search instead of sitting there contradicting it.
  const letters = useMemo(() => [...new Set(shown.map((it) => initialOf(it.term)))], [shown]);
  const jump = (letter: string) => {
    const heading = document.getElementById(`glossaire-lettre-${letter}`);
    heading?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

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
            aria-label={t('glossary.search.label')}
            placeholder={t('glossary.search.placeholder')}
            className="no-native-clear w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface py-2.5 pl-10 pr-10 text-sm text-ink placeholder:text-ink-faint focus:border-brand focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label={t('glossary.search.clear')}
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <IconClose width={14} height={14} />
            </button>
          )}
        </div>
        {shown.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
            <span className="mr-1 text-xs text-ink-faint">{t('glossary.letters.label')}</span>
            {letters.map((letter) => (
              <button
                key={letter}
                type="button"
                onClick={() => jump(letter)}
                className="min-w-6 rounded-[var(--radius-sm)] px-1.5 py-0.5 text-xs font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
              >
                {letter}
              </button>
            ))}
            <span className="tnum ml-auto text-xs text-ink-faint">
              {t('glossary.search.count', { shown: shown.length, total: list.length })}
            </span>
          </div>
        )}
      </Card>

      {shown.length === 0 ? (
        <Card className="animate-rise">
          {/* A filter that matches nothing says so, and says it with the words that were
              typed: a glossary answering an unknown term with a blank page would read as
              broken rather than as empty. */}
          <p className="text-sm text-ink">{t('glossary.search.empty', { query: query.trim() })}</p>
          <p className="mt-1.5 text-sm text-ink-soft">{t('glossary.search.emptyHint')}</p>
          <button
            type="button"
            onClick={() => setQuery('')}
            className="mt-3 text-sm font-medium text-brand hover:underline"
          >
            {t('glossary.search.clear')}
          </button>
        </Card>
      ) : (
        <Card className="animate-rise">
          <dl className="flex flex-col">
            {shown.map((it, i) => {
              const slug = termSlug(it.term);
              const named = slug === wanted;
              const letter = initialOf(it.term);
              // The heading goes on the first term of each letter, which is also what the
              // index above aims at. Written into the list rather than around it, so the
              // `dl` stays one flat list of pairs whatever the filter leaves standing.
              const opensLetter = i === 0 || initialOf(shown[i - 1]!.term) !== letter;
              return (
                <Fragment key={it.term}>
                  {opensLetter && (
                    <dt
                      id={`glossaire-lettre-${letter}`}
                      aria-hidden
                      className="scroll-mt-4 pt-4 text-xs font-medium uppercase tracking-wider text-ink-faint first:pt-0"
                    >
                      {letter}
                    </dt>
                  )}
                  <div
                    id={slug}
                    ref={named ? target : undefined}
                    tabIndex={named ? -1 : undefined}
                    className={clsx(
                      'border-b border-line py-3 last:border-0 last:pb-0 sm:grid sm:grid-cols-[220px_1fr] sm:gap-4',
                      named &&
                        'rounded-[var(--radius-sm)] bg-brand/[0.06] px-3 outline-2 outline-brand/40',
                    )}
                  >
                    <dt className="font-medium text-ink">{it.term}</dt>
                    <dd className="mt-0.5 text-sm text-ink-soft">
                      {it.def}
                      <CrossRefs refs={glossaryCrossRefs(it.term)} className="mt-2.5" />
                    </dd>
                  </div>
                </Fragment>
              );
            })}
          </dl>
        </Card>
      )}
      <p className="text-xs text-ink-faint">{t('glossary.note')}</p>
    </div>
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

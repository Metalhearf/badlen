import { useEffect, useRef } from 'react';
import { useLocation, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { signalAchievement } from '../lib/achievements';
import { Card, TabsBar } from '../components/ui';
import { InvestmentPyramid } from '../components/advice/InvestmentPyramid';
import { CourseIndex, CourseChapterView } from '../components/learn/CourseView';
import { conceptBridge } from '../components/learn/bridges';
import { conceptCrossRefs, glossaryCrossRefs, termSlug } from '../components/learn/crossRefs';
import { CrossRefs } from '../components/learn/CrossRefs';
import { MonteCarlo } from '../components/learn/MonteCarlo';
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

// Learning space: one page, five tabs (Course, Concepts, Glossary, Pyramid, Monte
// Carlo), URL-driven so each is deep-linkable. The course is the landing tab since
// it is the substance of the section. Reading a chapter (/apprendre/cours/:slug)
// drops the page title and the tab strip: the chapter carries its own compact bar,
// so the reader is not three levels deep in chrome.
export function Learn() {
  const { t } = useTranslation('learn');
  const { pathname } = useLocation();
  const { slug } = useParams();

  // The path segments stay French (they are bookmarked URLs); the view ids they
  // map to are English. "monte-carlo" is a proper noun and reads the same in both,
  // so it is the one segment where they coincide. Do not "fix" one side to match
  // the other.
  const view = pathname.endsWith('/concepts')
    ? 'concepts'
    : pathname.endsWith('/glossaire')
      ? 'glossary'
      : pathname.endsWith('/pyramide')
        ? 'pyramid'
        : pathname.endsWith('/monte-carlo')
          ? 'monteCarlo'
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
          { key: 'monteCarlo', label: t('tabs.monteCarlo'), to: '/apprendre/monte-carlo' },
        ]}
      />

      {view === 'course' && <CourseIndex />}
      {view === 'concepts' && <ConceptsView />}
      {view === 'glossary' && <GlossaryView />}
      {view === 'pyramid' && <PyramidView />}
      {view === 'monteCarlo' && <MonteCarlo />}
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

function GlossaryView() {
  const { t } = useTranslation('learn');
  const list = t('glossary.list', { returnObjects: true }) as Term[];
  // A pointer at a list of sixty alphabetical entries is barely a pointer, so a term can
  // be named on the way in and the reader lands on it. `?terme=` rather than a hash so
  // the tab keeps its French path and one query does the naming.
  const [params] = useSearchParams();
  const wanted = params.get('terme');
  const target = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = target.current;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    // Focused as well as scrolled: whoever is listening rather than looking is then read
    // the term they asked for instead of being dropped at the top of the list. The row is
    // not in the tab order, so this costs nothing to anyone else.
    el.focus();
  }, [wanted, list]);
  return (
    <div className="flex flex-col gap-4">
      <Card className="animate-rise">
        <dl className="flex flex-col">
          {list.map((it) => {
            const slug = termSlug(it.term);
            const named = slug === wanted;
            return (
              <div
                key={it.term}
                id={slug}
                ref={named ? target : undefined}
                tabIndex={named ? -1 : undefined}
                className={clsx(
                  'border-b border-line py-3 first:pt-0 last:border-0 last:pb-0 sm:grid sm:grid-cols-[220px_1fr] sm:gap-4',
                  named &&
                    'rounded-[var(--radius-sm)] bg-brand/[0.06] px-3 outline-2 outline-brand/40',
                )}
              >
                <dt className="font-medium text-ink">{it.term}</dt>
                <dd className="mt-0.5 text-sm text-ink-soft sm:mt-0">
                  {it.def}
                  <CrossRefs refs={glossaryCrossRefs(it.term)} className="mt-2.5" />
                </dd>
              </div>
            );
          })}
        </dl>
      </Card>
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

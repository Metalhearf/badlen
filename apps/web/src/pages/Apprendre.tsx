import { useLocation, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card, TabsBar } from '../components/ui';
import { InvestmentPyramid } from '../components/advice/InvestmentPyramid';
import { CourseIndex, CourseChapterView } from '../components/learn/CourseView';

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
// URL-driven so each is deep-linkable. Kept in one sidebar entry; the pyramid is
// a tab, not a top-level item. The course tab also renders one chapter at
// /apprendre/cours/:slug, with the tab bar still in place.
export function Apprendre() {
  const { t } = useTranslation('learn');
  const { pathname } = useLocation();
  const { slug } = useParams();
  const view = pathname.includes('/cours')
    ? 'cours'
    : pathname.endsWith('/glossaire')
      ? 'glossaire'
      : pathname.endsWith('/pyramide')
        ? 'pyramide'
        : 'concepts';

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('title')}</h2>
        <p className="mt-1 max-w-prose text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <TabsBar
        items={[
          { key: 'cours', label: t('tabs.cours'), to: '/apprendre/cours' },
          { key: 'concepts', label: t('tabs.concepts'), to: '/apprendre', end: true },
          { key: 'glossaire', label: t('tabs.glossaire'), to: '/apprendre/glossaire' },
          { key: 'pyramide', label: t('tabs.pyramide'), to: '/apprendre/pyramide' },
        ]}
      />

      {view === 'cours' && (slug ? <CourseChapterView /> : <CourseIndex />)}
      {view === 'concepts' && <ConceptsView />}
      {view === 'glossaire' && <GlossaireView />}
      {view === 'pyramide' && <PyramideView />}
    </div>
  );
}

function ConceptsView() {
  const { t } = useTranslation('learn');
  const list = t('concepts.list', { returnObjects: true }) as Concept[];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        {list.map((c) => (
          <Card key={c.title} className="animate-rise flex flex-col gap-2">
            <div className="flex items-center gap-2.5">
              <span className="text-xl leading-none">{c.emoji}</span>
              <h3 className="font-display text-base tracking-tight">{c.title}</h3>
            </div>
            <p className="text-sm text-ink-soft">{c.body}</p>
          </Card>
        ))}
      </div>
      <p className="max-w-prose text-xs text-ink-faint">{t('concepts.note')}</p>
    </div>
  );
}

function GlossaireView() {
  const { t } = useTranslation('learn');
  const list = t('glossaire.list', { returnObjects: true }) as Term[];
  return (
    <div className="flex flex-col gap-4">
      <Card className="animate-rise">
        <dl className="flex flex-col">
          {list.map((it) => (
            <div
              key={it.term}
              className="border-b border-line py-3 first:pt-0 last:border-0 last:pb-0 sm:grid sm:grid-cols-[220px_1fr] sm:gap-4"
            >
              <dt className="font-medium text-ink">{it.term}</dt>
              <dd className="mt-0.5 text-sm text-ink-soft sm:mt-0">{it.def}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <p className="max-w-prose text-xs text-ink-faint">{t('glossaire.note')}</p>
    </div>
  );
}

function PyramideView() {
  const { t } = useTranslation('learn');
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-sm text-ink-soft">{t('pyramide.intro')}</p>
      <div className="mx-auto w-full max-w-3xl">
        <InvestmentPyramid />
      </div>
    </div>
  );
}

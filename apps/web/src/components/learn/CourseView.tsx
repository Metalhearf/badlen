import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Card } from '../ui';
import { IconChevronLeft } from '../icons';
import i18n from '../../i18n';
import courseFr from '../../i18n/locales/fr/course.json';
import courseEn from '../../i18n/locales/en/course.json';

// The course text weighs ~300 kB per language, so it is excluded from the eager
// locale glob and registered here: it then ships with the lazily loaded Learn
// chunk instead of the initial bundle. Runs at module load, before any render.
if (!i18n.hasResourceBundle('fr', 'course')) {
  i18n.addResourceBundle('fr', 'course', courseFr);
  i18n.addResourceBundle('en', 'course', courseEn);
}

interface CourseItem {
  /** Opening clause of the sentence, emphasized. Optional: some points read
   *  better as plain prose, and uniform bold leads look mechanical. */
  lead?: string;
  body: string;
}
interface CourseSection {
  title: string;
  items: CourseItem[];
}
export interface CourseChapter {
  slug: string;
  emoji: string;
  title: string;
  subtitle: string;
  sections: CourseSection[];
  takeaway: string;
}

/** Chapters come from the `course` locale namespace, so FR/EN stay in sync. */
function useChapters(): CourseChapter[] {
  const { t } = useTranslation('course');
  const list = t('chapters', { returnObjects: true });
  return Array.isArray(list) ? (list as CourseChapter[]) : [];
}

const countItems = (c: CourseChapter) => c.sections.reduce((n, s) => n + s.items.length, 0);

/** Table of contents: one card per chapter, numbered, deep-linking to the reader. */
export function CourseIndex() {
  const { t } = useTranslation('course');
  const chapters = useChapters();
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-sm text-ink-soft">{t('intro')}</p>
      <div className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
        {chapters.map((c, i) => (
          <Link
            key={c.slug}
            to={`/apprendre/cours/${c.slug}`}
            className="group rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <Card className="animate-rise flex h-full flex-col gap-2 transition-colors group-hover:border-line-strong">
              <div className="flex items-baseline gap-2 font-mono text-xs tracking-wide text-ink-faint uppercase">
                <span>{t('chapterLabel', { n: i + 1 })}</span>
                <span aria-hidden>·</span>
                <span>{t('pointsLabel', { count: countItems(c) })}</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-xl leading-none">{c.emoji}</span>
                <h3 className="font-display text-base tracking-tight group-hover:text-brand">
                  {c.title}
                </h3>
              </div>
              <p className="text-sm text-ink-soft">{c.subtitle}</p>
            </Card>
          </Link>
        ))}
      </div>
      <p className="max-w-prose text-xs text-ink-faint">{t('note')}</p>
    </div>
  );
}

/** The reader for one chapter: numbered teaching points, then prev/next. */
export function CourseChapterView() {
  const { t } = useTranslation('course');
  const { slug } = useParams();
  const chapters = useChapters();
  const index = chapters.findIndex((c) => c.slug === slug);

  if (index < 0) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <p className="text-sm text-ink-soft">{t('missing')}</p>
        <Link to="/apprendre/cours" className="text-sm font-medium text-brand hover:underline">
          {t('back')}
        </Link>
      </Card>
    );
  }

  const chapter = chapters[index]!;
  const prev = chapters[index - 1];
  const next = chapters[index + 1];
  let n = 0;

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/apprendre/cours"
        className="inline-flex items-center gap-1 self-start text-sm text-ink-soft hover:text-ink"
      >
        <IconChevronLeft className="h-4 w-4" />
        {t('back')}
      </Link>

      <header className="flex flex-col gap-1.5">
        <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
          {t('chapterLabel', { n: index + 1 })}
        </span>
        <h3 className="flex items-center gap-2.5 font-display text-2xl tracking-tight">
          <span className="text-2xl leading-none">{chapter.emoji}</span>
          {chapter.title}
        </h3>
        <p className="max-w-prose text-sm text-ink-soft">{chapter.subtitle}</p>
      </header>

      <div className="flex flex-col gap-4">
        {chapter.sections.map((s) => (
          <Card key={s.title} className="animate-rise flex flex-col gap-3">
            <h4 className="font-display text-base tracking-tight text-brand">{s.title}</h4>
            <ol className="flex flex-col gap-3">
              {s.items.map((it) => {
                n += 1;
                return (
                  <li key={it.body} className="flex gap-3">
                    <span className="mt-0.5 w-6 shrink-0 text-right font-mono text-xs text-ink-faint">
                      {String(n).padStart(2, '0')}
                    </span>
                    <p className="max-w-prose text-sm text-ink-soft">
                      {it.lead ? <span className="font-medium text-ink">{it.lead} </span> : null}
                      {it.body}
                    </p>
                  </li>
                );
              })}
            </ol>
          </Card>
        ))}
      </div>

      <Card
        className="flex flex-col gap-1.5"
        // Tinted like a margin note so the summary reads apart from the lesson body.
      >
        <span className="font-mono text-xs tracking-wide text-ink-faint uppercase">
          {t('takeawayLabel')}
        </span>
        <p className="max-w-prose text-sm text-ink">{chapter.takeaway}</p>
      </Card>

      <nav className="flex items-stretch justify-between gap-3 max-sm:flex-col">
        {prev ? (
          <Link
            to={`/apprendre/cours/${prev.slug}`}
            className="flex-1 rounded-[var(--radius-sm)] border border-line px-4 py-3 text-sm hover:bg-surface-2"
          >
            <span className="block text-xs text-ink-faint">{t('prev')}</span>
            <span className="text-ink">{prev.title}</span>
          </Link>
        ) : (
          <span className="flex-1" />
        )}
        {next ? (
          <Link
            to={`/apprendre/cours/${next.slug}`}
            className="flex-1 rounded-[var(--radius-sm)] border border-line px-4 py-3 text-right text-sm hover:bg-surface-2"
          >
            <span className="block text-xs text-ink-faint">{t('next')}</span>
            <span className="text-ink">{next.title}</span>
          </Link>
        ) : (
          <span className="flex-1" />
        )}
      </nav>
    </div>
  );
}

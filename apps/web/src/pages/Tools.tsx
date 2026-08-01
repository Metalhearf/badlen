import { Suspense } from 'react';
import { NavLink, Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { TOOLS } from '../components/tools/registry';
import { CardSkeleton } from '../components/ui';
import { signalAchievement } from '../lib/achievements';

// Single simulators hub: a rail lists every calculator (vertical on desktop,
// a horizontal scroll on mobile) and the selected one renders beside it. The
// URL (/outils/:slug) still drives the selection, so deep links keep working.
export function Tools() {
  const { t } = useTranslation('tools');
  const { slug } = useParams();
  const tool = TOOLS.find((x) => x.slug === slug);
  if (!tool) return <Navigate to={`/outils/${TOOLS[0]!.slug}`} replace />;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
          {t('hub.title')}
        </p>
        <h1 className="mt-1 font-display text-3xl tracking-tight">{t(tool.titleKey)}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t(tool.descKey)}</p>
      </div>

      <div className="grid gap-6 md:grid-cols-[210px_1fr]">
        <nav
          role="tablist"
          className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible md:border-r md:border-line md:pr-2"
        >
          {TOOLS.map((x) => {
            const Icon = x.icon;
            return (
              <NavLink
                key={x.slug}
                to={`/outils/${x.slug}`}
                role="tab"
                className={({ isActive }) =>
                  clsx(
                    'flex shrink-0 items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                    isActive
                      ? 'bg-brand-soft text-brand'
                      : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                  )
                }
              >
                <Icon width={17} height={17} />
                {t(x.labelKey)}
              </NavLink>
            );
          })}
        </nav>

        {/* The simulators are loaded on demand, so the panel — and only the
          panel — waits here: the rail above stays on screen and switching tool
          never blanks the page.

          The tier-2 achievement is "use a simulator", and it is reported from
          here, on a control of the panel being touched, rather than on the page
          being rendered. Landing on /outils redirects to the first calculator, so
          arriving used to be enough to earn it — including by clicking the very
          nudge on the progression screen that says this is where to go and earn
          it. `onChange` covers a figure typed and a slider dragged, `onClick` the
          steppers beside each field, and neither fires from the rail above. */}
        <div
          className="min-w-0"
          onChange={() => signalAchievement('tool_used')}
          onClick={() => signalAchievement('tool_used')}
        >
          <Suspense fallback={<CardSkeleton lines={6} />}>{tool.render()}</Suspense>
        </div>
      </div>
    </div>
  );
}

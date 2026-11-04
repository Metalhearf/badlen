import { Suspense } from 'react';
import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TOOLS, TOOL_ALIASES, TOOL_FAMILIES } from '../components/tools/registry';
import { CardSkeleton, TabsRail } from '../components/ui';
import { BackTo, PhoneIndex, usePhone } from '../components/PhoneIndex';
import { signalAchievement } from '../lib/achievements';

// Single simulators hub: a rail lists every calculator beside the panel, and on a phone
// `/outils` lists them and each opens on its own screen. The URL (/outils/:slug) still drives the selection, so deep
// links keep working.
export function Tools() {
  const { t } = useTranslation('tools');
  const { slug } = useParams();
  const phone = usePhone();
  const tool = TOOLS.find((x) => x.slug === slug);
  // On a phone `/outils` is the list of simulators, each opening its own screen.
  if (!slug && phone)
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-display text-3xl tracking-tight">{t('hub.title')}</h1>
        <PhoneIndex
          label={t('hub.title')}
          rows={TOOLS.map(({ slug: s, labelKey, descKey, icon, family }) => ({
            key: s,
            to: `/outils/${s}`,
            label: t(labelKey),
            icon,
            group: t(TOOL_FAMILIES.find((f) => f.key === family)!.labelKey),
            summary: t(descKey),
          }))}
        />
      </div>
    );
  // An address that is no longer a calculator but used to be one goes to the calculator
  // that took it over (`TOOL_ALIASES`), and only an address that never named anything
  // falls back to the first entry of the rail.
  if (!tool) {
    const moved = slug != null ? TOOL_ALIASES[slug] : undefined;
    return <Navigate to={`/outils/${moved ?? TOOLS[0]!.slug}`} replace />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        {phone ? (
          <BackTo to="/outils" label={t('hub.title')} />
        ) : (
          <p className="text-xs font-medium uppercase tracking-wider text-ink-faint">
            {t('hub.title')}
          </p>
        )}
        <h1 className="mt-1 font-display text-3xl tracking-tight">{t(tool.titleKey)}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t(tool.descKey)}</p>
      </div>

      {/* The rail beside the panel, and above it on a phone: the app's own shape for
          a list of places with no room, rather than a second one written here. The
          rail this replaces scrolled sideways under `md` with no visible edge, and
          eleven calculators do not sit side by side on a phone: measured at 390 px, back
          when there were eight, it hid 904 px of itself and six of those eight
          entirely, so a reader opening the simulators saw a handful of tools and no
          sign the others existed.

          `min-w-0` on the panel because a simulator holds charts and wide figures,
          and a flex child that will not shrink pushes the page sideways. */}
      <div className="flex gap-6 max-sm:flex-col max-sm:gap-4">
        <TabsRail
          className="max-sm:hidden sm:border-r sm:border-line sm:pr-2"
          items={TOOLS.map(({ slug: s, labelKey, icon: Icon, family }, i) => ({
            key: s,
            // The family's name, written once, above the first calculator filed under
            // it. `TOOLS` is sorted by family, so the first of each is the one whose
            // predecessor is filed somewhere else - and the very first entry has no
            // predecessor at all.
            groupLabel:
              family === TOOLS[i - 1]?.family
                ? undefined
                : t(TOOL_FAMILIES.find((f) => f.key === family)!.labelKey),
            label: (
              <>
                <Icon width={17} height={17} className="shrink-0" />
                {t(labelKey)}
              </>
            ),
            to: `/outils/${s}`,
          }))}
        />

        {/* The simulators are loaded on demand, so the wait is the panel's alone:
          the rail keeps its place on screen and switching tool never blanks the
          page.

          The tier-2 achievement is "use a simulator", and it is reported from
          here, on a control of the panel being touched, rather than on the page
          being rendered. Landing on /outils redirects to the first calculator, so
          reporting it on the render earns it for arriving, the nudge on the
          progression screen that says this is where to go and earn it included.
          `onChange` covers a figure typed and a slider dragged, `onClick` the
          steppers beside each field, and neither fires from the rail, which is
          outside this element. */}
        <div
          role="tabpanel"
          aria-labelledby={`tab-${tool.slug}`}
          className="min-w-0 flex-1"
          onChange={() => signalAchievement('tool_used')}
          onClick={() => signalAchievement('tool_used')}
        >
          <Suspense fallback={<CardSkeleton lines={6} />}>{tool.render()}</Suspense>
        </div>
      </div>
    </div>
  );
}

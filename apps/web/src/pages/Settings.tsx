import { Navigate, NavLink, useLocation, useSearchParams } from 'react-router';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { windowLabelsLong } from '../lib/windows';
import { useAuth } from '../auth/AuthProvider';
import { TabsRail } from '../components/ui';
import { Dropdown } from '../components/Dropdown';
import { IconCaretUp } from '../components/icons';
import { ProfileCard } from './settings/ProfileCard';
import { PasswordCard } from './settings/PasswordCard';
import { DataCard } from './settings/DataCard';
import { DangerZoneCard } from './settings/DangerZone';
import { AccessTab } from './settings/AccessTab';
import { SyncsTab } from './settings/SyncsTab';
import { PreferencesCard } from './settings/PreferencesTab';
import { SecurityTab } from './settings/SecurityTab';
import { AboutCard } from './settings/AboutTab';
import { ProfileTab } from './settings/ProfileTab';
import { AdminTab } from './settings/AdminTab';
import { CategoriesTab } from './settings/CategoriesTab';
import { LetterCard } from './settings/LetterCard';
import { RelayCard } from './settings/RelayCard';

/**
 * Ten tabs in five groups, by what the reader comes to do, the groups in the order they come
 * to do it after the landing tab: who they are and whether the account is still theirs, what
 * feeds their figures, how the app files and looks, what becomes of their data, and this
 * instance.
 *
 * The word "Profile" is deliberately absent, as a tab name and as a section title: it
 * names two unrelated things at once, the investor questionnaire and the name/email card.
 *
 * "Syncs" holds every source that fills an account by itself together with the keys Badlen
 * reads them with; "Access" holds the keys a reader hands a script, which reach in from
 * outside. "Administration" sits above "About" so "About" stays last.
 *
 * Each one is a real route, `/reglages/<segment>`, and the segments stay French, being
 * user-visible URL. "You" is the landing tab, so its segment is empty. App.tsx mounts one
 * route per line below.
 */
const TABS = [
  { id: 'you', segment: '', group: 'account' },
  { id: 'security', segment: 'securite', group: 'account' },
  { id: 'syncs', segment: 'synchronisations', group: 'connections' },
  { id: 'access', segment: 'acces', group: 'connections' },
  { id: 'categories', segment: 'categories', group: 'preferences' },
  { id: 'appearance', segment: 'apparence', group: 'preferences' },
  { id: 'data', segment: 'donnees', group: 'data' },
  { id: 'handover', segment: 'transmission', group: 'data' },
  { id: 'administration', segment: 'administration', group: 'instance' },
  { id: 'about', segment: 'apropos', group: 'instance' },
] as const;

const href = (segment: string) => (segment ? `/reglages/${segment}` : '/reglages');

/**
 * Where a `?tab=` slug of an older layout lands.
 *
 * The five `Navigate` redirects in App.tsx cannot carry these: they match paths,
 * and this is a query on a path that still exists. So it is caught here instead,
 * on the way in, and only on /reglages itself, which is the only place ?tab= was
 * ever written. Those URL are in bookmarks, `?tab=administration` included.
 */
const MOVED: Record<string, string> = {
  profil: '/reglages',
  compte: '/reglages',
  // The keys had a tab of their own under ?tab=, were folded into "Security", and
  // now have one again. This entry has always pointed at wherever they live.
  cles: '/reglages/acces',
  preferences: '/reglages/apparence',
  securite: '/reglages/securite',
  apropos: '/reglages/apropos',
  administration: '/reglages/administration',
};

export function Settings() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const isAdmin = user?.role === 'admin';
  const tabs = TABS.filter((x) => x.id !== 'administration' || isAdmin);

  // The path segments stay French while the tab ids they map to are English. Do not
  // "fix" one side to match the other.
  const tab = TABS.find((x) => x.segment && pathname.endsWith(`/${x.segment}`))?.id ?? 'you';

  const legacy = tab === 'you' ? MOVED[params.get('tab') ?? ''] : undefined;
  if (legacy != null) return <Navigate to={legacy} replace />;

  // The admin route exists for everyone, since it is a path, so a reader without
  // the role is sent to the landing tab rather than shown a page with no content and
  // no tab to leave by. `user` is null for the instant before AuthProvider answers,
  // and redirecting then would bounce an admin off their own bookmark.
  if (tab === 'administration' && user != null && !isAdmin)
    return <Navigate to="/reglages" replace />;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      {/* The rail beside the content; on a phone, one line naming the section that opens
          the same list. `min-w-0` on the panel because a grid of API keys and a table of
          users are both wider than they look, and a flex child that will not shrink
          pushes the page sideways. */}
      <div className="flex gap-6 max-sm:flex-col max-sm:gap-4">
        <TabsRail
          className="max-sm:hidden"
          items={tabs.map(({ id, segment, group }, i) => ({
            key: id,
            label: t(`tabs.${id}`),
            groupLabel: tabs[i - 1]?.group !== group ? t(`groups.${group}`) : undefined,
            to: href(segment),
            // Every other tab hangs off /reglages, so the landing one only counts as
            // selected when the path is exactly it.
            end: segment === '',
          }))}
        />
        <SectionPicker tabs={tabs} current={tab} />

        <div
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          className="flex min-w-0 flex-1 flex-col gap-4"
        >
          {tab === 'you' && (
            <>
              <ProfileCard />
              <ProfileTab />
            </>
          )}
          {tab === 'appearance' && <PreferencesCard windowLabels={windowLabelsLong()} />}
          {tab === 'categories' && <CategoriesTab />}
          {tab === 'security' && (
            <>
              <PasswordCard />
              <SecurityTab />
            </>
          )}
          {tab === 'syncs' && <SyncsTab />}
          {tab === 'access' && <AccessTab />}
          {tab === 'data' && (
            <>
              <DataCard />
              <DangerZoneCard />
            </>
          )}
          {tab === 'handover' && (
            <>
              <LetterCard />
              <RelayCard />
            </>
          )}
          {tab === 'about' && <AboutCard />}
          {tab === 'administration' && isAdmin && <AdminTab />}
        </div>
      </div>
    </div>
  );
}

/** Below `sm`: the current section on one line, opening the grouped list; a choice closes it. */
function SectionPicker({
  tabs,
  current,
}: {
  tabs: readonly (typeof TABS)[number][];
  current: string;
}) {
  const { t } = useTranslation('settings');
  const here = tabs.find((x) => x.id === current) ?? tabs[0]!;
  const groups = [...new Set(tabs.map((x) => x.group))];
  return (
    <div className="sm:hidden">
      <Dropdown
        panelClassName="absolute inset-x-0 top-full mt-1.5 max-h-[70vh] overflow-y-auto overscroll-contain"
        buttonClassName={(open) =>
          clsx(
            'flex w-full items-center justify-between gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-left shadow-[inset_0_0_0_1px_var(--line)] pointer-coarse:min-h-11',
            open ? 'bg-surface-2' : 'bg-surface',
          )
        }
        label={(open) => (
          <>
            <span className="min-w-0">
              <span className="sr-only">{t('sectionPicker')} </span>
              <span className="block text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t(`groups.${here.group}`)}
              </span>
              <span className="block truncate font-medium text-ink">{t(`tabs.${here.id}`)}</span>
            </span>
            <IconCaretUp
              width={16}
              height={16}
              aria-hidden
              className={clsx('shrink-0 text-ink-soft transition-transform', !open && 'rotate-180')}
            />
          </>
        )}
      >
        {(close) =>
          groups.map((group) => (
            <div key={group} className="py-1">
              <p className="px-3 pt-2 pb-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
                {t(`groups.${group}`)}
              </p>
              {tabs
                .filter((x) => x.group === group)
                .map((x) => (
                  <NavLink
                    key={x.id}
                    to={href(x.segment)}
                    end={x.segment === ''}
                    onClick={close}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center rounded-[var(--radius-sm)] px-3 py-2 text-sm pointer-coarse:min-h-11',
                        isActive
                          ? 'bg-surface-2 font-medium text-ink'
                          : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                      )
                    }
                  >
                    {t(`tabs.${x.id}`)}
                  </NavLink>
                ))}
            </div>
          ))
        }
      </Dropdown>
    </div>
  );
}

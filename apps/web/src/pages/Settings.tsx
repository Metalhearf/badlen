import { Navigate, useLocation, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { windowLabelsLong } from '../lib/windows';
import { useAuth } from '../auth/AuthProvider';
import { TabsRail } from '../components/ui';
import {
  ProfileCard,
  PasswordCard,
  DataCard,
  ProgressResetCard,
  FinancialWipeCard,
  DangerZoneCard,
} from './settings/AccountTab';
import { AccessTab } from './settings/AccessTab';
import { PreferencesCard } from './settings/PreferencesTab';
import { SecurityTab } from './settings/SecurityTab';
import { AboutCard } from './settings/AboutTab';
import { ProfileTab } from './settings/ProfileTab';
import { AdminTab } from './settings/AdminTab';
import { CategoriesTab } from './settings/CategoriesTab';

/**
 * Eight tabs, one subject each, so a reader looking for something has one place to
 * look rather than a guess between two.
 *
 * The word "Profile" is deliberately absent, as a tab name and as a section title:
 * it used to mean two unrelated things at once, the investor questionnaire on its
 * own tab and the name/email card inside "Account". Grouping by subject is what
 * resolves that, so nothing here may reintroduce it under another heading.
 *
 * What moved, and why: the name and email join the questionnaire under "You", since
 * both answer "who am I"; the password joins the second factor and the sessions
 * under "Security", which is the one question "is this account still mine"; the
 * backup, the progress reset, the erasure and the deletion gather
 * under "Data", with the backup at the top of them, because exporting before
 * destroying is the sequence and reading down the tab is what makes it obvious. The
 * four are in order of what they cost: nothing, the course progress, every figure, the
 * account itself. Both destructive cards also offer the backup inside their own
 * confirmation, where the offer is adjacent to the gesture rather than to the tab.
 *
 * "Categories" is the newest, and arrived by the same rule: the tree of categories
 * and the rules that file operations into it are how the reader asks the app to sort
 * their money, which is a setting they choose and not a figure it computes. They were
 * two thirds of a `/categories` page whose remaining third, the spending donut, is
 * analysis and went to the synthesis instead. The page is gone; App.tsx redirects it.
 *
 * "Access" is the newest, and left "Security" for the same rule that built the rest
 * of this list. It holds every key that crosses the edge of the instance: the
 * programmatic keys a script or an assistant presents to come in, and the three
 * provider keys this instance presents to go out. They are credentials, which is
 * what kept them under "Security" for a while, but a reader does not arrive looking
 * for a credential; they arrive looking for the key they handed a script, and
 * finding it meant scrolling past a password and a second factor every time. The
 * word is French, singular, and names the question the tab answers rather than the
 * objects on it: what may reach your figures, and how far in. "API" and "tokens"
 * were the other candidates and are neither French nor a subject.
 *
 * "About" keeps a tab of its own as a still-open question rather than a settled
 * placement, so it stays one entry to move elsewhere later. "Administration" stays
 * inside the settings for the reason recorded in AppLayout.tsx; the account menu
 * entry is only a shortcut to it.
 *
 * Each one is a real route, `/reglages/<segment>`, the way the learning space
 * already does it with /apprendre/concepts and its siblings, rather than a ?tab=
 * query the page reads back into state. The segments stay French: they are
 * user-visible URL. "You" is the landing tab, so it is /reglages itself and its
 * segment is empty. App.tsx mounts one route per line below; adding a tab means
 * adding both.
 */
const TABS = [
  { id: 'you', segment: '' },
  { id: 'appearance', segment: 'apparence' },
  // Beside "Appearance" because both answer the same question, how the app should
  // behave for this reader, one about what it looks like and one about how it files.
  { id: 'categories', segment: 'categories' },
  { id: 'security', segment: 'securite' },
  // Beside "Security" because the two share a border: one is who may become you,
  // the other is what may act for you once it holds a key.
  { id: 'access', segment: 'acces' },
  { id: 'data', segment: 'donnees' },
  { id: 'about', segment: 'apropos' },
  { id: 'administration', segment: 'administration' },
] as const;

const href = (segment: string) => (segment ? `/reglages/${segment}` : '/reglages');

/**
 * Where a ?tab= slug of the seven-tab layout lands now.
 *
 * The five `Navigate` redirects in App.tsx cannot carry these: they match paths,
 * and this is a query on a path that still exists. So it is caught here instead,
 * on the way in, and only on /reglages itself, which is the only place ?tab= was
 * ever written. Those URL are in bookmarks and one of them, ?tab=administration,
 * was the account menu's own link until this change.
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

  // The admin route exists for everyone now that it is a path, so a reader without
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

      {/* The rail beside the content, and above it on a phone. `min-w-0` on the
          panel because a grid of API keys and a table of users are both wider than
          they look, and a flex child that will not shrink pushes the page sideways. */}
      <div className="flex gap-6 max-sm:flex-col max-sm:gap-4">
        <TabsRail
          items={tabs.map(({ id, segment }) => ({
            key: id,
            label: t(`tabs.${id}`),
            to: href(segment),
            // Every other tab hangs off /reglages, so the landing one only counts as
            // selected when the path is exactly it.
            end: segment === '',
          }))}
        />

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
          {tab === 'access' && <AccessTab />}
          {tab === 'data' && (
            <>
              <DataCard />
              <ProgressResetCard />
              <FinancialWipeCard />
              <DangerZoneCard />
            </>
          )}
          {tab === 'about' && <AboutCard />}
          {tab === 'administration' && isAdmin && <AdminTab />}
        </div>
      </div>
    </div>
  );
}

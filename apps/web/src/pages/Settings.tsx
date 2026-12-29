import { Navigate, useLocation, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { windowLabelsLong } from '../lib/windows';
import { useAuth } from '../auth/AuthProvider';
import { TabsRail } from '../components/ui';
import { BackTo, PhoneIndex, usePhone } from '../components/PhoneIndex';
import { useBankSync } from '../components/BankSync';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import {
  IconDatabase,
  IconHeartHandshake,
  IconInfo,
  IconBell,
  IconKeyRound,
  IconPalette,
  IconRefresh,
  IconShieldCheck,
  IconTags,
  IconUserRound,
  IconWrench,
} from '../components/icons';
import { ProfileCard } from './settings/ProfileCard';
import { PasswordCard } from './settings/PasswordCard';
import { DataCard } from './settings/DataCard';
import { DangerZoneCard } from './settings/DangerZone';
import { AccessTab } from './settings/AccessTab';
import { NotificationsTab } from './settings/NotificationsTab';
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
 * Eleven tabs in five groups, by what the reader comes to do, the groups in the order they come
 * to do it after the landing tab: who they are and whether the account is still theirs, what
 * feeds their figures, how the app files and looks, what becomes of their data, and this
 * instance.
 *
 * The word "Profile" is deliberately absent, as a tab name and as a section title: it
 * names two unrelated things at once, the investor questionnaire and the name/email card.
 *
 * "Syncs" holds every source that fills an account by itself together with the keys Badlen
 * reads them with; "Access" holds the keys a reader hands a script, which reach in from
 * outside; "Notifications" is where Badlen reaches out to the reader. "Administration" sits above "About" so "About" stays last.
 *
 * Each one is a real route, `/reglages/<segment>`, and the segments stay French, being
 * user-visible URL. "You" is the landing tab, so its segment is empty. App.tsx mounts one
 * route per line below.
 */
const TABS = [
  { id: 'you', segment: '', group: 'account', icon: IconUserRound },
  { id: 'security', segment: 'securite', group: 'account', icon: IconShieldCheck },
  { id: 'syncs', segment: 'synchronisations', group: 'connections', icon: IconRefresh },
  { id: 'access', segment: 'acces', group: 'connections', icon: IconKeyRound },
  { id: 'notifications', segment: 'notifications', group: 'connections', icon: IconBell },
  { id: 'categories', segment: 'categories', group: 'preferences', icon: IconTags },
  { id: 'appearance', segment: 'apparence', group: 'preferences', icon: IconPalette },
  { id: 'data', segment: 'donnees', group: 'data', icon: IconDatabase },
  { id: 'handover', segment: 'transmission', group: 'data', icon: IconHeartHandshake },
  { id: 'administration', segment: 'administration', group: 'instance', icon: IconWrench },
  { id: 'about', segment: 'apropos', group: 'instance', icon: IconInfo },
] as const;

/**
 * On a phone `/reglages` is the index, so "You" needs an address of its own there. A wider
 * screen shows "You" at `/reglages` itself and sends this one back to it.
 */
const YOU_ON_PHONE = '/reglages/vous';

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

  const phone = usePhone();
  // The path segments stay French while the tab ids they map to are English. Do not
  // "fix" one side to match the other.
  const tab = TABS.find((x) => x.segment && pathname.endsWith(`/${x.segment}`))?.id ?? 'you';
  const index = phone && pathname.replace(/\/$/, '') === '/reglages';
  if (!phone && pathname === YOU_ON_PHONE) return <Navigate to="/reglages" replace />;

  const legacy = tab === 'you' ? MOVED[params.get('tab') ?? ''] : undefined;
  if (legacy != null) return <Navigate to={legacy} replace />;

  // The admin route exists for everyone, since it is a path, so a reader without
  // the role is sent to the landing tab rather than shown a page with no content and
  // no tab to leave by. `user` is null for the instant before AuthProvider answers,
  // and redirecting then would bounce an admin off their own bookmark.
  if (tab === 'administration' && user != null && !isAdmin)
    return <Navigate to="/reglages" replace />;

  // A phone gets a list, then a screen per section with the way back at its top.
  if (index)
    return (
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
        </div>
        <SettingsIndex tabs={tabs} />
      </div>
    );

  return (
    <div className="flex flex-col gap-6">
      {phone ? (
        <div className="flex flex-col gap-1">
          <BackTo to="/reglages" label={t('title')} />
          <h1 className="font-display text-3xl tracking-tight">{t(`tabs.${tab}`)}</h1>
        </div>
      ) : (
        <div>
          <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
        </div>
      )}

      {/* The rail beside the content, and no rail on a phone, where the index is the way
          between sections. `min-w-0` on the panel because a grid of API keys and a table
          of users are both wider than they look, and a flex child that will not shrink
          pushes the page sideways. */}
      <div className="flex gap-6">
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

        <div
          role="tabpanel"
          aria-labelledby={`tab-${tab}`}
          className="flex min-w-0 max-w-4xl flex-1 flex-col gap-4"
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
          {tab === 'notifications' && <NotificationsTab />}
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

/** What each section holds right now, where one line says it. */
function SettingsIndex({ tabs }: { tabs: readonly (typeof TABS)[number][] }) {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const bank = useBankSync().data;
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  const { data: keys } = useQuery({
    queryKey: qk.apiKeys(),
    queryFn: () => api.get<unknown[]>('/api-keys'),
  });
  const banks = bank?.accounts.filter((a) => a.linked).length ?? 0;
  const wallets = accounts?.filter((a) => a.chain && !a.archived).length ?? 0;
  const summary: Partial<Record<(typeof TABS)[number]['id'], string>> = {
    you: user?.email,
    syncs:
      banks || wallets
        ? [
            banks && t('summary.banks', { count: banks }),
            wallets && t('summary.wallets', { count: wallets }),
          ]
            .filter(Boolean)
            .join(' · ')
        : t('summary.noSync'),
    access: keys && t('summary.keys', { count: keys.length }),
  };
  return (
    <PhoneIndex
      label={t('title')}
      rows={tabs.map(({ id, segment, group, icon }) => ({
        key: id,
        to: id === 'you' ? YOU_ON_PHONE : href(segment),
        label: t(`tabs.${id}`),
        icon,
        group: t(`groups.${group}`),
        summary: summary[id],
      }))}
    />
  );
}

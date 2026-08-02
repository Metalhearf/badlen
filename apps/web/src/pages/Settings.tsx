import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { windowLabelsLong } from '../lib/windows';
import { useAuth } from '../auth/AuthProvider';
import { TabsBar } from '../components/ui';
import {
  ProfileCard,
  PasswordCard,
  DataCard,
  ProgressResetCard,
  DangerZoneCard,
} from './settings/AccountTab';
import { CredentialsTab } from './settings/AccessKeysTab';
import { PreferencesCard } from './settings/PreferencesTab';
import { SecurityTab } from './settings/SecurityTab';
import { AboutCard } from './settings/AboutTab';
import { ProfileTab } from './settings/ProfileTab';
import { AdminTab } from './settings/AdminTab';

/**
 * Six tabs, one subject each, so a reader looking for something has one place to
 * look rather than a guess between two.
 *
 * The word "Profile" is deliberately absent, as a tab name and as a section title:
 * it used to mean two unrelated things at once, the investor questionnaire on its
 * own tab and the name/email card inside "Account". Grouping by subject is what
 * resolves that, so nothing here may reintroduce it under another heading.
 *
 * What moved, and why: the name and email join the questionnaire under "You", since
 * both answer "who am I"; the password joins the second factor and the sessions
 * under "Security", where the provider secrets and API keys also belong, being
 * credentials; the backup, the progress reset and the deletion gather under "Data",
 * with the backup immediately above the deletion, because exporting before deleting
 * is the sequence and adjacency is what makes it obvious.
 *
 * "About" keeps a tab of its own as a still-open question rather than a settled
 * placement, so it stays one entry to move elsewhere later. "Administration" stays
 * inside the settings for the reason recorded in AppLayout.tsx; the account menu
 * entry is only a shortcut to it.
 */
const TABS = [
  { id: 'you', slug: 'vous' },
  { id: 'appearance', slug: 'apparence' },
  { id: 'security', slug: 'securite' },
  { id: 'data', slug: 'donnees' },
  { id: 'about', slug: 'apropos' },
  { id: 'administration', slug: 'administration' },
] as const;

/**
 * Where the ?tab= slugs of the seven-tab layout land now. They are user-visible URL
 * that sit in bookmarks and in the account menu, so every one of them still opens
 * something, and it opens the tab their content moved to.
 */
const MOVED: Record<string, (typeof TABS)[number]['id']> = {
  profil: 'you',
  compte: 'you',
  cles: 'security',
  preferences: 'appearance',
};

export function Settings() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const tabs = TABS.filter((x) => x.id !== 'administration' || isAdmin);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<string>('you');

  // Deep link, e.g. /reglages?tab=administration from the user menu.
  useEffect(() => {
    const slug = params.get('tab');
    if (!slug) return;
    const match = TABS.find((x) => x.slug === slug);
    if (match) setTab(match.id);
    else if (MOVED[slug]) setTab(MOVED[slug]);
  }, [params]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <TabsBar
        items={tabs.map(({ id }) => ({ key: id, label: t(`tabs.${id}`) }))}
        active={tab}
        onSelect={setTab}
      />

      {tab === 'you' && (
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <ProfileTab />
        </div>
      )}
      {tab === 'appearance' && <PreferencesCard windowLabels={windowLabelsLong()} />}
      {tab === 'security' && (
        <div className="flex flex-col gap-4">
          <PasswordCard />
          <SecurityTab />
          <CredentialsTab />
        </div>
      )}
      {tab === 'data' && (
        <div className="flex flex-col gap-4">
          <DataCard />
          <ProgressResetCard />
          <DangerZoneCard />
        </div>
      )}
      {tab === 'about' && <AboutCard />}
      {tab === 'administration' && isAdmin && <AdminTab />}
    </div>
  );
}

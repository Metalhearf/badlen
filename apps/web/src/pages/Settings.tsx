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
 * Tabs carry an English `id` and the French `slug` that appears in ?tab=. The
 * slugs are user-visible URL (bookmarked, linked from the user menu), so they
 * stay French on purpose: do not "fix" a slug to match its id.
 */
const TABS = [
  { id: 'profile', slug: 'profil' },
  { id: 'account', slug: 'compte' },
  { id: 'keys', slug: 'cles' },
  { id: 'preferences', slug: 'preferences' },
  { id: 'security', slug: 'securite' },
  { id: 'about', slug: 'apropos' },
  { id: 'administration', slug: 'administration' },
] as const;

export function Settings() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const tabs = TABS.filter((x) => x.id !== 'administration' || isAdmin);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<string>('profile');

  // Deep link, e.g. /reglages?tab=administration from the user menu.
  useEffect(() => {
    const slug = params.get('tab');
    const match = TABS.find((x) => x.slug === slug);
    if (match) setTab(match.id);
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

      {tab === 'profile' && <ProfileTab />}
      {tab === 'account' && (
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <PasswordCard />
          <DataCard />
          <ProgressResetCard />
          <DangerZoneCard />
        </div>
      )}
      {tab === 'keys' && <CredentialsTab />}
      {tab === 'preferences' && <PreferencesCard windowLabels={windowLabelsLong()} />}
      {tab === 'security' && <SecurityTab />}
      {tab === 'about' && <AboutCard />}
      {tab === 'administration' && isAdmin && <AdminTab />}
    </div>
  );
}

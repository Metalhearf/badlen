import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
} from './reglages/AccountTab';
import { CredentialsTab } from './reglages/AccessKeysTab';
import { PreferencesCard } from './reglages/PreferencesTab';
import { SecurityTab } from './reglages/SecurityTab';
import { AboutCard } from './reglages/AboutTab';
import { ProfilTab } from './reglages/ProfilTab';
import { AdminTab } from './reglages/AdminTab';

const TABS = ['profil', 'compte', 'cles', 'preferences', 'securite', 'apropos'] as const;

export function Reglages() {
  const { t } = useTranslation('settings');
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const tabs: string[] = isAdmin ? [...TABS, 'administration'] : [...TABS];
  const [params] = useSearchParams();
  const [tab, setTab] = useState<string>('profil');

  // Deep link, e.g. /reglages?tab=administration from the user menu.
  useEffect(() => {
    const p = params.get('tab');
    if (p && [...TABS, 'administration'].includes(p)) setTab(p);
  }, [params]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <TabsBar
        items={tabs.map((key) => ({ key, label: t(`tabs.${key}`) }))}
        active={tab}
        onSelect={setTab}
      />

      {tab === 'profil' && <ProfilTab />}
      {tab === 'compte' && (
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <PasswordCard />
          <DataCard />
          <ProgressResetCard />
          <DangerZoneCard />
        </div>
      )}
      {tab === 'cles' && <CredentialsTab />}
      {tab === 'preferences' && <PreferencesCard windowLabels={windowLabelsLong()} />}
      {tab === 'securite' && <SecurityTab />}
      {tab === 'apropos' && <AboutCard />}
      {tab === 'administration' && isAdmin && <AdminTab />}
    </div>
  );
}

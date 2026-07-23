import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WINDOW_LABELS_LONG } from '../lib/windows';
import { Chip } from '../components/ui';
import { ProfileCard, PasswordCard, DataCard, DangerZoneCard } from './reglages/AccountTab';
import { CredentialsTab } from './reglages/AccessKeysTab';
import { PreferencesCard } from './reglages/PreferencesTab';
import { SecurityTab } from './reglages/SecurityTab';
import { AboutCard } from './reglages/AboutTab';
import { ProfilTab } from './reglages/ProfilTab';

const TABS = ['profil', 'compte', 'cles', 'preferences', 'securite', 'apropos'] as const;
type Tab = (typeof TABS)[number];

export function Reglages() {
  const { t } = useTranslation('settings');
  const [tab, setTab] = useState<Tab>('profil');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('subtitle')}</p>
      </div>

      <div className="flex flex-wrap gap-1 self-start rounded-full border border-line bg-surface p-1">
        {TABS.map((key) => (
          <Chip key={key} active={key === tab} onClick={() => setTab(key)}>
            {t(`tabs.${key}`)}
          </Chip>
        ))}
      </div>

      {tab === 'profil' && <ProfilTab />}
      {tab === 'compte' && (
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <PasswordCard />
          <DataCard />
          <DangerZoneCard />
        </div>
      )}
      {tab === 'cles' && <CredentialsTab />}
      {tab === 'preferences' && <PreferencesCard windowLabels={WINDOW_LABELS_LONG} />}
      {tab === 'securite' && <SecurityTab />}
      {tab === 'apropos' && <AboutCard />}
    </div>
  );
}

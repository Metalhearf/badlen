import { useState } from 'react';
import { WINDOW_LABELS_LONG } from '../lib/windows';
import { Chip } from '../components/ui';
import { ProfileCard, PasswordCard, DataCard } from './reglages/AccountTab';
import { CredentialsTab } from './reglages/AccessKeysTab';
import { PreferencesCard } from './reglages/PreferencesTab';
import { SecurityTab } from './reglages/SecurityTab';
import { AboutCard } from './reglages/AboutTab';

const TABS = [
  { key: 'compte', label: 'Compte' },
  { key: 'cles', label: 'Accès & clés' },
  { key: 'preferences', label: 'Préférences' },
  { key: 'securite', label: 'Sécurité' },
  { key: 'apropos', label: 'À propos' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function Reglages() {
  const [tab, setTab] = useState<Tab>('compte');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Réglages</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Votre compte, vos clés d'accès et vos préférences. Les clés sont chiffrées (AES-256-GCM)
          et ne quittent jamais votre serveur.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 self-start rounded-full border border-line bg-surface p-1">
        {TABS.map((t) => (
          <Chip key={t.key} active={t.key === tab} onClick={() => setTab(t.key)}>
            {t.label}
          </Chip>
        ))}
      </div>

      {tab === 'compte' && (
        <div className="flex flex-col gap-4">
          <ProfileCard />
          <PasswordCard />
          <DataCard />
        </div>
      )}
      {tab === 'cles' && <CredentialsTab />}
      {tab === 'preferences' && <PreferencesCard windowLabels={WINDOW_LABELS_LONG} />}
      {tab === 'securite' && <SecurityTab />}
      {tab === 'apropos' && <AboutCard />}
    </div>
  );
}

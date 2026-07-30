import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TabsBar } from '../components/ui';
import { AccountsManager } from '../components/AccountsManager';
import { PositionsView } from './Positions';

// Wealth hub: Accounts and Positions are two tabs of one page, switched by the
// URL (/patrimoine and /patrimoine/positions, French on purpose: bookmarked), so
// a single sidebar entry covers both views of the same wealth.
export function Wealth() {
  const { t } = useTranslation('wealth');
  const location = useLocation();
  const positions = location.pathname.endsWith('/positions');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('wealth.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('wealth.subtitle')}</p>
      </div>

      <TabsBar
        items={[
          { key: 'accounts', label: t('wealth.tabAccounts'), to: '/patrimoine', end: true },
          { key: 'positions', label: t('wealth.tabPositions'), to: '/patrimoine/positions' },
        ]}
      />

      {positions ? <PositionsView /> : <AccountsManager />}
    </div>
  );
}

import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AccountsManager } from '../components/AccountsManager';
import { PositionsView } from './Positions';

// Wealth hub content. Accounts and Positions are now separate sidebar entries
// (no in-page tabs); the view is still derived from the URL so both routes work.
export function Patrimoine() {
  const { t } = useTranslation('wealth');
  const location = useLocation();
  const positions = location.pathname.endsWith('/positions');

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">
          {positions ? t('patrimoine.tabPositions') : t('patrimoine.tabAccounts')}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">{t('patrimoine.subtitle')}</p>
      </div>

      {positions ? <PositionsView /> : <AccountsManager />}
    </div>
  );
}

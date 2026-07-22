import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Chip } from '../components/ui';
import { AccountsManager } from '../components/AccountsManager';
import { PositionsView } from './Positions';

// Patrimoine is the wealth hub: a pill tab bar switches between the accounts
// manager (add, edit, archive, sync) and the by-security positions view. The
// active tab is derived from the URL so /positions keeps working as a route.
export function Patrimoine() {
  const { t } = useTranslation('wealth');
  const location = useLocation();
  const navigate = useNavigate();
  const active = location.pathname.endsWith('/positions') ? 'positions' : 'comptes';

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('patrimoine.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('patrimoine.subtitle')}</p>
      </div>

      <div className="flex flex-wrap gap-1 self-start rounded-full border border-line bg-surface p-1">
        <Chip active={active === 'comptes'} onClick={() => navigate('/patrimoine')}>
          {t('patrimoine.tabAccounts')}
        </Chip>
        <Chip active={active === 'positions'} onClick={() => navigate('/patrimoine/positions')}>
          {t('patrimoine.tabPositions')}
        </Chip>
      </div>

      {active === 'positions' ? <PositionsView /> : <AccountsManager />}
    </div>
  );
}

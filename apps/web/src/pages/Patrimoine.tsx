import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { AccountsManager } from '../components/AccountsManager';
import { PositionsView } from './Positions';

// Wealth hub: Accounts and Positions are two tabs of one page, switched by the
// URL (/patrimoine and /patrimoine/positions), so a single sidebar entry covers
// both views of the same wealth.
export function Patrimoine() {
  const { t } = useTranslation('wealth');
  const location = useLocation();
  const positions = location.pathname.endsWith('/positions');

  const tabs = [
    { to: '/patrimoine', label: t('patrimoine.tabAccounts'), end: true },
    { to: '/patrimoine/positions', label: t('patrimoine.tabPositions'), end: false },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">{t('patrimoine.title')}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t('patrimoine.subtitle')}</p>
      </div>

      <div className="flex gap-1 border-b border-line">
        {tabs.map((tb) => (
          <NavLink
            key={tb.to}
            to={tb.to}
            end={tb.end}
            className={({ isActive }) =>
              clsx(
                '-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'border-brand text-ink'
                  : 'border-transparent text-ink-soft hover:text-ink',
              )
            }
          >
            {tb.label}
          </NavLink>
        ))}
      </div>

      {positions ? <PositionsView /> : <AccountsManager />}
    </div>
  );
}

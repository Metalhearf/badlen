import { NavLink, Outlet } from 'react-router-dom';
import { clsx } from 'clsx';
import { useAuth } from '../auth/AuthProvider';
import { useTheme } from '../theme/ThemeProvider';
import {
  IconDashboard,
  IconWallet,
  IconList,
  IconPie,
  IconAward,
  IconSettings,
  IconSun,
  IconMoon,
} from './icons';

const NAV = [
  { to: '/', label: 'Tableau de bord', icon: IconDashboard, end: true },
  { to: '/comptes', label: 'Comptes', icon: IconWallet, end: false },
  { to: '/transactions', label: 'Transactions', icon: IconList, end: false },
  { to: '/categories', label: 'Catégories', icon: IconPie, end: false },
  { to: '/realisations', label: 'Réalisations', icon: IconAward, end: false },
  { to: '/reglages', label: 'Réglages', icon: IconSettings, end: false },
];

export function AppLayout() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();

  return (
    <div className="grid min-h-screen grid-cols-[260px_1fr] max-md:grid-cols-1">
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-line bg-surface px-4 py-6 md:flex">
        <div className="flex items-baseline gap-2 px-2">
          <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
          <span className="h-1.5 w-1.5 rounded-full bg-brand" />
        </div>
        <p className="mb-8 px-2 text-xs text-ink-faint">Patrimoine</p>

        <nav className="flex flex-1 flex-col gap-0.5">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                clsx(
                  'flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-sm transition-colors',
                  isActive
                    ? 'bg-brand-soft font-medium text-brand'
                    : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                )
              }
            >
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
          <div className="min-w-0 px-2">
            <p className="truncate text-sm font-medium">{user?.username}</p>
            <button onClick={logout} className="text-xs text-ink-faint hover:text-negative">
              Se déconnecter
            </button>
          </div>
          <button
            onClick={toggle}
            aria-label="Changer de thème"
            className="rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            {theme === 'dark' ? <IconSun /> : <IconMoon />}
          </button>
        </div>
      </aside>

      <main className="bg-grain min-w-0">
        <div className="mx-auto max-w-6xl px-6 py-8 max-md:px-4">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

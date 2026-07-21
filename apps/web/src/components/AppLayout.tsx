import { useEffect, useState, type ComponentType } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { clsx } from 'clsx';
import { TOOLS } from './tools/registry';
import { useAuth } from '../auth/AuthProvider';
import { useTheme } from '../theme/ThemeProvider';
import {
  IconDashboard,
  IconWallet,
  IconList,
  IconPie,
  IconAward,
  IconLayers,
  IconTool,
  IconSettings,
  IconChevronLeft,
  IconSun,
  IconMoon,
} from './icons';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  end?: boolean;
  children?: { to: string; label: string }[];
}

const NAV: NavItem[] = [
  { to: '/', label: 'Tableau de bord', icon: IconDashboard, end: true },
  { to: '/patrimoine', label: 'Patrimoine', icon: IconLayers },
  { to: '/comptes', label: 'Comptes', icon: IconWallet },
  { to: '/transactions', label: 'Transactions', icon: IconList },
  { to: '/categories', label: 'Catégories', icon: IconPie },
  { to: '/realisations', label: 'Réalisations', icon: IconAward },
  {
    to: '/outils',
    label: 'Outils',
    icon: IconTool,
    children: TOOLS.map((t) => ({ to: `/outils/${t.slug}`, label: t.label })),
  },
];

export function AppLayout() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem('badlen-sidebar') === 'collapsed',
  );
  useEffect(() => {
    localStorage.setItem('badlen-sidebar', collapsed ? 'collapsed' : 'expanded');
  }, [collapsed]);

  return (
    <div className="flex min-h-screen">
      <aside
        className={clsx(
          'group sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-surface py-6 transition-[width] duration-200 md:flex',
          collapsed ? 'w-[72px] px-2' : 'w-[248px] px-4',
        )}
      >
        {/* Collapse toggle — hidden until the sidebar is hovered */}
        <button
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Déplier le menu' : 'Replier le menu'}
          className="absolute -right-3 top-8 z-10 grid h-6 w-6 place-items-center rounded-full border border-line-strong bg-surface text-ink-soft opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
        >
          <IconChevronLeft
            width={14}
            height={14}
            className={clsx('transition-transform', collapsed && 'rotate-180')}
          />
        </button>

        <div className={clsx('flex items-baseline gap-2 px-2', collapsed && 'justify-center px-0')}>
          {collapsed ? (
            <span className="font-display text-2xl font-semibold text-brand">S</span>
          ) : (
            <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
          )}
        </div>
        {!collapsed && (
          <p className="mb-8 px-2 text-xs text-ink-faint">Gestionnaire de patrimoine</p>
        )}

        <nav className={clsx('flex flex-1 flex-col gap-0.5', collapsed && 'mt-8')}>
          {NAV.map(({ to, label, icon: Icon, end, children }) => {
            const sectionActive = location.pathname === to || location.pathname.startsWith(`${to}/`);
            return (
              <div key={to}>
                <NavLink
                  to={to}
                  end={end}
                  title={collapsed ? label : undefined}
                  className={({ isActive }) =>
                    clsx(
                      'flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-sm transition-colors',
                      collapsed && 'justify-center px-0',
                      isActive
                        ? 'bg-brand-soft font-medium text-brand'
                        : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                    )
                  }
                >
                  <Icon />
                  {!collapsed && <span className="flex-1">{label}</span>}
                  {!collapsed && children && (
                    <IconChevronLeft
                      width={14}
                      height={14}
                      className={clsx('transition-transform', sectionActive ? '-rotate-90' : '')}
                    />
                  )}
                </NavLink>
                {!collapsed && children && sectionActive && (
                  <div className="mt-0.5 mb-1 ml-5 flex flex-col gap-0.5 border-l border-line pl-3">
                    {children.map((c) => (
                      <NavLink
                        key={c.to}
                        to={c.to}
                        className={({ isActive }) =>
                          clsx(
                            'rounded-[var(--radius-sm)] px-3 py-1.5 text-sm transition-colors',
                            isActive
                              ? 'font-medium text-brand'
                              : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                          )
                        }
                      >
                        {c.label}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div
          className={clsx(
            'mt-4 flex items-center border-t border-line pt-4',
            collapsed ? 'justify-center' : 'justify-between',
          )}
        >
          {!collapsed && (
            <div className="min-w-0 px-2">
              <p className="truncate text-sm font-medium">{user?.username}</p>
              <button onClick={logout} className="text-xs text-ink-faint hover:text-negative">
                Se déconnecter
              </button>
            </div>
          )}
          <div className={clsx('flex gap-1', collapsed && 'flex-col')}>
            <NavLink
              to="/reglages"
              aria-label="Réglages"
              title="Réglages"
              className={({ isActive }) =>
                clsx(
                  'rounded-[var(--radius-sm)] p-2 transition-colors',
                  isActive
                    ? 'bg-brand-soft text-brand'
                    : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                )
              }
            >
              <IconSettings />
            </NavLink>
            <button
              onClick={toggle}
              aria-label="Changer de thème"
              className="rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {theme === 'dark' ? <IconSun /> : <IconMoon />}
            </button>
          </div>
        </div>
      </aside>

      <main className="bg-grain min-w-0 flex-1">
        <div className="mx-auto max-w-6xl px-6 py-8 max-md:px-4">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

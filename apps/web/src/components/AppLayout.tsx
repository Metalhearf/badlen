import { Suspense, useEffect, useState, type ComponentType } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { useAuth } from '../auth/AuthProvider';
import { useTheme } from '../theme/ThemeProvider';
import { usePrivacy } from '../lib/privacy';
import { usePersistentState } from '../lib/usePersistentState';
import { usePreference } from '../lib/preferences';
import { Skeleton, CardSkeleton } from './ui';
import { RouteErrorBoundary } from './ErrorBoundary';
import {
  IconDashboard,
  IconList,
  IconPie,
  IconBudget,
  IconAward,
  IconLayers,
  IconCoins,
  IconTrend,
  IconFlag,
  IconTarget,
  IconHome,
  IconPercent,
  IconCalculator,
  IconBook,
  IconInfo,
  IconPlus,
  IconSettings,
  IconChevronLeft,
  IconCaretUp,
  IconLogout,
  IconSun,
  IconMoon,
  IconMenu,
  IconClose,
} from './icons';
import { signalAchievement } from '../lib/achievements';
import { ProgressBlock } from './progress/ProgressBlock';
import { AchievementToasts } from './progress/AchievementToasts';

interface NavEntry {
  to: string;
  labelKey?: string; // i18n key for fixed nav entries
  label?: string; // literal label (tools, from the registry)
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  end?: boolean;
}
interface NavSection {
  titleKey?: string; // section header label; omit for a headerless (divided) group
  items: NavEntry[];
  collapsible?: boolean; // section header toggles its items open/closed
  defaultCollapsed?: boolean; // start folded (only meaningful when collapsible)
  separator?: boolean; // draw a divider above the section (sets it apart, e.g. tools/learning vs data)
}

const SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.section.current',
    items: [
      { to: '/', labelKey: 'nav.dashboard', icon: IconDashboard, end: true },
      { to: '/conseils', labelKey: 'nav.advice', icon: IconTarget },
      // "What am I aiming at" belongs beside "where do I stand" rather than under
      // wealth: a goal is not something the reader owns, it is what they are putting
      // what they own toward.
      { to: '/objectifs', labelKey: 'nav.goals', icon: IconFlag },
    ],
  },
  // Exactly the things the reader owns, and nothing else: an entry belongs here
  // when it answers "what do I have", and in ANALYSE below when it answers "what
  // is it doing" or "what does it cost me". That rule is why Frais moved down —
  // a fee is not something you own — and it is the question to ask of the next
  // entry somebody adds.
  {
    titleKey: 'nav.section.wealth',
    collapsible: true,
    items: [
      { to: '/comptes', labelKey: 'nav.accounts', icon: IconLayers },
      { to: '/positions', labelKey: 'nav.positions', icon: IconCoins },
      { to: '/immobilier', labelKey: 'nav.realEstate', icon: IconHome },
    ],
  },
  {
    titleKey: 'nav.section.daily',
    collapsible: true,
    items: [
      { to: '/transactions', labelKey: 'nav.transactions', icon: IconList },
      { to: '/categories', labelKey: 'nav.categories', icon: IconPie },
      { to: '/budget', labelKey: 'nav.budget', icon: IconBudget },
    ],
  },
  {
    titleKey: 'nav.section.analysis',
    collapsible: true,
    items: [
      { to: '/evolution', labelKey: 'nav.evolution', icon: IconTrend },
      { to: '/performance', labelKey: 'nav.performance', icon: IconAward },
      { to: '/frais', labelKey: 'nav.fees', icon: IconPercent },
      { to: '/projections', labelKey: 'nav.projections', icon: IconFlag },
    ],
  },
  // Set apart from the user's own data (divider, no header): tools and learning,
  // not their figures. Progression is not listed here: the progress block at the
  // top of the sidebar is the way in.
  {
    separator: true,
    items: [
      { to: '/apprendre', labelKey: 'nav.learn', icon: IconBook },
      { to: '/outils', labelKey: 'nav.tools', icon: IconCalculator },
    ],
  },
];

/** Demo marker, as a chip right-aligned in the account button, just left of the
 * caret: one word is enough, and it sits on the account it describes, in the
 * same spot on desktop and in the mobile drawer. Explained by a native `title`
 * rather than the app's hover card, because the chip lives inside the account
 * button and must not add a second focusable target inside it. */
function DemoBadge() {
  const { t } = useTranslation();
  return (
    <span
      title={`${t('demo.badgeTitle')} · ${t('demo.badgeSub')}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold tracking-wide uppercase"
      style={{
        background: 'color-mix(in srgb, var(--c-cash) 15%, transparent)',
        // Ink rather than the accent itself. `--c-*` are the chart colours, mid
        // luminance and never tuned to carry text: the accent on a 15% wash of itself
        // clears 4.5:1 in 7 of 23 palettes, ink in 22. The wash stays, so the badge
        // still reads as blue; only the letters stop being the accent.
        color: 'var(--ink)',
      }}
    >
      <IconInfo width={10} height={10} style={{ flexShrink: 0 }} />
      {t('demo.chip')}
    </span>
  );
}

/**
 * The one thing the app is for, as the one filled control in the shell.
 *
 * It used to be a row in the account menu, styled like every navigation entry and
 * sitting just above the theme toggle: nothing about it said "main action", because
 * it had no attribute of one. It is not a place to go, so it does not belong in the
 * list of places; it sits above that list, on its own, in the brand fill the app
 * keeps for primary buttons (`Button variant="primary"`, same `bg-brand`/`text-paper`
 * pairing, so it inherits whatever every palette already validates for that pair).
 *
 * Collapsed, it keeps the fill and drops to the icon with the label as its `title`,
 * like every other entry in the narrow sidebar. The mobile drawer renders it
 * expanded, as it does the rest of the shell.
 */
function AddAction({
  collapsed = false,
  onNavigate,
  className,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const label = t('nav.add');
  return (
    <NavLink
      to="/ajouter"
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      className={clsx(
        'flex items-center gap-2.5 rounded-[var(--radius-sm)] bg-brand font-medium text-paper transition-all duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:brightness-95',
        collapsed ? 'justify-center p-2' : 'px-3 py-2.5 text-sm',
        className,
      )}
    >
      <IconPlus width={18} height={18} className="shrink-0" />
      {!collapsed && <span className="min-w-0 truncate">{label}</span>}
    </NavLink>
  );
}

/**
 * The navigation list, shared by the desktop sidebar and the mobile drawer.
 * `collapsed` is only ever true on desktop; the drawer always renders expanded.
 * `onNavigate` lets the drawer close itself when a link is tapped.
 *
 * Each prop therefore comes from exactly one of the two call sites, and neither
 * site passes both: the aside passes `collapsed` off the `sidebarCollapsed`
 * preference and no `onNavigate`, since a desktop link has no drawer to close;
 * the drawer passes `onNavigate` and no `collapsed`, so the default `false` is
 * what makes "always expanded" true rather than anything inside this function.
 */
function NavList({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  // Per-section open/closed state, persisted. Only affects the expanded sidebar.
  const [open, setOpen] = usePersistentState<Record<string, boolean>>('badlen:nav:sections', {});
  // Nothing here unlocks: achievements nudge, they never hide an entry.
  const itemActive = (to: string, end?: boolean) =>
    to === '/'
      ? pathname === '/'
      : end
        ? pathname === to
        : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <nav
      className={clsx(
        'scrollbar-none flex min-h-0 flex-1 flex-col overflow-y-auto',
        collapsed ? 'mt-6 gap-2' : 'gap-4',
      )}
    >
      {SECTIONS.map((section) => {
        const hasActive = section.items.some((it) => itemActive(it.to, it.end));
        // Collapsible only when the sidebar is expanded. A section holding the
        // active route is always shown so the current page never hides.
        const foldable = Boolean(section.collapsible) && !collapsed && Boolean(section.titleKey);
        const key = section.titleKey ?? section.items[0]!.to;
        const isOpen =
          !foldable ||
          hasActive ||
          (section.titleKey ? (open[section.titleKey] ?? !section.defaultCollapsed) : true);
        return (
          <div key={key} className="flex flex-col gap-0.5">
            {section.separator && !collapsed && <div className="mx-3 mb-3 h-px bg-line" />}
            {collapsed ? (
              <div className="mx-auto my-1 h-px w-6 bg-line" />
            ) : !section.titleKey ? null : foldable ? (
              <button
                type="button"
                onClick={() => setOpen((p) => ({ ...p, [section.titleKey!]: !isOpen }))}
                className="flex items-center gap-1 px-3 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint hover:text-ink-soft"
              >
                {t(section.titleKey)}
                <IconCaretUp
                  width={12}
                  height={12}
                  className={clsx('transition-transform', !isOpen && 'rotate-180')}
                />
              </button>
            ) : (
              <span className="px-3 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint">
                {t(section.titleKey)}
              </span>
            )}
            {isOpen &&
              section.items.map(({ to, labelKey, label, icon: Icon, end }) => {
                const text = labelKey ? t(labelKey) : (label ?? '');
                return (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    onClick={onNavigate}
                    title={collapsed ? text : undefined}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors',
                        collapsed && 'justify-center px-0',
                        isActive
                          ? 'bg-brand-soft font-medium text-brand'
                          : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                      )
                    }
                  >
                    <Icon />
                    {!collapsed && <span className="flex-1">{text}</span>}
                  </NavLink>
                );
              })}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The account footer (avatar + username → settings / theme / sign out),
 * shared by the desktop sidebar and the mobile drawer.
 */
function UserMenu({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { hidden: amountsHidden, toggle: togglePrivacy } = usePrivacy();
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="relative mt-4 border-t border-line pt-4">
      <div className={clsx('flex items-center gap-1', collapsed && 'flex-col')}>
        <button
          onClick={() => setMenuOpen((v) => !v)}
          title={collapsed ? user?.username : undefined}
          className={clsx(
            'group flex items-center gap-2 rounded-[var(--radius-sm)] py-1.5 text-left transition-colors hover:bg-surface-2',
            collapsed ? 'justify-center px-1.5' : 'min-w-0 flex-1 px-2',
            menuOpen && 'bg-surface-2',
          )}
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
            {(user?.username ?? '?').charAt(0).toUpperCase()}
          </span>
          {!collapsed && (
            <>
              {/* The name gives way (ellipsis) rather than the chip, and the
                  spacer pushes the chip and the caret to the right whatever the
                  name's length. The chip sits just left of the caret, so the caret
                  stays the button's outermost affordance; neither of them shrinks,
                  so a long name ellipsises instead of squashing the caret. */}
              <span className="min-w-0 truncate text-sm font-medium">{user?.username}</span>
              <span className="flex-1" />
              {user?.isDemo && <DemoBadge />}
              <IconCaretUp
                width={14}
                height={14}
                className={clsx(
                  'shrink-0 text-ink-faint transition-transform group-hover:text-ink',
                  !menuOpen && 'rotate-180',
                )}
              />
            </>
          )}
        </button>
      </div>

      {menuOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setMenuOpen(false)} />
          <div className="absolute bottom-[calc(100%-0.5rem)] left-0 z-20 mb-1 w-56 overflow-hidden rounded-card border border-line bg-surface p-1 shadow-[var(--shadow-card)]">
            {user?.email && (
              <p className="truncate px-3 py-1.5 text-xs text-ink-faint">{user.email}</p>
            )}
            <button
              onClick={() => {
                toggle();
              }}
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              {theme === 'dark' ? (
                <IconSun width={16} height={16} />
              ) : (
                <IconMoon width={16} height={16} />
              )}
              {theme === 'dark' ? t('menu.themeLight') : t('menu.themeDark')}
            </button>
            <button
              onClick={() => {
                // Trying privacy mode is one of the tier-2 achievements: only the
                // browser knows it happened. Either direction counts, and not just
                // the switching-on: the setting is remembered across devices, so
                // whoever already had amounts masked before this criterion existed
                // would otherwise have to turn it off and on again to earn a step
                // they have plainly already taken.
                signalAchievement('privacy_tried');
                togglePrivacy();
              }}
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              <svg
                width={16}
                height={16}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                {amountsHidden ? (
                  <>
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                ) : (
                  <>
                    <path d="M9.9 4.24A9 9 0 0 1 12 4c6.5 0 10 8 10 8a18 18 0 0 1-2.16 3.19M6.6 6.6A18 18 0 0 0 2 12s3.5 7 10 7a9 9 0 0 0 3.4-.66" />
                    <path d="m2 2 20 20" />
                  </>
                )}
              </svg>
              {amountsHidden ? t('menu.showAmounts') : t('menu.hideAmounts')}
            </button>
            <div className="my-1 border-t border-line" />
            {/* Below the divider, with Settings rather than with Add: this link goes to
                `/reglages/administration`, so it is a Settings tab and belongs beside
                the entry that opens the others. Admins only. */}
            {user?.role === 'admin' && (
              <NavLink
                to="/reglages/administration"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigate?.();
                }}
                className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
              >
                <svg
                  width={16}
                  height={16}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
                </svg>
                {t('menu.admin')}
              </NavLink>
            )}
            <NavLink
              to="/reglages"
              onClick={() => {
                setMenuOpen(false);
                onNavigate?.();
              }}
              className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              <IconSettings width={16} height={16} /> {t('menu.settings')}
            </NavLink>
            <button
              onClick={() => {
                setMenuOpen(false);
                void logout();
              }}
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-negative hover:bg-negative/10"
            >
              <IconLogout width={16} height={16} /> {t('menu.logout')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function AppLayout() {
  const location = useLocation();
  const { t } = useTranslation();
  // Follows the account, seeded from the same `badlen-sidebar` key it always used so the
  // sidebar opens in the state it was left in, on the very first paint.
  const [collapsed, setCollapsed] = usePreference('sidebarCollapsed', false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);
  // Prevent the page behind the drawer from scrolling while it is open.
  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [drawerOpen]);

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar, hidden below md, unchanged at >= md */}
      <aside
        className={clsx(
          // z-30 so the user-menu popover (and collapse toggle) paint above the main
          // content, which is a later flex sibling and would otherwise cover them.
          'group sticky top-0 z-30 hidden h-screen shrink-0 flex-col border-r border-line bg-surface py-6 transition-[width] duration-200 md:flex',
          collapsed ? 'w-[72px] px-2' : 'w-[248px] px-4',
        )}
      >
        {/* Collapse toggle, hidden until the sidebar is hovered */}
        <button
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? t('menu.expand') : t('menu.collapse')}
          className="absolute -right-3 top-8 z-10 grid h-6 w-6 place-items-center rounded-full border border-line-strong bg-surface text-ink-soft opacity-0 transition-opacity hover:text-ink group-hover:opacity-100"
        >
          <IconChevronLeft
            width={14}
            height={14}
            className={clsx('transition-transform', collapsed && 'rotate-180')}
          />
        </button>

        <div className={clsx('flex items-center gap-2 px-2', collapsed && 'justify-center px-0')}>
          <Link to="/" aria-label="Badlen" className="inline-block">
            {collapsed ? (
              <span className="font-display text-2xl font-semibold text-brand">B</span>
            ) : (
              <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
            )}
          </Link>
        </div>
        {!collapsed && <p className="px-2 text-xs text-ink-faint">{t('app.tagline')}</p>}
        <ProgressBlock collapsed={collapsed} className={collapsed ? 'mt-4' : 'mx-2 mt-4'} />
        <AddAction collapsed={collapsed} className={collapsed ? 'mt-3' : 'mx-2 mt-3'} />
        {!collapsed && <div className="mb-6" />}

        <NavList collapsed={collapsed} />
        <UserMenu collapsed={collapsed} />
      </aside>

      {/* Mobile slide-in drawer, same nav + user menu, below md only */}
      <div
        className={clsx('md:hidden', drawerOpen ? 'pointer-events-auto' : 'pointer-events-none')}
        aria-hidden={!drawerOpen}
      >
        {/* Backdrop */}
        <div
          onClick={() => setDrawerOpen(false)}
          className={clsx(
            'fixed inset-0 z-40 bg-ink/40 transition-opacity duration-200',
            drawerOpen ? 'opacity-100' : 'opacity-0',
          )}
        />
        {/* Panel */}
        <aside
          className={clsx(
            'fixed inset-y-0 left-0 z-50 flex w-[80%] max-w-[300px] flex-col border-r border-line bg-surface px-4 py-6 shadow-[var(--shadow-card)] transition-transform duration-200',
            drawerOpen ? 'translate-x-0' : '-translate-x-full',
          )}
        >
          <div className="mb-4 flex items-center justify-between gap-2">
            <Link
              to="/"
              aria-label="Badlen"
              onClick={() => setDrawerOpen(false)}
              className="flex items-baseline gap-2"
            >
              <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
              <span className="h-1.5 w-1.5 rounded-full bg-brand" />
            </Link>
            <button
              onClick={() => setDrawerOpen(false)}
              aria-label={t('menu.closeMenu')}
              className="rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              <IconClose width={20} height={20} />
            </button>
          </div>
          <ProgressBlock onNavigate={() => setDrawerOpen(false)} />
          <AddAction onNavigate={() => setDrawerOpen(false)} className="mb-6 mt-3" />
          <NavList onNavigate={() => setDrawerOpen(false)} />
          <UserMenu onNavigate={() => setDrawerOpen(false)} />
        </aside>
      </div>

      <main className="bg-grain min-w-0 flex-1">
        {/* Mobile top app bar, below md only */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface px-3 py-3 md:hidden">
          {/* Hamburger on the left, where the drawer slides in from. */}
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label={t('menu.openMenu')}
            className="-ml-1 rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            <IconMenu width={22} height={22} />
          </button>
          <Link
            to="/"
            aria-label="Badlen"
            className="font-display text-xl font-semibold tracking-tight"
          >
            Badlen
          </Link>
        </header>

        <div className="px-6 py-8 max-md:px-4">
          <RouteErrorBoundary>
            <Suspense
              fallback={
                <div className="mx-auto flex max-w-5xl flex-col gap-6">
                  <div>
                    <Skeleton className="h-7 w-48" />
                    <Skeleton className="mt-2 h-3 w-72" />
                  </div>
                  <div className="grid grid-cols-3 gap-4 max-md:grid-cols-1">
                    <CardSkeleton />
                    <CardSkeleton />
                    <CardSkeleton />
                  </div>
                  <CardSkeleton lines={6} />
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </div>
      </main>

      {/* Unlock announcements, above everything and out of the layout flow. */}
      <AchievementToasts />
    </div>
  );
}

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { useAuth } from '../auth/AuthProvider';
import { useTheme } from '../theme/ThemeProvider';
import { usePrivacyToggle } from './PrivacyToggle';
import { usePersistentState } from '../lib/usePersistentState';
import { useScrollFade } from '../lib/useScrollFade';
import { getPreferences, setPreference, subscribeToPreferences } from '../lib/preferences';
import { RouteErrorBoundary } from './ErrorBoundary';
import { ServerOutageBanner } from './ServerOutageBanner';
import { UpdateNotice } from './UpdateNotice';
import {
  IconInfo,
  IconSettings,
  IconChevronLeft,
  IconCaretUp,
  IconMore,
  IconLogout,
  IconSun,
  IconMoon,
  IconMenu,
  IconClose,
} from './icons';
import { HoverCard, RailTip } from './HoverCard';
import { ProgressBlock } from './progress/ProgressBlock';
import { AchievementToasts } from './progress/AchievementToasts';
import { SECTIONS } from './navigation';
import { api } from '../lib/api';
import { qk } from '../lib/queryKeys';
import type { AccountRow } from '../lib/accounts';
import { CATEGORY_ICON } from './icons';
import {
  ACCOUNTS_PATH,
  categoryTabPath,
  categoryTabs,
  isAccountsAddress,
  splitAccountsByCategory,
} from './accounts/categories';

/** The key the wealth entry's fold is remembered under, beside the section headers'. */
const WEALTH_FOLD = 'nav.entry.wealth';

/** Demo marker, as a chip right-aligned in the account button.
 *
 * The chip takes no `tabIndex`: it lives inside the account button, and a focus stop
 * inside a button is not a thing HTML allows, so its card opens on hover only. The
 * word itself is on screen at all times, so nothing is only reachable through it. */
function DemoBadge() {
  const { t } = useTranslation();
  return (
    <HoverCard
      title={t('demo.badgeTitle')}
      body={t('demo.badgeSub')}
      align="center"
      detached
      className="shrink-0"
    >
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold tracking-wide uppercase max-md:text-xs"
        style={{
          // Mixed towards `--surface` and not towards `transparent`: a translucent wash
          // takes whichever ground is behind it, and the button under this chip paints
          // itself `--surface-2` on hover, where `--ink` is already at its contrast floor.
          background: 'color-mix(in srgb, var(--c-cash) 15%, var(--surface))',
          // Ink rather than the accent itself: `--c-*` are chart colours, mid luminance
          // and never tuned to carry text. The wash stays, so the chip still reads as blue.
          color: 'var(--ink)',
        }}
      >
        <IconInfo width={10} height={10} style={{ flexShrink: 0 }} />
        {t('demo.chip')}
      </span>
    </HoverCard>
  );
}

/**
 * The navigation list, shared by the desktop sidebar and the mobile drawer.
 * `collapsed` is only ever true on desktop; the drawer always renders expanded.
 * `onNavigate` lets the drawer close itself when a link is tapped.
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
  // The list hides its scrollbar and ends on a section divider, so on a short window it
  // reads as finished rather than as cut. The fade is what says it is cut.
  const { ref: navRef, fade } = useScrollFade();
  // The wealth entry answers for pages that are not under its address: each of its pages
  // sits at the root under its own word, so a prefix match would leave the entry unmarked,
  // and its categories folded, while the reader is inside a PEA.
  const itemActive = (to: string, end?: boolean) =>
    to === '/'
      ? pathname === '/'
      : to === ACCOUNTS_PATH
        ? isAccountsAddress(pathname)
        : end
          ? pathname === to
          : pathname === to || pathname.startsWith(`${to}/`);

  return (
    <nav
      ref={navRef}
      data-scroll-fade={fade}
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
                // The two floors ask different questions on purpose. A target is about
                // reaching the control, so it asks what is doing the reaching; the type
                // step is about reading it, so it stays a width.
                //
                // The text floor is `max-md:` and not a mobile-first pair because
                // `text-xs` carries a line-height *ratio*: `text-xs md:text-[0.65rem]`
                // would restore the desktop size while leaving that ratio behind it.
                className="flex w-full items-center justify-between gap-1 pl-3 pr-1 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint hover:text-ink-soft pointer-coarse:min-h-11 max-md:text-xs"
              >
                {t(section.titleKey)}
                <IconCaretUp
                  width={12}
                  height={12}
                  className={clsx('transition-transform', !isOpen && 'rotate-180')}
                />
              </button>
            ) : (
              <span className="px-3 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint max-md:text-xs">
                {t(section.titleKey)}
              </span>
            )}
            {isOpen &&
              section.items.map(({ to, labelKey, label, icon: Icon, end }) => {
                const text = labelKey ? t(labelKey) : (label ?? '');
                const link = (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    onClick={onNavigate}
                    // Folded, the icon is the whole of the entry and lucide hides it
                    // from the accessibility tree, so without this the link has no name
                    // at all. `RailTip` only draws that name; it does not carry it.
                    aria-label={collapsed ? text : undefined}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors',
                        'pointer-coarse:min-h-11',
                        // Folded, the entry sits inside `RailTip`'s wrapper, which lays
                        // its child out in a row; without `w-full` the target and the
                        // active pill shrink to the width of the 18px icon.
                        collapsed && 'w-full justify-center px-0',
                        isActive || (to === ACCOUNTS_PATH && itemActive(to))
                          ? 'bg-brand-soft font-medium text-brand'
                          : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                      )
                    }
                  >
                    <Icon />
                    {!collapsed && <span className="flex-1">{text}</span>}
                  </NavLink>
                );
                // Only folded: open, the entry spells its own name out, and a card
                // repeating a label the reader is already looking at is noise.
                if (to === ACCOUNTS_PATH && !collapsed) {
                  /* `chosen` is what the reader decided and what persists; `inside` is an
                     override drawn on top while the route is in this section, so a reader
                     who folded the categories still sees where they are inside one.

                     The override must not become the choice, which is why no handle is
                     drawn while it holds: pressing it would write "folded" and move
                     nothing on screen, and the group would then shut by itself on the way
                     out, reading as a fold nobody asked for. */
                  const chosen = open[WEALTH_FOLD] ?? false;
                  const inside = itemActive(to);
                  const shut = chosen && !inside;
                  return (
                    <div key={to} className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-1">
                        <div className="min-w-0 flex-1">{link}</div>
                        {!inside && (
                          <button
                            type="button"
                            onClick={() =>
                              setOpen((p) => ({ ...p, [WEALTH_FOLD]: !p[WEALTH_FOLD] }))
                            }
                            aria-expanded={!shut}
                            aria-label={t(shut ? 'menu.expandWealth' : 'menu.collapseWealth')}
                            /* `justify-end` because the coarse-pointer floor widens this
                               box to 44px, and left to itself the caret sat at its left
                               edge rather than against the sidebar's. */
                            className="inline-flex shrink-0 items-center justify-end rounded-[var(--radius-sm)] p-1 text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                          >
                            <IconCaretUp
                              width={12}
                              height={12}
                              className={clsx('transition-transform', shut && 'rotate-180')}
                            />
                          </button>
                        )}
                      </div>
                      {!shut && <NestedCategories onNavigate={onNavigate} />}
                    </div>
                  );
                }
                return collapsed ? (
                  <RailTip key={to} label={text}>
                    {link}
                  </RailTip>
                ) : (
                  link
                );
              })}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The categories of the wealth section, nested one level in. Only the categories: the
 * accounts under them would be a dozen more rows in a column that already scrolls.
 */
function NestedCategories({ onNavigate }: { onNavigate?: () => void }) {
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  /* `Array.isArray` and not `?? []`: this list is part of the shell, so an answer that is
     not the array expected here must leave the reader their navigation rather than take
     the whole app down with it. */
  const split = useMemo(
    () => splitAccountsByCategory(Array.isArray(accounts) ? accounts : []),
    [accounts],
  );
  const groups = [...split.assets, ...split.liabilities];
  if (groups.length === 0) return null;

  return (
    <div className="ml-3 flex flex-col gap-0.5 border-l border-line pl-2">
      {groups.map((group) => {
        const Icon = CATEGORY_ICON[group.key] ?? CATEGORY_ICON.autre!;
        /* Always the category, never the one account inside it, even when a category
           holds only one: a destination that changes shape with the data is one the
           reader cannot learn. */
        /* Every category under the one address shape, real estate included: it has a
           screen of its own (see `RealEstate`) but not a path of its own. */
        const href = categoryTabPath(group.key, categoryTabs(group.key)[0]!.slug);
        const link = (
          <NavLink
            key={group.key}
            to={href}
            onClick={onNavigate}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-2 rounded-[var(--radius-sm)] px-3 py-1.5 text-[0.8rem] transition-colors pointer-coarse:min-h-11',
                isActive
                  ? 'bg-brand-soft font-medium text-brand'
                  : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
              )
            }
          >
            <Icon width={15} height={15} className="shrink-0" />
            <span className="flex-1 truncate">{group.label}</span>
          </NavLink>
        );
        return link;
      })}
    </div>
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
  const { hidden: amountsHidden, label: privacyLabel, toggle: togglePrivacy } = usePrivacyToggle();
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);

  const name = user?.username ?? '';
  const account = (
    <button
      onClick={() => setMenuOpen((v) => !v)}
      aria-expanded={menuOpen}
      // Folded, the button is one letter in a circle, which is not the name of an
      // account; same reason as the navigation entries above.
      aria-label={collapsed ? name : undefined}
      className={clsx(
        'group flex items-center gap-2 rounded-[var(--radius-sm)] py-1.5 text-left transition-colors hover:bg-surface-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        collapsed ? 'w-full justify-center px-1.5' : 'min-w-0 flex-1 px-2',
        menuOpen && 'bg-surface-2',
      )}
    >
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand">
        {(user?.username ?? '?').charAt(0).toUpperCase()}
      </span>
      {!collapsed && (
        <>
          {/* The spacer pushes the chip and the mark right whatever the name's length,
                  and neither of them shrinks, so a long name ellipsises rather than
                  squashing them.

                  Three dots and not a caret: a caret draws a fold, and this button folds
                  nothing, it opens a menu. Nor does it turn, since there is no open and
                  closed state to draw. */}
          <span className="min-w-0 truncate text-sm font-medium">{user?.username}</span>
          <span className="flex-1" />
          {user?.isDemo && <DemoBadge />}
          <IconMore
            width={14}
            height={14}
            className="shrink-0 text-ink-faint transition-colors group-hover:text-ink"
          />
        </>
      )}
    </button>
  );

  return (
    <div className="relative mt-4 border-t border-line pt-4">
      <div className={clsx('flex items-center gap-1', collapsed && 'flex-col')}>
        {collapsed ? <RailTip label={name}>{account}</RailTip> : account}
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
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11"
            >
              {theme === 'dark' ? (
                <IconSun width={16} height={16} />
              ) : (
                <IconMoon width={16} height={16} />
              )}
              {theme === 'dark' ? t('menu.themeLight') : t('menu.themeDark')}
            </button>
            <button
              onClick={togglePrivacy}
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11"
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
              {privacyLabel}
            </button>
            <div className="my-1 border-t border-line" />
            {/* Beside Settings rather than Add: it opens a Settings tab. Admins only. */}
            {user?.role === 'admin' && (
              <NavLink
                to="/reglages/administration"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigate?.();
                }}
                className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11"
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
              className="flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11"
            >
              <IconSettings width={16} height={16} /> {t('menu.settings')}
            </NavLink>
            <button
              onClick={() => {
                setMenuOpen(false);
                void logout();
              }}
              className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-negative hover:bg-surface-2 pointer-coarse:min-h-11"
            >
              <IconLogout width={16} height={16} /> {t('menu.logout')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Wide enough for the sidebar to be there at all, too narrow for it to be wide: Tailwind's
 * `md` up to, and not including, its `lg`.
 *
 * In rem, so a reader who enlarges their default font size moves this line exactly where it
 * moves `md:flex`'s, and as `not (min-width: …)` rather than `max-width: 1023px`, which
 * would leave 1023.5px — a real width on a scaled display — matching neither side.
 */
const NARROW_VIEWPORT = '(min-width: 48rem) and (not (min-width: 64rem))';

/** Whether the viewport matches, now and on every later change to it. */
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    // The viewport may have moved between the first render and this effect.
    setMatches(list.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

/**
 * Folded or open, and which of the two is the default here.
 *
 * The sidebar appears at `md` and takes 248px of a viewport that has barely 768, so the
 * rail is the better default in that band. A default is not a choice, though:
 * `sidebarCollapsed` is absent from the store until the reader works the toggle, and once
 * it is there it wins at every width, so a sidebar opened on a tablet stays open and one
 * opened at a desk is not found folded later. Only the never-chosen case reads the
 * viewport.
 */
function useSidebarCollapsed(): [boolean, (next: boolean) => void] {
  const chosen = useSyncExternalStore(
    subscribeToPreferences,
    () => getPreferences().sidebarCollapsed,
  );
  const narrow = useMediaQuery(NARROW_VIEWPORT);
  return [chosen ?? narrow, (next) => setPreference('sidebarCollapsed', next)];
}

export function AppLayout() {
  const location = useLocation();
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useSidebarCollapsed();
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
      {/* Sidebar, hidden below md, a 72 px rail by default from md to lg, unchanged above */}
      <aside
        className={clsx(
          // z-30 so the user-menu popover (and collapse toggle) paint above the main
          // content, which is a later flex sibling and would otherwise cover them.
          'group sticky top-0 z-30 hidden h-screen shrink-0 flex-col border-r border-line bg-surface py-6 transition-[width] duration-200 md:flex',
          collapsed ? 'w-[72px] px-2' : 'w-[248px] px-4',
        )}
      >
        {/* Collapse toggle, hidden until the sidebar is hovered.
         *
         * Tailwind compiles `group-hover:` under `@media (hover: hover)`, so on a touch
         * screen the reveal never fires and the control would stay at opacity 0 —
         * invisible, yet still taking the tap. `pointer-coarse:` shows it outright there,
         * and `focus-visible:` does the same for the keyboard. */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? t('menu.expand') : t('menu.collapse')}
          // The offset moves with the size so the circle stays centred on the sidebar
          // edge whichever floor applies.
          className="absolute -right-3 top-8 z-10 grid h-6 w-6 place-items-center rounded-full border bg-surface text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:-right-[22px] pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:opacity-100"
        >
          <IconChevronLeft
            width={14}
            height={14}
            className={clsx('transition-transform', collapsed && 'rotate-180')}
          />
        </button>

        <div className={clsx('flex items-center gap-2 px-2', collapsed && 'justify-center px-0')}>
          {/* Folded, the "B" is the whole target and the way home from every page, so the
              coarse-pointer variant carries the display as well as the size. */}
          <Link
            to="/"
            aria-label="Badlen"
            className="inline-block pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:items-center pointer-coarse:justify-center"
          >
            {collapsed ? (
              <span className="font-display text-2xl font-semibold text-brand">B</span>
            ) : (
              <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
            )}
          </Link>
        </div>
        {!collapsed && <p className="px-2 text-xs text-ink-faint">{t('app.tagline')}</p>}
        <ProgressBlock collapsed={collapsed} className={collapsed ? 'mt-4' : 'mx-2 mb-6 mt-4'} />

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
            {/* The baseline that sets the brand dot against the word lives on an inner
                span so the link itself can be a 44px box: aligning to the baseline
                inside a taller box pins the pair to its top edge. */}
            <Link
              to="/"
              aria-label="Badlen"
              onClick={() => setDrawerOpen(false)}
              className="flex min-h-11 items-center"
            >
              <span className="flex items-baseline gap-2">
                <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
                <span className="h-1.5 w-1.5 rounded-full bg-brand" />
              </span>
            </Link>
            <button
              onClick={() => setDrawerOpen(false)}
              aria-label={t('menu.closeMenu')}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              <IconClose width={20} height={20} />
            </button>
          </div>
          <ProgressBlock onNavigate={() => setDrawerOpen(false)} className="mb-6" />
          <NavList onNavigate={() => setDrawerOpen(false)} />
          <UserMenu onNavigate={() => setDrawerOpen(false)} />
        </aside>
      </div>

      <main className="bg-grain min-w-0 flex-1">
        {/* Mobile top app bar, below md only */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface px-3 py-3 md:hidden">
          {/* Hamburger on the left, where the drawer slides in from. The bar is
              `md:hidden`, so everything in it is a thumb target by construction and takes
              the 44px floor outright rather than under a pointer query. */}
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label={t('menu.openMenu')}
            className="-ml-1 inline-flex min-h-11 min-w-11 items-center justify-center rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
          >
            <IconMenu width={22} height={22} />
          </button>
          <Link
            to="/"
            aria-label="Badlen"
            className="flex min-h-11 items-center font-display text-xl font-semibold tracking-tight"
          >
            Badlen
          </Link>
        </header>

        <div className="px-6 py-8 max-md:px-4">
          {/* Above the route and outside its error boundary, so the sentence about the
              server survives a route change and a thrown render alike. */}
          <ServerOutageBanner />
          <RouteErrorBoundary resetKey={location.pathname}>
            {/* Nothing drawn while a page's code is on the wire: what is known before the
                code arrives is not the page's shape, so nothing claims one. The page's own
                skeleton (`ghost/GhostPage.tsx`) takes over as soon as its code is in, and
                a screen reader is told from the first frame that something is coming. */}
            <Suspense
              fallback={
                <span role="status" className="sr-only">
                  {t('loading')}
                </span>
              }
            >
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </div>
      </main>

      {/* Unlock announcements, above everything and out of the layout flow. */}
      <AchievementToasts />
      {/* Out of the layout flow like the toasts, but below the dialogs rather than above
          them: it must never land over a form somebody is filling in. */}
      <UpdateNotice />
    </div>
  );
}

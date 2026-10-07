import { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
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
  IconEye,
  IconEyeOff,
  IconShieldCheck,
} from './icons';
import { HoverCard, RailTip } from './HoverCard';
import { ProgressBlock } from './progress/ProgressBlock';
import { AchievementToasts } from './progress/AchievementToasts';
import { SECTIONS } from './navigation';
import type { NavEntry } from './navigation';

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
  // Per-section open/closed state, persisted. Only affects the expanded sidebar. The
  // fold of a nested entry is written into the same map, under its own key.
  const [open, setOpen] = usePersistentState<Record<string, boolean>>('badlen:nav:sections', {});
  // The list hides its scrollbar and ends on a section divider, so on a short window it
  // reads as finished rather than as cut. The fade is what says it is cut.
  const { ref: navRef, fade } = useScrollFade();
  const itemActive = (item: NavEntry) => {
    if (item.matches) return item.matches(pathname);
    if (item.end) return pathname === item.to;
    return pathname === item.to || pathname.startsWith(`${item.to}/`);
  };

  return (
    <nav
      ref={navRef}
      data-scroll-fade={fade}
      className={clsx(
        'scrollbar-none flex min-h-0 flex-1 flex-col overflow-y-auto',
        // The scroller runs the full width of the panel and gives the width back as
        // padding, so its bar lands in the panel's own gutter instead of on the list.
        //
        // Where a browser draws its scrollbars as an overlay -- no gutter reserved, a
        // hairline at rest that thickens under the pointer -- the bar is painted on top
        // of whatever stands at the scroller's inline end. Measured here at 1280px: the
        // bar takes the last 10px of the list, and the fold handle is a 20px box sitting
        // flush against that edge, so half of it stops answering a click and the caret
        // inside it is half covered. Reserving the gutter is not an option: an overlay
        // bar consumes no space, which is exactly what `scrollbar-gutter` reserves.
        //
        // The number is the panel's own inline padding, which is what the scroller borrows
        // to reach the edge; the margin and the padding being equal is what gives it back,
        // so the content box is the one it has always been, in both kinds of browser and
        // in both states of the bar. Nothing moves sideways when the bar appears; only the
        // bar does, outwards, onto the panel's edge where a panel's scrollbar belongs.
        collapsed ? '-mr-2 pr-2' : '-mr-4 pr-4',
        collapsed ? 'mt-6 gap-2' : 'gap-4',
      )}
    >
      {SECTIONS.map((section) => {
        const hasActive = section.items.some(itemActive);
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
                <FoldCaret folded={!isOpen} />
              </button>
            ) : (
              <span className="px-3 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint max-md:text-xs">
                {t(section.titleKey)}
              </span>
            )}
            {isOpen &&
              section.items.map((item) => (
                <NavItem
                  key={item.to}
                  item={item}
                  active={itemActive(item)}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                  folded={open}
                  setFolded={setOpen}
                />
              ))}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * The one drawing a fold has in this sidebar, on a section header and on a nested entry
 * alike. Both sit 4px in from the right edge of the list, the `pr-1` of the header, the
 * `justify-end` plus `p-1` of the handle, and measured at 1280px the two carets end on
 * the same pixel under a fine pointer and under a coarse one, where the 44px floor widens
 * the handle's box without moving its caret.
 */
function FoldCaret({ folded }: { folded: boolean }) {
  return (
    <IconCaretUp
      width={12}
      height={12}
      className={clsx('transition-transform', folded && 'rotate-180')}
    />
  );
}

/**
 * One entry of the list, in the one shape every entry takes. An entry that opens a level
 * of its own says so in its own data (`nested`) rather than by being recognised here.
 *
 * `folded` is what the reader decided and what persists; `active` is an override drawn on
 * top while the route is in this section, so a reader who folded the list still sees where
 * they are inside it. The override must not become the choice, which is why no handle is
 * drawn while it holds: pressing it would write "folded" and move nothing on screen, and
 * the list would then shut by itself on the way out.
 */
function NavItem({
  item,
  active,
  collapsed,
  onNavigate,
  folded,
  setFolded,
}: {
  item: NavEntry;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
  folded: Record<string, boolean>;
  setFolded: (next: (previous: Record<string, boolean>) => Record<string, boolean>) => void;
}) {
  const { t } = useTranslation();
  const { icon: Icon, nested } = item;
  const text = item.labelKey ? t(item.labelKey) : (item.label ?? '');
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      // Folded, the icon is the whole of the entry and lucide hides it from the
      // accessibility tree, so without this the link has no name at all. `RailTip` only
      // draws that name; it does not carry it.
      aria-label={collapsed ? text : undefined}
      // The render prop with its argument ignored: `active` is the one answer, and a
      // plain string would have NavLink append its own `active` class beside it.
      className={() =>
        clsx(
          'flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors',
          'pointer-coarse:min-h-11',
          // Folded, the entry sits inside `RailTip`'s wrapper, which lays its child out
          // in a row; without `w-full` the target and the active pill shrink to the width
          // of the 18px icon.
          collapsed && 'w-full justify-center px-0',
          active
            ? 'bg-brand-soft font-medium text-brand'
            : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
        )
      }
    >
      <Icon />
      {!collapsed && <span className="flex-1">{text}</span>}
    </NavLink>
  );
  // Only folded: open, the entry spells its own name out, and a card repeating a label
  // the reader is already looking at is noise.
  if (collapsed) return <RailTip label={text}>{link}</RailTip>;
  if (!nested) return link;

  const shut = (folded[nested.foldKey] ?? false) && !active;
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">{link}</div>
        {!active && (
          <button
            type="button"
            onClick={() => setFolded((p) => ({ ...p, [nested.foldKey]: !p[nested.foldKey] }))}
            aria-expanded={!shut}
            aria-label={t(shut ? nested.expandLabelKey : nested.collapseLabelKey)}
            /* `justify-end` because the coarse-pointer floor widens this box to 44px, and
               left to itself the caret sat at its left edge rather than against the
               sidebar's. */
            className="inline-flex shrink-0 items-center justify-end rounded-[var(--radius-sm)] p-1 text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <FoldCaret folded={shut} />
          </button>
        )}
      </div>
      {!shut && <nested.List onNavigate={onNavigate} />}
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
              {amountsHidden ? (
                <IconEye width={16} height={16} />
              ) : (
                <IconEyeOff width={16} height={16} />
              )}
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
                <IconShieldCheck width={16} height={16} />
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
 * would leave 1023.5px, a real width on a scaled display, matching neither side.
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
         * screen the reveal never fires and the control would stay at opacity 0:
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

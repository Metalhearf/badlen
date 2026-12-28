import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Avatar } from './Avatar';
import { useAuth } from '../auth/AuthProvider';
import { useTheme } from '../theme/ThemeProvider';
import { usePrivacyToggle } from './PrivacyToggle';
import { usePersistentState } from '../lib/usePersistentState';
import { useScrollFade } from '../lib/useScrollFade';
import { useMediaQuery } from '../lib/useMediaQuery';
import { useEscapeLayer } from '../lib/useEscapeLayer';
import { getPreferences, setPreference, subscribeToPreferences } from '../lib/preferences';
import { RouteErrorBoundary } from './ErrorBoundary';
import { ServerOutageBanner } from './ServerOutageBanner';
import { LifeSignBanner } from './LifeSignBanner';
import { BankNotices } from './BankSync';
import { StaticDemoNotice } from '../demo/StaticDemoNotice';
import { STATIC_DEMO } from '../demo/staticDemo';
import { UpdateNotice } from './UpdateNotice';
import { WhatsNewDialog, WhatsNewEntry } from './WhatsNew';
import {
  IconInfo,
  IconSettings,
  IconChevronLeft,
  IconCaretUp,
  IconLogout,
  IconSun,
  IconMoon,
  IconMenu,
  IconClose,
  IconEye,
  IconEyeOff,
  IconShieldCheck,
  IconFileText,
  IconGlobe,
  IconGitHub,
  IconPlus,
} from './icons';
import { HoverCard, RailTip } from './HoverCard';
import { Dropdown } from './Dropdown';
import { ProgressMenu } from './progress/ProgressMenu';
import { AchievementToasts } from './progress/AchievementToasts';
import { ADD_ENTRY, DRAWER_ENTRIES, SECTIONS } from './navigation';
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
      body={t('demo.badgeLocal')}
      align="center"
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
  withAccountPages = false,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
  /** The drawer also lists Progression and Settings, which the sidebar leaves to the bar. */
  withAccountPages?: boolean;
}) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  // Per-section open/closed state, persisted, keyed by the section's title key. Only
  // affects the expanded sidebar.
  const [open, setOpen] = usePersistentState<Record<string, boolean>>('badlen:nav:sections', {});
  // The list hides its scrollbar, so on a short window it reads as finished rather than
  // as cut. The fade is what says it is cut.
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
        'scrollbar-none flex min-h-0 flex-1 touch-pan-y touch-pinch-zoom flex-col overflow-y-auto',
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
        collapsed ? 'gap-2' : 'gap-4',
      )}
    >
      <NavItem
        item={ADD_ENTRY}
        active={itemActive(ADD_ENTRY)}
        collapsed={collapsed}
        onNavigate={onNavigate}
      />
      {SECTIONS.map((section) => {
        const hasActive = section.items.some(itemActive);
        // The fold belongs to the expanded sidebar alone, and a section holding the
        // active route is always drawn open, so the current page never hides.
        const isOpen = collapsed || hasActive || (open[section.titleKey] ?? true);
        /* And while that override holds, the title is a word and not a control: pressing
           it would write "folded" and move nothing on screen, and the group would then
           shut by itself on the way out. */
        const foldable = !collapsed && !hasActive;
        return (
          <div key={section.titleKey} className="flex flex-col gap-0.5">
            {collapsed ? (
              <div className="mx-auto my-1 h-px w-6 bg-line" />
            ) : !foldable ? (
              <span className="px-3 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint max-md:text-xs">
                {t(section.titleKey)}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setOpen((p) => ({ ...p, [section.titleKey]: !isOpen }))}
                aria-expanded={isOpen}
                // The two floors ask different questions on purpose. A target is about
                // reaching the control, so it asks what is doing the reaching; the type
                // step is about reading it, so it stays a width.
                //
                // The text floor is `max-md:` and not a mobile-first pair because
                // `text-xs` carries a line-height *ratio*: `text-xs md:text-[0.65rem]`
                // would restore the desktop size while leaving that ratio behind it.
                className="flex w-full items-center justify-between gap-1 pl-3 pr-1 pb-1 text-[0.65rem] font-semibold uppercase tracking-wider text-ink-faint hover:text-ink-soft pointer-coarse:min-h-9 max-md:text-xs"
              >
                {t(section.titleKey)}
                <FoldCaret folded={!isOpen} />
              </button>
            )}
            {isOpen &&
              section.items.map((item) => (
                <NavItem
                  key={item.to}
                  item={item}
                  active={itemActive(item)}
                  collapsed={collapsed}
                  onNavigate={onNavigate}
                />
              ))}
          </div>
        );
      })}
      {withAccountPages && (
        <div className="flex flex-col gap-0.5">
          {DRAWER_ENTRIES.map((item) => (
            <NavItem
              key={item.to}
              item={item}
              active={itemActive(item)}
              collapsed={false}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
      {STATIC_DEMO && (
        <div className={clsx('flex flex-col gap-0.5', collapsed && 'items-stretch')}>
          {collapsed ? (
            <div className="mx-auto my-1 h-px w-6 bg-line" />
          ) : (
            <div className="my-1 h-px bg-line" />
          )}
          <div className={clsx('flex justify-center gap-0.5', collapsed && 'flex-col')}>
            {OFFSITE_LINKS.map((link) => (
              <OffsiteItem key={link.href} {...link} collapsed={collapsed} />
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}

/** Where the demo sends a reader who wants more than the sample data. */
const OFFSITE_LINKS = [
  { href: 'https://badlen.fr', label: 'badlen.fr', icon: IconGlobe },
  { href: 'https://docs.badlen.fr', labelKey: 'nav.docs', icon: IconFileText },
  { href: 'https://github.com/Metalhearf/badlen', labelKey: 'nav.code', icon: IconGitHub },
] as const;

/** An icon-only link to an address outside the app; the name is its label and its card. */
function OffsiteItem({
  href,
  icon: Icon,
  collapsed,
  ...name
}: (typeof OFFSITE_LINKS)[number] & { collapsed: boolean }) {
  const { t } = useTranslation();
  const text = 'label' in name ? name.label : t(name.labelKey);
  const link = (
    <a
      href={href}
      target="_blank"
      rel="noopener"
      aria-label={text}
      className={clsx(
        'flex items-center justify-center rounded-[var(--radius-sm)] px-3 py-2 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9',
        collapsed && 'w-full px-0',
      )}
    >
      <Icon />
    </a>
  );
  // Stacked in the rail the card goes beside the icon; in a row it would cover the next one.
  return collapsed ? (
    <RailTip label={text}>{link}</RailTip>
  ) : (
    <HoverCard body={text} cardClassName="w-auto">
      {link}
    </HoverCard>
  );
}

/** Up when what it governs is open, down when shut: the sidebar's folds and the account's menu. */
function FoldCaret({ folded, size = 12 }: { folded: boolean; size?: number }) {
  return (
    <IconCaretUp
      width={size}
      height={size}
      className={clsx('shrink-0 transition-transform', folded && 'rotate-180')}
    />
  );
}

/** One entry of the list, in the one shape every entry takes: it leads somewhere. */
function NavItem({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavEntry;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const { icon: Icon } = item;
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
          'pointer-coarse:min-h-9',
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
  return link;
}

const menuRow =
  'flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9';

/**
 * A menu row that flips a setting and shows where it stands, drawn as the `Switch` of `ui.tsx`
 * at a smaller scale: the row is the control, and a switch inside a button is not allowed.
 */
function MenuSwitch({
  checked,
  onChange,
  icon,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={clsx(menuRow, 'md:hidden')}
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      <span
        aria-hidden
        className={clsx(
          'flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors',
          checked ? 'bg-brand' : 'bg-line-strong',
        )}
      >
        <span
          // Inline for the reason the `Switch` gives: `border-ink` never lands.
          style={{ borderColor: 'var(--ink)' }}
          className={clsx(
            'block h-3.5 w-3.5 rounded-full border bg-surface transition-transform',
            checked ? 'translate-x-4' : 'translate-x-0.5',
          )}
        />
      </span>
    </button>
  );
}

/** The account in the top bar: the avatar, and from `md` its name, and its menu. */
function UserMenu() {
  const { user, logout } = useAuth();
  const { theme, toggle } = useTheme();
  const { hidden: amountsHidden, toggle: togglePrivacy } = usePrivacyToggle();
  const { t } = useTranslation();
  const name = user?.firstName || user?.username || '';
  const { pathname } = useLocation();
  const onSettings = pathname === '/reglages' || pathname.startsWith('/reglages/');

  return (
    <Dropdown
      current={onSettings}
      // Wider on a phone, where its two switches need a line each.
      panelClassName="w-56 max-md:w-64"
      buttonClassName={(open) =>
        clsx(
          // No gap below `md`: the name is sr-only there, and the gap alone pushed the chip 4px left.
          'flex items-center rounded-[var(--radius-sm)] p-1 text-left transition-colors hover:bg-surface-2 pointer-coarse:min-h-9 pointer-coarse:min-w-9 md:gap-2 md:pr-1.5',
          (open || onSettings) && 'bg-surface-2',
        )
      }
      label={(open) => (
        <>
          <Avatar name={name} icon={user?.avatarIcon} color={user?.avatarColor} />
          {/* Neither the chip nor the caret shrinks, so a long name ellipsises rather
              than squashing them. The name is the button's own text, never an aria-label that
              could disagree with it; on a phone only it is hidden from sight, not from readers. */}
          <span className="flex min-w-0 items-center gap-2">
            <span className="max-w-40 truncate text-sm font-medium max-md:sr-only">{name}</span>
            <span className="flex items-center gap-2 max-md:hidden">
              {user?.isDemo && !STATIC_DEMO && <DemoBadge />}
              <FoldCaret folded={!open} size={14} />
            </span>
          </span>
        </>
      )}
    >
      {(close) => (
        <>
          {/* The button may show a first name; the menu says which account it is. */}
          {(user?.email || user?.username) && (
            <p className="truncate px-3 py-1.5 text-xs text-ink-faint">
              {user.email || user.username}
            </p>
          )}
          {/* On a phone only: from `md`, the eye and the theme have their own buttons in the bar. */}
          <MenuSwitch
            checked={amountsHidden}
            onChange={togglePrivacy}
            icon={<IconEyeOff width={16} height={16} />}
            label={t('menu.hideAmounts')}
          />
          <MenuSwitch
            checked={theme === 'dark'}
            onChange={toggle}
            icon={<IconMoon width={16} height={16} />}
            label={t('menu.themeDark')}
          />
          <div className="my-1 border-t border-line" />
          {/* Beside Settings: it opens a Settings tab. Admins only. */}
          {user?.role === 'admin' && (
            <NavLink to="/reglages/administration" onClick={close} className={menuRow}>
              <IconShieldCheck width={16} height={16} />
              {t('menu.admin')}
            </NavLink>
          )}
          <NavLink
            to="/reglages"
            onClick={close}
            className={({ isActive }) => clsx(menuRow, isActive && 'bg-brand-soft text-brand')}
          >
            <IconSettings width={16} height={16} /> {t('menu.settings')}
          </NavLink>
          <button
            type="button"
            onClick={() => {
              close();
              void logout();
            }}
            className="flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm text-negative hover:bg-surface-2 pointer-coarse:min-h-9"
          >
            <IconLogout width={16} height={16} /> {t('menu.logout')}
          </button>
        </>
      )}
    </Dropdown>
  );
}

/** The name of a control of the bar reduced to its icon, drawn under it on hover and focus. */
function BarTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <HoverCard body={label} align="center" cardClassName="w-auto whitespace-nowrap">
      {children}
    </HoverCard>
  );
}

const barIcon =
  'grid h-9 w-9 shrink-0 place-items-center rounded-[var(--radius-sm)] text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink';

/**
 * Wide enough for the sidebar to be there at all, too narrow for it to be wide: Tailwind's
 * `md` up to, and not including, its `lg`.
 *
 * In rem, so a reader who enlarges their default font size moves this line exactly where it
 * moves `md:flex`'s, and as `not (min-width: …)` rather than `max-width: 1023px`, which
 * would leave 1023.5px, a real width on a scaled display, matching neither side.
 */
const NARROW_VIEWPORT = '(min-width: 48rem) and (not (min-width: 64rem))';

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
  const { theme, toggle: toggleTheme } = useTheme();
  const { hidden: amountsHidden, label: privacyLabel, toggle: togglePrivacy } = usePrivacyToggle();
  const themeLabel = theme === 'dark' ? t('menu.themeLight') : t('menu.themeDark');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  useEscapeLayer(drawerOpen, () => setDrawerOpen(false));

  // The drawer follows a finger pushing it back to the left, once the push is plainly
  // sideways, and goes past a third of its width or on a flick; anything less puts it back.
  const swipe = useRef<{
    x: number;
    y: number;
    t: number;
    at: number;
    v: number;
    on: boolean;
  } | null>(null);
  const flung = useRef({ speed: 0, at: 0 });
  const follow = (e: PointerEvent<HTMLElement>) => {
    const s = swipe.current;
    if (!s) return;
    const at = Math.min(0, e.clientX - s.x);
    if (!s.on && at > -10) {
      if (Math.abs(e.clientY - s.y) > 10) swipe.current = null;
      return;
    }
    if (!s.on) e.currentTarget.setPointerCapture?.(e.pointerId);
    s.on = true;
    s.v = (at - s.at) / Math.max(1, e.timeStamp - s.t);
    s.at = at;
    s.t = e.timeStamp;
    e.currentTarget.style.transition = 'none';
    e.currentTarget.style.transform = `translateX(${at}px)`;
  };
  const letGo = (e: PointerEvent<HTMLElement>) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s?.on) return;
    const panel = e.currentTarget;
    panel.style.transition = '';
    if (s.at < -panel.offsetWidth / 3 || s.v < -0.5) {
      flung.current = { speed: Math.max(-s.v, 0.5), at: s.at };
      setDrawerOpen(false);
      return;
    }
    const back = [{ transform: panel.style.transform }, { transform: 'none' }];
    panel.style.transform = '';
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    panel.animate?.(back, { duration: still ? 0 : 200, easing: 'ease-out' });
  };

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    const node = drawer.current!;
    if (drawerOpen) {
      if (!node.open) node.showModal();
      node.focus();
      return;
    }
    if (!node.open) return;
    const panel = node.firstElementChild as HTMLElement;
    const shut = () => {
      node.close();
      panel.style.transform = '';
    };
    if (typeof panel.animate !== 'function') return shut();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Pushed away by a finger, it finishes the way at the finger's speed.
    const { speed, at } = flung.current;
    flung.current = { speed: 0, at: 0 };
    const rest = panel.offsetWidth + at;
    const duration = still ? 0 : speed ? Math.min(200, Math.max(80, rest / speed)) : 200;
    const timing = { duration, easing: speed ? 'linear' : 'ease-in', fill: 'forwards' } as const;
    node.animate({ backgroundColor: 'transparent' }, timing);
    const out = panel.animate({ transform: 'translateX(-100%)' }, timing);
    // Rejected when reopening cancels the slide, which must not close it.
    out.finished.then(
      () => {
        shut();
        for (const a of node.getAnimations({ subtree: true })) a.cancel();
      },
      () => {},
    );
    return () => {
      for (const a of node.getAnimations({ subtree: true })) a.cancel();
    };
  }, [drawerOpen]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* No fragment in the address: the router would carry it to the next page. */}
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only rounded-[var(--radius-sm)] bg-surface px-4 py-2.5 text-sm font-medium text-ink shadow-[var(--shadow-card)] focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[70]"
      >
        {t('menu.skipToContent')}
      </a>
      {/* The bar across the window: the mark, the static demo's notice, the progress ring, the
          eye, the theme and the account. Below md it also carries the button of the drawer,
          and the eye and the theme move into the account's menu; from md it is 56px tall,
          which the sidebar's offset assumes. */}
      <header className="sticky top-0 z-40 flex items-center gap-2 border-b border-line bg-surface px-3 py-3 md:h-14 md:gap-1 md:px-5 md:py-0">
        {/* Hamburger on the left, where the drawer slides in from. */}
        <button
          onClick={() => setDrawerOpen(true)}
          aria-label={t('menu.openMenu')}
          className="-ml-1 inline-flex items-center justify-center rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9 md:hidden"
        >
          <IconMenu width={22} height={22} />
        </button>
        <Link
          to="/"
          aria-label="Badlen"
          className="mark-tilt flex items-center gap-2 font-display text-xl font-semibold tracking-tight pointer-coarse:min-h-9 md:text-2xl"
        >
          <img
            src="/brand-mark.svg"
            alt=""
            className="mark-tilt__mark h-6 w-6 shrink-0 md:h-7 md:w-7"
          />
          Badlen
        </Link>
        <div className="@container flex min-w-0 flex-1 justify-center overflow-hidden">
          {STATIC_DEMO && <StaticDemoNotice />}
        </div>
        {/* Phones only: from md the sidebar's own entry is on screen. */}
        <BarTip label={t('nav.add')}>
          <NavLink
            to="/ajouter"
            aria-label={t('nav.add')}
            className={({ isActive }) =>
              clsx(barIcon, 'pointer-coarse:h-9 md:hidden', isActive && 'bg-brand-soft text-brand')
            }
          >
            <IconPlus width={20} height={20} />
          </NavLink>
        </BarTip>
        <ProgressMenu buttonClassName={barIcon} />
        <div className="hidden gap-1 md:flex">
          <BarTip label={privacyLabel}>
            <button
              type="button"
              onClick={togglePrivacy}
              aria-label={privacyLabel}
              className={barIcon}
            >
              {amountsHidden ? (
                <IconEye width={18} height={18} />
              ) : (
                <IconEyeOff width={18} height={18} />
              )}
            </button>
          </BarTip>
          <BarTip label={themeLabel}>
            <button type="button" onClick={toggleTheme} aria-label={themeLabel} className={barIcon}>
              {theme === 'dark' ? (
                <IconSun width={18} height={18} />
              ) : (
                <IconMoon width={18} height={18} />
              )}
            </button>
          </BarTip>
        </div>
        <span className="mx-2 hidden h-6 w-px bg-line md:block" />
        <UserMenu />
      </header>

      <div className="flex flex-1">
        {/* Sidebar under the bar, hidden below md, a 72 px rail by default from md to lg */}
        <aside
          className={clsx(
            // z-30 so the collapse toggle paints above the main content, which is a later
            // flex sibling and would otherwise cover it.
            'group sticky top-14 z-30 hidden h-[calc(100vh-3.5rem)] shrink-0 flex-col border-r border-line bg-surface py-6 transition-[width] duration-200 md:flex',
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
            className="absolute -right-3 top-8 z-10 grid h-6 w-6 place-items-center rounded-full border bg-surface text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:-right-[22px] pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:opacity-100"
          >
            <IconChevronLeft
              width={14}
              height={14}
              className={clsx('transition-transform', collapsed && 'rotate-180')}
            />
          </button>

          <NavList collapsed={collapsed} />
          <WhatsNewEntry collapsed={collapsed} />
        </aside>

        {/* Mobile slide-in drawer, the same navigation, below md only */}
        <dialog
          ref={drawer}
          aria-label={t('menu.drawer')}
          tabIndex={-1}
          onCancel={(e) => {
            e.preventDefault();
            setDrawerOpen(false);
          }}
          onClick={(e) => e.target === e.currentTarget && setDrawerOpen(false)}
          className="fixed inset-0 m-0 size-full max-h-none max-w-none bg-[var(--scrim)] p-0 transition-colors duration-200 backdrop:bg-transparent starting:bg-transparent md:hidden"
        >
          <aside
            onPointerDown={(e) => {
              swipe.current = {
                x: e.clientX,
                y: e.clientY,
                t: e.timeStamp,
                at: 0,
                v: 0,
                on: false,
              };
            }}
            onPointerMove={follow}
            onPointerUp={letGo}
            onPointerCancel={letGo}
            className="fixed inset-y-0 left-0 flex w-[80%] max-w-[300px] touch-pan-y touch-pinch-zoom flex-col border-r border-line bg-surface px-4 py-6 shadow-[var(--shadow-card)] transition-transform duration-200 starting:-translate-x-full motion-reduce:transition-none"
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <Link
                to="/"
                aria-label="Badlen"
                onClick={() => setDrawerOpen(false)}
                className="mark-tilt flex min-h-9 items-center gap-2"
              >
                <img src="/brand-mark.svg" alt="" className="mark-tilt__mark h-7 w-7 shrink-0" />
                <span className="font-display text-2xl font-semibold tracking-tight">Badlen</span>
              </Link>
              <button
                onClick={() => setDrawerOpen(false)}
                aria-label={t('menu.closeMenu')}
                className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-[var(--radius-sm)] p-2 text-ink-soft hover:bg-surface-2 hover:text-ink"
              >
                <IconClose width={20} height={20} />
              </button>
            </div>
            {/* The one place left for the tagline: under the wordmark the drawer repeats. */}
            <p className="text-xs text-ink-faint">{t('app.tagline')}</p>
            {/* Edge to edge, as the bar's own border sets the mark apart on a wider screen. */}
            <div className="-mx-4 my-4 border-t border-line" />
            <NavList onNavigate={() => setDrawerOpen(false)} withAccountPages />
            <WhatsNewEntry onOpen={() => setDrawerOpen(false)} />
          </aside>
        </dialog>

        {/* `relative isolate`: the overview's gradient sits behind everything in here at `-z-10`
            without sliding under the page's ground. */}
        <main id="main" tabIndex={-1} className="bg-grain relative isolate min-w-0 flex-1">
          <div className="px-6 py-8 max-md:px-4">
            {/* Above the route and outside its error boundary, so the sentence about the
              server survives a route change and a thrown render alike. */}
            <ServerOutageBanner />
            <LifeSignBanner />
            <BankNotices />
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
      </div>

      {/* Unlock announcements, above everything and out of the layout flow. */}
      <AchievementToasts />
      {/* Out of the layout flow like the toasts, but below the dialogs rather than above
          them: it must never land over a form somebody is filling in. */}
      <UpdateNotice />
      <WhatsNewDialog />
    </div>
  );
}

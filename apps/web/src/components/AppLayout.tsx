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

/** Demo marker, as a chip right-aligned in the account button, just left of the
 * caret: one word is enough, and it sits on the account it describes, in the
 * same spot on desktop and in the mobile drawer.
 *
 * Explained by the app's own hover card, like every other passing explanation, and
 * the chip itself takes no `tabIndex`: it lives inside the account button, and a
 * focus stop inside a button is not a thing HTML allows. So the card here opens on
 * hover only, which is exactly what the native `title` it replaces did, and nothing
 * a reader could reach before has become unreachable -- the chip's own word is on
 * screen at all times, and the account is named as a demonstration again on the
 * pages that refuse to be written to. */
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
          // Mixed towards `--surface` and not towards `transparent`: the chip sits inside
          // the account button, and that button paints itself `--surface-2` on hover and
          // for as long as its menu is open. A translucent wash takes whichever ground is
          // behind it, and `--ink` is at its exact floor against `--surface-2`, so the word
          // read 3.85:1 on three palettes for as long as the pointer rested there. Opaque,
          // the chip is the same colour in every state, and it is the colour it already had
          // at rest, since the button's resting ground is `--surface`.
          background: 'color-mix(in srgb, var(--c-cash) 15%, var(--surface))',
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
    </HoverCard>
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
  /* The fold of the wealth entry's own categories lives in the map the section headers
     already use: one place remembers what this list is folded to, so a reader who folds
     it pays once. `true` means folded, like every other entry of that map. */
  // This list scrolls and hides its scrollbar, so nothing said it did. Re-measured at
  // 1280px of window, the list having lost entries since: open it is 576px against the
  // `windowHeight - 261` the shell leaves it, so the last entry goes under the fold at
  // 837px and lower; folded to the rail it is 492px against `windowHeight - 237`, which
  // is 729px. A laptop is routinely shorter than either, and the list ends on a section
  // divider, so it read as finished rather than as cut.
  const { ref: navRef, fade } = useScrollFade();
  // Nothing here unlocks: achievements nudge, they never hide an entry.
  /* The wealth entry answers for pages that are not under its address: the home of the
     section is /patrimoine and each of its pages sits at the root under its own word, so a
     prefix would leave the entry unmarked, and its categories folded, inside a PEA. */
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
                // 20px is the smallest control in the shell and the one a thumb has
                // to hit exactly, since the entries it folds sit 2px below it. Under
                // a coarse pointer the box takes the 44px floor and the caret stays
                // put; under a fine one the header keeps the 20px the section list
                // was spaced for.
                //
                // The two floors ask different questions on purpose. A target is
                // about reaching the control, so it asks what is doing the reaching
                // (see `railTab` in ui.tsx); the type step is about reading it, and
                // 10.4px on a tablet held at arm's length is not the 10.4px on a
                // phone, so it stays a width. The text floor is the one the brief
                // asked for, on the phone.
                //
                // The text floor is the `max-md:` variant and not a mobile-first
                // pair, which is not a style choice: `text-xs` carries a line-height
                // *ratio*, and `text-xs md:text-[0.65rem]` restores the desktop size
                // while leaving that ratio behind it. Measured against the default
                // branch, that took every section header from 19.61px to 17.88px and
                // walked the whole column up with it. As a variant the desktop
                // declaration is the one that was already there, untouched.
                /* `justify-between` and a full width, so this caret sits in the same
                   column as the one on the Patrimoine entry below it: one fold gesture,
                   one drawing, one column. That column is 4px in from the right edge,
                   which is `pr-1` here and the handle's own `pr-1` there; the label
                   keeps the entries' `pl-3`. */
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
                    // from the accessibility tree, so without this the link has no
                    // name at all. It used to borrow one from the `title` the hover
                    // card replaced, and a card that only exists while the pointer
                    // rests on it is not somewhere a name can live: this is the name,
                    // and `RailTip` only draws it.
                    aria-label={collapsed ? text : undefined}
                    className={({ isActive }) =>
                      clsx(
                        'flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors',
                        // The most-used control in the app, at 36px on every one of
                        // the 26 pages, and 34px once the sidebar folds to its rail.
                        // The rows are 8px apart at 44px instead of 36px and the nav
                        // already scrolls (`overflow-y-auto`), so the list lengthens
                        // rather than crowds, in the drawer and in the rail alike.
                        'pointer-coarse:min-h-11',
                        // `w-full` because the entry is no longer a block-level child
                        // of the column: folded it sits inside `RailTip`'s wrapper,
                        // which lays its child out in a row, and a row's items are as
                        // wide as their contents. Without it the target, and the pill
                        // the active entry is painted in, shrink to the 18px icon.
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
                /* The one entry of this list that opens a level of its own: the wealth
                   categories, which used to be a rail beside the content of /patrimoine and
                   are nested under the entry they belong to now. */
                if (to === ACCOUNTS_PATH && !collapsed) {
                  /* The one entry of this list that carries a level of its own, so the
                     one that gets a handle of its own. The rule is the section headers':
                     what is named folds, and what holds the current route is drawn open
                     whatever the stored state says — a reader inside their PEA never has
                     to unfold the list to see where they are. */
                  /* Two states, and keeping them apart is the whole of this block.

                     `chosen` is what the reader decided and what persists: absent means
                     they never touched it, and the group is open. `inside` is an override
                     drawn on top while the route is in this section, so a reader who
                     folded the categories still sees where they are when they open one —
                     and finds them folded again on the way out.

                     The override must not become the choice. With the handle drawn while
                     the override held, pressing it wrote "folded" and moved nothing on
                     screen, and the group then shut by itself the moment the reader
                     navigated away, which reads as a fold nobody asked for. So the handle
                     is not drawn while the override holds: a control that cannot change
                     what is on screen is worse than no control, which is the rule this
                     screen already applies to a block over nothing. */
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
                            /* Same drawing, same size, same column as the section headers'
                             caret: one fold gesture, drawn once. What tells the two apart
                             is what they are attached to — an uppercase label is a
                             section, a link with its own mark is an entry — and not a
                             second kind of handle.

                             `justify-end` is what holds the column: the coarse-pointer
                             floor widens this box to 44px, and left to itself the caret
                             stayed at the box's left, 24px away from the headers' one. */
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
 * The categories of the wealth section, nested one level in.
 *
 * Read off the reader's own accounts, exactly as `accountsRail` reads them, so a reader
 * who buys their first bitcoin gains the entry on the same render. Only the categories:
 * the accounts under them would be thirteen more rows in a column that already scrolls.
 */
function NestedCategories({ onNavigate }: { onNavigate?: () => void }) {
  const { data: accounts } = useQuery({
    queryKey: ['accounts'],
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  /* `Array.isArray` and not `?? []`: this list is the skeleton of every screen, and an
     answer that is not the array expected here must leave the reader their navigation
     rather than take the whole shell down with it. */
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
        /* Always the category, never the one account inside it.
           This entry led straight to that account while a category held only one -- same
           name, same figure, same curve, so the category page was a stop with nothing on
           it. What that cost was measured by walking the sidebar: the link said "Comptes
           courants" and the screen it opened said "Compte courant", "Pierre-papier"
           opened "SCPI Pierre Tranquille", and which of the two happened depended on how many
           accounts the reader had. A destination that changes shape with the data is one
           the reader cannot learn, so the entry names a category and opens that
           category. */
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
        /* The accounts are NOT nested under their category, and that is measured rather
           than assumed: with the thirteen of a full demonstration the drawer went from
           1 089 px to 1 503 px for 583 px of screen, and the sidebar's own list from
           797 px to 1 136 for 639. The categories alone are what fits. */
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
      // The one thing this button owed a reader and did not say: that it opens
      // something, and whether that something is open (WCAG 4.1.2). Everything else
      // here is a disclosure written the same way and already saying it.
      aria-expanded={menuOpen}
      // Folded, the button is one letter in a circle, and "B" is not the name of an
      // account. The name the rail's card draws is the name the button carries, for
      // the reason the navigation entries above give.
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
          {/* The name gives way (ellipsis) rather than the chip, and the
                  spacer pushes the chip and the mark to the right whatever the
                  name's length. The chip sits just left of the mark, so the mark
                  stays the button's outermost affordance; neither of them shrinks,
                  so a long name ellipsises instead of squashing it.

                  The mark is three dots and not a caret: a caret is the drawing of a
                  fold, and this button folds nothing — it opens five actions on the
                  account. With the folds of this sidebar aligned in one right-hand
                  column, a caret here read as a fifth fold. Three dots is the convention
                  for "more actions", and it does not turn: there is no open and closed
                  state to draw, only a menu that is or is not on screen. */}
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
 * `md` up to, and not including, its `lg`. That is the tablet in portrait, and the phone in
 * landscape.
 *
 * Written in rem and as `not (min-width: …)`, for two reasons. The units are the ones
 * Tailwind states its own breakpoints in, so a reader who enlarges their default font size
 * moves this line exactly where it moves `md:flex`'s. And negating the upper bound leaves no
 * gap at a fractional viewport width, which `max-width: 1023px` would: 1023.5 px is a real
 * width on a scaled display, and it belongs on the narrow side of the same line `lg` draws.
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
 * The sidebar appears at `md`, which is 768 px, and it kept its 248 px there: a tablet in
 * portrait was left 520 px of content for pages drawn for far more, and ten families of
 * text were measurably cut, amounts losing their € among them. The narrow rail already
 * exists and carries the same navigation in 72 px, so it is the better default at that
 * width — worth 176 px of content, where the widest of those cuts was 142 px.
 *
 * A default is not a choice, though, and the two have to be told apart. `sidebarCollapsed`
 * is absent from the store until the reader works the toggle; once it is there it wins at
 * every width, so a reader who opens the sidebar at 800 px keeps it open, and one who opens
 * it at their desk does not find it folded on returning. Only the never-chosen case reads
 * the viewport, and above `lg` that answers false, which is what it always was.
 */
function useSidebarCollapsed(): [boolean, (next: boolean) => void] {
  // Follows the account, seeded from the same `badlen-sidebar` key it always used so the
  // sidebar opens in the state it was left in, on the very first paint.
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
         * Two ways in besides hovering, and the rail default is what makes them matter:
         * this is now the only way back to the wide sidebar between md and lg, and that
         * band is the tablet and the phone in landscape, where there is no pointer to
         * hover with. Tailwind compiles `group-hover:` under `@media (hover: hover)`, so
         * on a touch screen the reveal never fires and the control would stay at opacity
         * 0 — invisible, yet still taking the tap. `pointer-coarse:` shows it outright
         * there, and `focus-visible:` does the same for the keyboard, which could reach it
         * by tab and see nothing either. */}
        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? t('menu.expand') : t('menu.collapse')}
          // 24px of button, and the one control here whose floor is a pointer query
          // rather than a width. It is only ever shown to a coarse pointer or to the
          // keyboard, so `pointer-coarse:` reaches exactly the readers who have to
          // hit it, and it is the same query the reveal above already turns on. The
          // offset moves with the size so the circle stays centred on the sidebar
          // edge, and the chevron inside keeps its 14px.
          className="absolute -right-3 top-8 z-10 grid h-6 w-6 place-items-center rounded-full border border-line-strong bg-surface text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 hover:text-ink focus-visible:opacity-100 pointer-coarse:-right-[22px] pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:opacity-100"
        >
          <IconChevronLeft
            width={14}
            height={14}
            className={clsx('transition-transform', collapsed && 'rotate-180')}
          />
        </button>

        <div className={clsx('flex items-center gap-2 px-2', collapsed && 'justify-center px-0')}>
          {/* 32 by 16px once the sidebar is a rail: the "B" is the whole target, and
              it is the way home from every page. The variant carries the display too,
              so under a fine pointer the anchor is the `inline-block` it always was. */}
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
        {/* The 24px that used to sit under the add button now sits under this block:
            what the spacing separates is the shell's own header from the list of
            places, and the add button was only ever the last thing inside that
            header. Folded, the rail never had it, and `NavList`'s own `mt-6` is what
            answers there. */}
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
            {/* The wordmark is a link home and was 28px of it. The baseline that
                sets the brand dot against the word moves to an inner span so the
                link itself can be a 44px box: aligning to the baseline inside a
                taller box would have pinned the pair to the top edge. The drawer
                only exists below `md`, so this box is never drawn on a desktop and
                needs no breakpoint of its own. */}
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
          {/* Hamburger on the left, where the drawer slides in from. */}
          {/* The bar is `md:hidden`, so everything in it is a thumb target by
              construction and takes the 44px floor outright rather than under a
              breakpoint. The icon keeps its 22px and its 8px of padding; only the
              box around it grows, and `justify-center` is what holds the glyph
              where it already sat. */}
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
          {/* Above the route and outside its error boundary, so the one sentence about
              the server outliving the page it was noticed on survives a route change
              and a thrown render alike. */}
          <ServerOutageBanner />
          <RouteErrorBoundary resetKey={location.pathname}>
            {/* Nothing drawn while a page's code is on the wire, and that is a decision.
                This used to be a heading and three cards, the same four blocks for every
                route, and no page of the app opens like that: every cold load showed a
                layout that the page, then its skeleton, then its data each replaced with
                another. What is known before the code arrives is not the page's shape, so
                nothing claims one; the page's own skeleton (`ghost/GhostPage.tsx`) takes
                over as soon as its code is in, and a screen reader is told from the first
                frame that something is coming. */}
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
      {/* The one line saying the server is serving a newer build than this page. Out of
          the layout flow for the same reason, and below the dialogs rather than above
          them: it must never land over a form somebody is filling in. */}
      <UpdateNotice />
    </div>
  );
}

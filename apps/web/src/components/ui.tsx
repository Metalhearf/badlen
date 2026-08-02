import { clsx } from 'clsx';
import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { NavLink, useMatch } from 'react-router';
import { Money } from '../lib/privacy';
import { isoToFr, frToIso } from '../lib/date';
import { IconCaretUp, IconCheck, IconEye, IconEyeOff } from './icons';
import { InfoDot } from './HoverCard';
import { useTranslation } from 'react-i18next';

export function Button({
  variant = 'primary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' }) {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-[var(--radius-sm)] px-4 py-2.5 text-sm font-medium',
        'transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-brand text-paper hover:brightness-110 active:brightness-95',
        variant === 'outline' && 'border border-line-strong text-ink hover:bg-surface-2',
        variant === 'ghost' && 'text-ink-soft hover:bg-surface-2 hover:text-ink',
        className,
      )}
      {...props}
    />
  );
}

/**
 * Shared "folder" tab bar: bordered tabs sitting on a base line, the active one
 * filled and connected to the content below. One consistent pattern for both
 * URL-driven tabs (pass `to`) and state-driven tabs (pass `active`/`onSelect`).
 * Scrolls horizontally when the tabs overflow (mobile-friendly).
 *
 * The base line lives on an outer wrapper and the scrolling happens one level in,
 * and that split is the whole reason the wrapper exists. When the scroller also
 * carried the line, the tabs' `-mb-px` (what makes the active one cover it) left
 * one pixel of content below the scrollport, and `overflow-x: auto` turns the
 * other axis from `visible` into `auto`: that one pixel was permanently
 * scrollable, so a system with classic scrollbars drew a vertical bar next to
 * seven tabs that fit with 361 px to spare. Pulling the line out lets the
 * scroller end exactly where its tabs end, so it only ever scrolls when the tabs
 * genuinely do not fit, which at 1366 px they do and at 390 px they do not.
 */
export interface TabItem<T extends string> {
  key: T;
  label: string;
  to?: string;
  end?: boolean;
}
const folderTab = (isActive: boolean) =>
  clsx(
    'shrink-0 rounded-t-[var(--radius-sm)] border border-line px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors',
    isActive
      ? 'border-b-transparent bg-surface text-ink'
      : 'bg-surface-2 text-ink-soft hover:text-ink',
  );
export function TabsBar<T extends string>({
  items,
  active,
  onSelect,
  className,
}: {
  items: TabItem<T>[];
  active?: T;
  onSelect?: (key: T) => void;
  className?: string;
}) {
  return (
    <div className={clsx('border-b border-line', className)}>
      <div role="tablist" className="-mb-px flex gap-1 overflow-x-auto">
        {items.map((it) =>
          it.to != null ? (
            <TabLink key={it.key} item={it} styleFor={folderTab} />
          ) : (
            <button
              key={it.key}
              type="button"
              role="tab"
              aria-selected={active === it.key}
              onClick={() => onSelect?.(it.key)}
              className={folderTab(active === it.key)}
            >
              {it.label}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

/**
 * One URL-driven tab. Split out of the bars above for one reason: `aria-selected`
 * is what a `role="tab"` says about itself, and `NavLink` only offers its active
 * state to `className` and to a child function, neither of which can put an
 * attribute on the anchor. `useMatch` is the same matcher NavLink runs, given the
 * same `end`, so the attribute and the styling cannot disagree.
 */
function TabLink<T extends string>({
  item,
  styleFor,
}: {
  item: TabItem<T>;
  styleFor: (isActive: boolean) => string;
}) {
  const match = useMatch({ path: item.to!, end: item.end ?? false });
  return (
    <NavLink
      to={item.to!}
      end={item.end}
      role="tab"
      aria-selected={match != null}
      className={({ isActive }) => styleFor(isActive)}
    >
      {item.label}
    </NavLink>
  );
}

export function TextField({
  label,
  id,
  className,
  trailing,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  /**
   * Decoration pinned inside the trailing edge of the field, alongside the
   * reveal toggle and the stepper below. It never takes the pointer, so it can
   * sit over text without becoming a target.
   */
  trailing?: ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const { t } = useTranslation('common');
  const isNumber = props.type === 'number';
  // Password fields get a reveal toggle and a Caps Lock warning.
  const isPassword = props.type === 'password';
  const [reveal, setReveal] = useState(false);
  const [caps, setCaps] = useState(false);
  const inputType = isPassword ? (reveal ? 'text' : 'password') : props.type;
  const trackCaps = isPassword
    ? (e: { getModifierState: (k: 'CapsLock') => boolean }) =>
        setCaps(e.getModifierState('CapsLock'))
    : undefined;

  // Themed stepper: use the input's native step logic (respects step/min/max) then
  // fire an `input` event through the native value setter so controlled React
  // fields (value/onChange) and uncontrolled ones (FormData) both update.
  const step = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    if (dir === 1) el.stepUp();
    else el.stepDown();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(el, el.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  };

  return (
    <label htmlFor={id} className="block">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
      </span>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          className={clsx(
            'w-full rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink',
            'placeholder:text-ink-faint focus:border-brand focus:outline-none',
            isNumber && 'no-spinner pr-9',
            isPassword && 'pr-10',
            className,
          )}
          {...props}
          type={inputType}
          onKeyUp={(e) => {
            trackCaps?.(e);
            props.onKeyUp?.(e);
          }}
          onKeyDown={(e) => {
            trackCaps?.(e);
            props.onKeyDown?.(e);
          }}
          onBlur={(e) => {
            if (isPassword) setCaps(false);
            props.onBlur?.(e);
          }}
        />
        {isPassword && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={reveal ? t('password.hide') : t('password.show')}
            onClick={() => setReveal((v) => !v)}
            className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-ink-faint hover:bg-surface-2 hover:text-ink"
          >
            {reveal ? <IconEyeOff width={16} height={16} /> : <IconEye width={16} height={16} />}
          </button>
        )}
        {trailing && (
          <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center">
            {trailing}
          </span>
        )}
        {isNumber && (
          <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 flex-col">
            <button
              type="button"
              tabIndex={-1}
              aria-label="+"
              onClick={() => step(1)}
              className="flex h-3.5 w-5 items-center justify-center rounded-t-[3px] text-ink-faint hover:bg-surface-2 hover:text-ink"
            >
              <IconCaretUp width={12} height={12} />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="-"
              onClick={() => step(-1)}
              className="flex h-3.5 w-5 items-center justify-center rounded-b-[3px] text-ink-faint hover:bg-surface-2 hover:text-ink"
            >
              <IconCaretUp width={12} height={12} className="rotate-180" />
            </button>
          </div>
        )}
      </div>
      {isPassword && caps && (
        <span className="mt-1.5 block text-xs text-gold">{t('password.capsLock')}</span>
      )}
    </label>
  );
}

/** A two-factor code is always this long, wherever it is asked for. */
const CODE_LENGTH = 6;

/**
 * The six-digit two-factor code: signing in, and turning the second factor on or
 * off in the settings. One field, so the same thing looks the same everywhere.
 *
 * It owns the normalising, which is the point of having it: the strip has to run
 * before the slice, and a `maxLength` alongside it would apply to the raw pasted
 * text and eat a character out of "123 456" before the strip ever sees it. That
 * is one rule to get right here rather than at three call sites.
 *
 * No `name` either: Firefox keys its form history on it and would offer a
 * dropdown of codes that are spent by definition.
 *
 * The sixth digit landing settles the border and the digits toward --positive and
 * fades in a check at the trailing edge. That moment is the only success the field
 * itself can know: the server's verdict is followed by a navigation, so a cue shown
 * there would not be seen. The check is there because a cue carried by hue alone is
 * no cue at all for a reader who cannot tell the hue apart.
 */
export function CodeField({
  id,
  label,
  value,
  onChange,
  autoFocus,
  required,
  placeholder,
  invalid,
  describedBy,
}: {
  id: string;
  label: string;
  value: string;
  /** Receives the normalised code: digits only, never longer than six. */
  onChange: (code: string) => void;
  autoFocus?: boolean;
  required?: boolean;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const complete = value.length === CODE_LENGTH;
  return (
    <TextField
      id={id}
      label={label}
      className={clsx('field-code', complete && 'is-complete')}
      trailing={
        <IconCheck
          aria-hidden
          width={16}
          height={16}
          className={clsx('field-code-check', complete && 'is-complete')}
        />
      }
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern={`\\d{${CODE_LENGTH}}`}
      required={required}
      autoFocus={autoFocus}
      placeholder={placeholder}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
    />
  );
}

/**
 * Date input shown in EU/FR order (DD/MM/YYYY) regardless of browser locale.
 * `value` is ISO (YYYY-MM-DD); `onChange` receives ISO ('' when incomplete).
 *
 * The order is fixed, the way it is named is not: the placeholder spells the pattern
 * out with the letters of the reader's language, `JJ/MM/AAAA` or `DD/MM/YYYY`. It was
 * the French literal for every reader until it was seen in an English browser, and no
 * call site passes one of its own, so all ten date fields said the same French thing.
 */
export function DateField({
  id,
  label,
  value,
  onChange,
  onBlur,
  placeholder,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (iso: string) => void;
  onBlur?: () => void;
  placeholder?: string;
}) {
  const { t } = useTranslation('common');
  const [text, setText] = useState(isoToFr(value));
  useEffect(() => {
    setText(isoToFr(value));
  }, [value]);
  return (
    <TextField
      id={id}
      label={label}
      inputMode="numeric"
      placeholder={placeholder ?? t('date.pattern')}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(frToIso(e.target.value) ?? '');
      }}
      onBlur={onBlur}
    />
  );
}

export function Card({
  className,
  children,
  id,
}: {
  className?: string;
  children: ReactNode;
  /** Set only when the card is a link target, so a fragment can land on it. */
  id?: string;
}) {
  return (
    <div
      id={id}
      className={clsx(
        'rounded-card border border-line bg-surface p-5 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A small spinning ring, sized to the current font. For inline button busy states. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-hidden
      className={clsx(
        'inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent',
        className,
      )}
    />
  );
}

/** An animated loading indicator (spinning ring + optional label). */
export function Loading({ label, className }: { label?: string; className?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={clsx('flex items-center gap-3 py-10 text-sm text-ink-faint', className)}
    >
      <Spinner />
      {label && <span>{label}</span>}
    </div>
  );
}

/** A shimmering placeholder block. Compose several to sketch a loading layout. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton rounded-[var(--radius-sm)]', className)} />;
}

/** A card-shaped skeleton: a short label line and a larger value line. */
export function CardSkeleton({ className, lines = 2 }: { className?: string; lines?: number }) {
  return (
    <Card className={className}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-7 w-40" />
      {Array.from({ length: Math.max(0, lines - 1) }).map((_, i) => (
        <Skeleton key={i} className="mt-3 h-3 w-full" />
      ))}
    </Card>
  );
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Themed dropdown replacing the native <select>, so the popover matches the
 * site (surface, borders, brand accent) instead of the OS widget. Closes on
 * outside click; `buttonClassName` lets callers restyle the trigger (e.g. the
 * large display variant used for net/gross).
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  buttonClassName,
  align = 'left',
  ariaLabel,
  fullWidth = false,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SelectOption<T>[];
  buttonClassName?: string;
  align?: 'left' | 'right';
  ariaLabel?: string;
  fullWidth?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <div className={clsx('relative', fullWidth ? 'block w-full' : 'inline-block')}>
      <button
        type="button"
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          buttonClassName ??
            (fullWidth
              ? 'flex w-full items-center justify-between gap-1.5 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink'
              : 'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-line-strong bg-surface px-3 py-2 text-sm text-ink-soft hover:text-ink'),
        )}
      >
        <span className="truncate">{current?.label ?? value}</span>
        <IconCaretUp
          width={13}
          height={13}
          className={clsx('shrink-0 transition-transform', !open && 'rotate-180')}
        />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            role="listbox"
            className={clsx(
              'absolute z-20 mt-1 max-h-72 min-w-[11rem] overflow-auto rounded-[var(--radius-sm)] border border-line bg-surface p-1 shadow-[var(--shadow-card)]',
              align === 'right' ? 'right-0' : 'left-0',
            )}
          >
            {options.map((o) => (
              <button
                key={o.value}
                type="button"
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                className={clsx(
                  'flex w-full items-center rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-sm transition-colors',
                  o.value === value
                    ? 'bg-surface-2 font-medium text-ink'
                    : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function Chip({
  active,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      className={clsx(
        'rounded-full px-3 py-1 text-xs font-medium tabular-nums transition-colors',
        active ? 'bg-ink text-paper' : 'text-ink-soft hover:bg-surface-2',
        className,
      )}
      {...props}
    />
  );
}

/**
 * KPI tile shared by the Performance metrics grid and the Positions summary.
 * `card` renders it as a standalone Card (bigger), otherwise a bordered box
 * that sits inside a grid. `info` adds a small "i" bubble with a hover tooltip.
 */
export function StatTile({
  label,
  value,
  valueClass = 'text-ink',
  sub,
  subClass,
  info,
  card = false,
  large = false,
  money = false,
}: {
  label: string;
  value: string;
  valueClass?: string;
  sub?: string;
  subClass?: string;
  info?: string;
  card?: boolean;
  large?: boolean;
  money?: boolean; // blur the value in privacy mode (euro amount)
}) {
  const body = (
    <>
      <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {label}
        {info && <InfoDot text={info} title={label} />}
      </p>
      <p
        className={clsx(
          'font-display tracking-tight tnum',
          // Euro amounts are unbreakable (fr-FR uses non-breaking thousands
          // separators), so a big number can bleed past a narrow tile. Scale the
          // value to the tile's own width with container queries: full size when
          // there is room, smaller steps when the tile gets tight.
          large
            ? 'text-lg @[12rem]:text-xl @[15rem]:text-2xl @[19rem]:text-3xl'
            : 'text-lg @[11rem]:text-xl @[14rem]:text-2xl',
          !card && 'mt-1.5',
          valueClass,
        )}
      >
        {money ? <Money>{value}</Money> : value}
      </p>
      {sub && (
        <p className={clsx('text-xs tnum', !card && 'mt-0.5', subClass ?? valueClass)}>{sub}</p>
      )}
    </>
  );
  return card ? (
    <Card className="@container animate-rise flex min-w-0 flex-col gap-2">{body}</Card>
  ) : (
    <div className="@container min-w-0 rounded-[var(--radius-sm)] border border-line bg-surface-2 p-3.5">
      {body}
    </div>
  );
}

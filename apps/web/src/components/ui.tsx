import { clsx } from 'clsx';
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { Link, NavLink, useMatch } from 'react-router';
import { Money, MoneyText, useMasking } from '../lib/privacy';
import {
  dateInputPattern,
  dateRefusal,
  readDateInput,
  renderDateInput,
  spellDate,
} from '../lib/date';
import { useDateFormat, type DateFormat } from '../lib/preferences';
import { decimalNumber } from '../lib/decimal';
import { foldForSearch } from '../lib/categoryTree';
import { activeLocale, formatNumber } from '../lib/format';
import { useDelayedFlag } from '../lib/useDelayedFlag';
import { useScrollFade } from '../lib/useScrollFade';
import { useEscapeLayer } from '../lib/useEscapeLayer';
import { useAnchoredPopover } from '../lib/useAnchoredPopover';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCaretUp,
  IconCheck,
  IconEye,
  IconEyeOff,
  IconFunnel,
} from './icons';
import { InfoDot } from './HoverCard';
import { ConfirmDialog } from './ConfirmDialog';
import { useTranslation } from 'react-i18next';

/** Below `md`, where a dialog is a sheet docked at the bottom of the screen. */
const SHEET = '(width < 48rem)';

/** What the reader can change in a dialog, as one string to compare with what it was. */
function formState(node: HTMLElement) {
  const fields = node.querySelectorAll<HTMLElement>(
    'input, select, textarea, [aria-haspopup=listbox], [aria-pressed], [aria-checked]',
  );
  return [...fields]
    .map((el) => {
      if (el instanceof HTMLInputElement) return `${el.value}${el.checked}`;
      if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return el.value;
      return `${el.textContent}${el.getAttribute('aria-pressed')}${el.getAttribute('aria-checked')}`;
    })
    .join('\u0000');
}

/**
 * Every modal dialog: a native `<dialog>` shown with `showModal`, so the page behind is
 * inert, `Tab` stays inside and the focus goes back to the opener on its own. The dialog
 * is the backdrop and the scroller; the centring sits on an inner `min-h-full` box because
 * a centred item taller than its scroller overflows above the top. Name it with
 * `aria-labelledby` or `aria-label`.
 *
 * Below `md` the panel is a sheet docked at the bottom, its `.dialog-actions` row held in
 * reach (index.css), and pulling its grip down dismisses it too.
 *
 * `Escape`, a press beside the panel, a `data-dismiss` button and the system's back gesture
 * dismiss it, after a confirmation once a field differs from what it held at the reader's
 * first touch.
 */
export function DialogShell({
  onClose,
  children,
  ...name
}: {
  onClose: () => void;
  children: ReactNode;
  'aria-labelledby'?: string;
  'aria-label'?: string;
}) {
  const { t } = useTranslation('common');
  const shell = useRef<HTMLDialogElement>(null);
  const before = useRef<string | null>(null);
  const pressed = useRef<EventTarget | null>(null);
  const [asking, setAsking] = useState(false);
  const dismiss = () => {
    const node = shell.current;
    if (node && before.current !== null && formState(node) !== before.current) setAsking(true);
    else onClose();
  };
  useEscapeLayer(true, dismiss);

  // The sheet's grip, on a phone: it follows the finger down, and a pull past a third of the
  // panel or a flick dismisses the dialog; anything less puts it back.
  const drag = useRef<{ from: number; at: number; t: number; v: number } | null>(null);
  const follow = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    d.v = (e.clientY - d.at) / Math.max(1, e.timeStamp - d.t);
    d.at = e.clientY;
    d.t = e.timeStamp;
    e.currentTarget.parentElement!.style.transform = `translateY(${Math.max(0, d.at - d.from)}px)`;
  };
  const release = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const sheet = e.currentTarget.parentElement!;
    const pulled = d.at - d.from;
    if (pulled > sheet.lastElementChild!.getBoundingClientRect().height / 3 || d.v > 0.5) {
      dismiss();
    }
    // Still open once React has answered (a confirmation, or too short a pull): back to rest.
    setTimeout(() => {
      if (!sheet.isConnected || !sheet.style.transform) return;
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const back = [{ transform: sheet.style.transform }, { transform: 'none' }];
      sheet.style.transform = '';
      sheet.animate?.(back, { duration: still ? 0 : 200, easing: 'ease-out' });
    });
  };

  useLayoutEffect(() => {
    const node = shell.current!;
    node.showModal();
    // The dialog itself rather than its first control: its name is heard, nothing is picked.
    node.focus();
    return () => {
      const sheet = node.firstElementChild as HTMLElement | null;
      const panel = sheet?.lastElementChild;
      const scrolled = [node.scrollTop, panel?.scrollTop ?? 0];
      const height = panel?.getBoundingClientRect().height ?? 0;
      // The confirmation inside first: while it is modal, the opener is inert and refuses the focus.
      for (const inner of node.querySelectorAll('dialog')) inner.close();
      node.close();
      // The opener a closing dialog hands the focus back to can be gone by then (a deleted
      // row): the focus would fall to the page's root and the keyboard start over from the top.
      requestAnimationFrame(() => {
        if (node.isConnected) return;
        const at = document.activeElement;
        if (!at || at === document.body)
          document.getElementById('main')?.focus({ preventScroll: true });
      });
      if (typeof node.animate !== 'function' || !panel) return;
      // Still in the page after the commit: StrictMode's rehearsal, not a close. Otherwise a
      // copy walks the way in backwards, in the top layer over whatever dialog is left.
      queueMicrotask(() => {
        if (node.isConnected) return;
        const ghost = document.createElement('div');
        ghost.popover = 'manual';
        ghost.inert = true;
        ghost.className = node.className;
        ghost.append(...node.cloneNode(true).childNodes);
        const copy = ghost.firstElementChild as HTMLElement | null;
        document.body.append(ghost);
        ghost.showPopover();
        ghost.scrollTop = scrolled[0]!;
        if (copy?.lastElementChild) copy.lastElementChild.scrollTop = scrolled[1]!;
        const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const docked = matchMedia(SHEET).matches;
        const timing = {
          duration: docked ? 200 : 150,
          easing: 'ease-in',
          fill: 'forwards',
        } as const;
        const to = still ? 'none' : `translateY(${docked ? height : 8}px)`;
        copy?.animate({ transform: [copy.style.transform || 'none', to] }, timing);
        void ghost.animate({ opacity: [1, 0] }, timing).finished.finally(() => ghost.remove());
      });
    };
  }, []);
  return (
    <dialog
      ref={shell}
      {...name}
      tabIndex={-1}
      data-dialog-shell
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-y-auto overscroll-contain bg-[var(--scrim)] p-0 text-ink backdrop:bg-transparent"
      // The browser's close request (Escape reaches here only if no layer took it first).
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onKeyDownCapture={() => (before.current ??= formState(shell.current!))}
      onPointerDownCapture={(e) => {
        before.current ??= formState(shell.current!);
        pressed.current = e.target;
      }}
      // A change with no key or press before it (autofill, a test) counts as a change.
      onChange={() => (before.current ??= '')}
      onClick={(e) => {
        const beside = (el: EventTarget | null) =>
          el === e.currentTarget || el === e.currentTarget.firstElementChild;
        if (beside(e.target) && beside(pressed.current)) dismiss();
        // A close button asks too; only a Cancel discards without a word.
        else if ((e.target as Element).closest('[data-dismiss]')) dismiss();
      }}
    >
      <div className="flex min-h-full items-center justify-center p-4 max-md:flex-col max-md:items-stretch max-md:justify-end max-md:p-0 max-md:pt-10">
        <div
          aria-hidden
          className="relative z-10 -mb-6 flex h-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-t-2xl border border-b-0 border-line bg-surface before:absolute before:inset-x-0 before:-top-4 before:bottom-0 md:hidden"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            drag.current = { from: e.clientY, at: e.clientY, t: e.timeStamp, v: 0 };
          }}
          onPointerMove={follow}
          onPointerUp={release}
          onPointerCancel={release}
        >
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>
        {children}
      </div>
      {asking && (
        <ConfirmDialog
          title={t('discard.title')}
          body={t('discard.body')}
          confirmLabel={t('discard.confirm')}
          cancelLabel={t('discard.keep')}
          busy={false}
          onConfirm={onClose}
          onCancel={() => setAsking(false)}
        />
      )}
    </dialog>
  );
}

/**
 * `size` is a prop, not a padding class in `className`: both would share a Tailwind layer
 * and the stylesheet order, not the caller, would pick the winner.
 */
export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  busy = false,
  className,
  onClick,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'ghost' | 'danger';
  size?: 'md' | 'sm';
  /** Refuses a second press without `disabled`, which would drop the focus to the body. */
  busy?: boolean;
  /** `ButtonHTMLAttributes` does not carry a `ref`. */
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center rounded-[var(--radius-sm)] font-medium pointer-coarse:min-h-9',
        size === 'md' && 'gap-2 px-4 py-2.5 text-sm',
        size === 'sm' && 'gap-1.5 px-3 py-2 text-xs',
        'transition-[color,background-color,outline-color,filter,opacity] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        'disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'primary' && 'bg-brand text-paper hover:brightness-110 active:brightness-95',
        variant === 'outline' &&
          'field-border control-fill border bg-surface text-ink hover:bg-surface-2 hover:bg-none',
        variant === 'ghost' && 'text-ink-soft hover:bg-surface-2 hover:text-ink',
        // Grey hover: a wash of its own ink would not clear 4.5:1 on every palette.
        variant === 'danger' && 'text-negative hover:bg-surface-2',
        'aria-disabled:cursor-progress aria-disabled:opacity-70',
        className,
      )}
      type={type}
      aria-disabled={busy || undefined}
      onClick={(e) => {
        if (busy) return e.preventDefault();
        onClick?.(e);
      }}
      {...props}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export interface TabItem<T extends string> {
  key: T;
  label: ReactNode;
  to?: string;
  end?: boolean;
  /** Draws a rule before this entry; honoured only by the `wrap` rail. */
  startsGroup?: boolean;
  /** Writes a family name before this entry; honoured only by the `grid` rail. */
  groupLabel?: string;
}
/** One entry of the rail, and what a tab of the bar draws below `sm`. */
const railTab = (isActive: boolean) =>
  clsx(
    'flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors',
    // The touch floor follows the pointer, not a width: see touchFloor.test.ts.
    'pointer-coarse:min-h-9',
    isActive ? 'bg-brand-soft font-medium text-brand' : 'text-ink-soft hover:bg-surface-2',
  );
/** The rail entry on a phone, a folder tab from `sm` up; each `sm:` overrides one utility above. */
const barTab = (isActive: boolean) =>
  clsx(
    railTab(isActive),
    'sm:inline-flex sm:shrink-0 sm:justify-center sm:rounded-b-none sm:border sm:border-line sm:px-4 sm:font-medium sm:whitespace-nowrap',
    // `tab-seam`: the unlayered border rule in index.css beats `sm:border-b-transparent`.
    isActive ? 'tab-seam sm:bg-surface sm:text-ink' : 'sm:bg-surface-2 sm:hover:text-ink',
  );
/** The arrow keys of the ARIA tab and listbox patterns, wrapping at both ends. */
function moveAmong(e: KeyboardEvent<HTMLElement>, tabs: (HTMLElement | null)[]) {
  const at = tabs.findIndex((el) => el === document.activeElement);
  if (at < 0) return;
  const step =
    e.key === 'ArrowDown' || e.key === 'ArrowRight'
      ? 1
      : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
        ? -1
        : 0;
  const to =
    step !== 0
      ? (at + step + tabs.length) % tabs.length
      : e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? tabs.length - 1
          : -1;
  if (to < 0) return;
  e.preventDefault();
  tabs[to]?.focus();
}

/** Folder tabs on a base line: URL-driven (`to`) or state-driven (`active`/`onSelect`). */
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
  const links = useRef<(HTMLAnchorElement | null)[]>([]);
  return (
    // The base line sits on this wrapper: on the scrolling row, `-mb-px` would leave a
    // pixel that makes `overflow-x: auto` draw a vertical scrollbar.
    <div className={clsx('sm:border-b sm:border-line', className)}>
      <div
        role="tablist"
        onKeyDown={(e) => moveAmong(e, links.current)}
        className={clsx(
          'grid sm:-mb-px sm:flex sm:gap-1 sm:overflow-x-auto',
          items.length <= 3
            ? 'auto-cols-fr grid-flow-col gap-0.5 rounded-[var(--radius-sm)] bg-surface-2 p-0.5 sm:rounded-none sm:bg-transparent sm:p-0 max-sm:[&>*]:justify-center max-sm:[&>*]:px-1.5 max-sm:[&>*]:text-center'
            : 'grid-cols-2 gap-1',
        )}
      >
        {items.map((it, i) =>
          it.to != null ? (
            <TabLink
              key={it.key}
              item={it}
              styleFor={barTab}
              ref={(el) => {
                links.current[i] = el;
              }}
            />
          ) : (
            <button
              key={it.key}
              type="button"
              role="tab"
              aria-selected={active === it.key}
              onClick={() => onSelect?.(it.key)}
              className={barTab(active === it.key)}
            >
              {it.label}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

type RailLayout = 'grid' | 'wrap';

/**
 * `grid`: two columns on a phone, a column from `sm`. `wrap`: wrapping chips until `xl`,
 * for a panel holding a table that cannot spare the column's width.
 */
const RAIL_LAYOUTS: Record<RailLayout, string> = {
  grid: 'grid shrink-0 grid-cols-2 gap-1 sm:flex sm:w-52 sm:flex-col sm:gap-0.5',
  wrap: 'flex flex-wrap gap-1 xl:w-52 xl:shrink-0 xl:flex-col xl:flex-nowrap xl:gap-0.5',
};

/**
 * A column of tabs beside the content. Arrow keys move focus without following the link,
 * since each entry is a route and activation would push a history entry per press.
 */
export function TabsRail<T extends string>({
  items,
  label,
  layout = 'grid',
  className,
}: {
  items: TabItem<T>[];
  /** Needed when the panel holds a second tablist, or the two cannot be told apart. */
  label?: string;
  layout?: RailLayout;
  className?: string;
}) {
  const links = useRef<(HTMLAnchorElement | null)[]>([]);

  return (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation="vertical"
      onKeyDown={(e) => moveAmong(e, links.current)}
      className={clsx(RAIL_LAYOUTS[layout], className)}
    >
      {items.map((it, i) => (
        <Fragment key={it.key}>
          {it.startsGroup && layout === 'wrap' && (
            <div
              role="presentation"
              className="max-xl:mx-1 max-xl:w-px max-xl:self-stretch max-xl:bg-line xl:my-1 xl:border-t xl:border-line"
            />
          )}
          {/* Hidden: a tablist may own only tabs, and each entry already names itself. */}
          {it.groupLabel != null && layout === 'grid' && (
            <div
              role="presentation"
              aria-hidden="true"
              className="px-3 pt-4 pb-1 text-xs font-medium uppercase tracking-wider text-ink-faint first:pt-0 max-sm:col-span-2"
            >
              {it.groupLabel}
            </div>
          )}
          <TabLink
            item={it}
            styleFor={railTab}
            id={`tab-${it.key}`}
            ref={(el) => {
              links.current[i] = el;
            }}
          />
        </Fragment>
      ))}
    </div>
  );
}

/**
 * One URL-driven tab. `NavLink` cannot put `aria-selected` on the anchor, so `useMatch`
 * runs the same matcher for it.
 */
function TabLink<T extends string>({
  item,
  styleFor,
  id,
  ref,
}: {
  item: TabItem<T>;
  styleFor: (isActive: boolean) => string;
  id?: string;
  /** Turns on the roving tabindex. */
  ref?: Ref<HTMLAnchorElement>;
}) {
  const selected = useMatch({ path: item.to!, end: item.end ?? false }) != null;
  return (
    <NavLink
      ref={ref}
      id={id}
      to={item.to!}
      end={item.end}
      role="tab"
      aria-selected={selected}
      tabIndex={ref && !selected ? -1 : undefined}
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
  info,
  mark,
  error,
  dense = false,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  /** Why the last submit refused what is in this box, said under it. */
  error?: string | null;
  /** The 34px of a filter control rather than the 42px of a form field. */
  dense?: boolean;
  /** Decoration inside the trailing edge; it never takes the pointer. */
  trailing?: ReactNode;
  /** What the field means, behind the info mark. */
  info?: string;
  /** A standing note at the trailing end of the label row. */
  mark?: ReactNode;
}) {
  const { t } = useTranslation('common');
  // The label does not wrap the field, or the mark's `aria-label` would join its name.
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  const isPassword = props.type === 'password';
  const [reveal, setReveal] = useState(false);
  const [caps, setCaps] = useState(false);
  // The browser's own reason, said once the reader has edited the box and left it, or
  // tried to send it; until then an empty required box is no mistake.
  const [refused, setRefused] = useState('');
  const edited = useRef(false);
  const check = (el: HTMLInputElement) => setRefused(el.validity.valid ? '' : el.validationMessage);
  const shown = error || refused;
  // A form emptied after a send starts over: focus leaving the emptied box (a dialog opening
  // on the send's result) would otherwise read it as edited and refused.
  useEffect(() => {
    const form = document.getElementById(fieldId)?.closest('form');
    if (!form) return;
    const start = () => {
      edited.current = false;
      setRefused('');
    };
    form.addEventListener('reset', start);
    return () => form.removeEventListener('reset', start);
  }, [fieldId]);
  const inputType = isPassword ? (reveal ? 'text' : 'password') : props.type;
  const trackCaps = isPassword
    ? (e: { getModifierState: (k: 'CapsLock') => boolean }) =>
        setCaps(e.getModifierState('CapsLock'))
    : undefined;

  return (
    <div className="block">
      <span className="mb-1.5 flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
        <label htmlFor={fieldId} className="min-w-0">
          {label}
        </label>
        {info && <InfoDot text={info} title={label} />}
        {mark}
      </span>
      <div className="relative">
        <input
          id={fieldId}
          className={clsx(
            'w-full rounded-[var(--radius-sm)] border bg-surface text-sm text-ink',
            dense ? 'px-3 py-1.5' : 'px-3.5 py-2.5',
            'pointer-coarse:min-h-9',
            'placeholder:text-ink-faint',
            isPassword && 'pr-10',
            className,
          )}
          {...props}
          type={inputType}
          aria-invalid={shown ? true : props['aria-invalid']}
          aria-describedby={
            clsx(props['aria-describedby'], shown && `${fieldId}-error`) || undefined
          }
          onInput={(e) => {
            edited.current = true;
            if (refused) check(e.currentTarget);
            props.onInput?.(e);
          }}
          onInvalid={(e) => {
            // The sentence under the field says it; the browser's bubble would say it twice
            // and cover the next label. Cancelling the event also cancels the browser's
            // move to the first refused field, so it is done here.
            e.preventDefault();
            const el = e.currentTarget;
            if (el.form?.querySelector(':invalid') === el) el.focus();
            edited.current = true;
            check(el);
            props.onInvalid?.(e);
          }}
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
            if (edited.current) check(e.currentTarget);
            props.onBlur?.(e);
          }}
        />
        {isPassword && (
          <button
            type="button"
            aria-label={reveal ? t('password.hide') : t('password.show')}
            onClick={() => setReveal((v) => !v)}
            className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-ink-faint hover:bg-surface-2 hover:text-ink pointer-coarse:h-9 pointer-coarse:w-9"
          >
            {reveal ? <IconEyeOff width={16} height={16} /> : <IconEye width={16} height={16} />}
          </button>
        )}
        {trailing && (
          <span className="pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center">
            {trailing}
          </span>
        )}
      </div>
      {isPassword && caps && (
        <span className="mt-1.5 block text-xs text-gold">{t('password.capsLock')}</span>
      )}
      {shown && (
        <p id={`${fieldId}-error`} role="alert" className="mt-1.5 text-sm text-negative">
          {shown}
        </p>
      )}
    </div>
  );
}

/**
 * A calculator's figure box. Text, not `type="number"`, which reads "1 234,56" as 123456;
 * kept as typed while focused, shown as the figure used once left. Blank reports `null`.
 */
export function DecimalInput({
  value,
  onValue,
  maxDecimals = 4,
  maskable = false,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  /** The box holds the reader's own figure: bullets while amounts are hidden, until focus. */
  maskable?: boolean;
  value: number | null;
  onValue: (v: number | null) => void;
  maxDecimals?: number;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const masking = useMasking();
  const shown = typed ?? (value === null ? '' : formatNumber(value, { maxDecimals }));
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      value={maskable && masking && typed === null && shown !== '' ? '••••' : shown}
      onFocus={(e) => {
        setTyped(e.target.value);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setTyped(null);
        props.onBlur?.(e);
      }}
      onChange={(e) => {
        setTyped(e.target.value);
        const n = decimalNumber(e.target.value, activeLocale());
        if (n === undefined) onValue(null);
        else if (!Number.isNaN(n)) onValue(n);
      }}
    />
  );
}

const CODE_LENGTH = 6;

/**
 * The six-digit two-factor code. No `maxLength`: it would cut "123 456" before the
 * spaces are stripped. No `name`, or Firefox offers spent codes from its form history.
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
  // A refused code keeps its six digits; the tick would contradict the refusal beside it.
  const complete = value.length === CODE_LENGTH && !invalid;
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

/** The notation a date box asks for, in the reader's letters and order. */
function useDatePattern(fmt: DateFormat): string {
  const { t } = useTranslation('common');
  return dateInputPattern(
    { day: t('date.day'), month: t('date.month'), year: t('date.year') },
    fmt,
  );
}

/**
 * A day, typed in any notation (`lib/date.ts` reads it) and rewritten in the reader's own
 * on blur. `onChange` gets the `YYYY-MM-DD` day, `''` when the text is not one, and the
 * typed text, which tells a blank box from an unfinished one.
 *
 * An ambiguous `03/04/2026` is spelled out underneath. A day the calendar lacks is refused
 * at once; an unfinished one only once the reader leaves the box.
 */
export function DateField({
  id,
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  info,
  mark,
  dense,
  autoFocus,
  required,
  error,
}: {
  id?: string;
  label: string;
  value: string;
  required?: boolean;
  /** See `TextField`; the box's own reading of what was typed takes precedence. */
  error?: string | null;
  onChange: (iso: string, typed: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  /** For a box a panel opens on: see `more` on `Select`. */
  autoFocus?: boolean;
  /** See `TextField`. */
  dense?: boolean;
  /** What the date is used for, behind the mark. See `TextField`. */
  info?: string;
  /** See `TextField`. */
  mark?: ReactNode;
}) {
  const { t } = useTranslation('common');
  const fmt = useDateFormat();
  const pattern = useDatePattern(fmt);
  const auto = useId();
  const readId = `${id ?? auto}-read`;
  const refusalId = `${id ?? auto}-refusal`;
  const [text, setText] = useState(() => renderDateInput(value, fmt));
  const [edited, setEdited] = useState(false);
  const [left, setLeft] = useState(false);
  // Follow `value` from elsewhere, but not mid-entry: a backspace that empties the day
  // would otherwise wipe what is still under the cursor.
  useEffect(() => {
    setText((shown) =>
      value === (readDateInput(shown, fmt)?.iso ?? '') ? shown : renderDateInput(value, fmt),
    );
  }, [value, fmt]);

  const read = readDateInput(text, fmt);
  const understood =
    edited && read?.ambiguous && !/\p{L}/u.test(text) ? spellDate(read.iso) : undefined;
  const refusal = edited && !read && text.trim() !== '' ? dateRefusal(text, fmt) : undefined;
  const refused = refusal === 'noSuchDay' || (refusal && left) ? refusal : undefined;
  return (
    <div>
      <TextField
        id={id}
        label={label}
        info={info}
        mark={mark}
        dense={dense}
        autoFocus={autoFocus}
        required={required}
        error={refused ? undefined : error}
        inputMode="numeric"
        placeholder={placeholder ?? pattern}
        aria-invalid={refused ? true : undefined}
        aria-describedby={refused ? refusalId : understood ? readId : undefined}
        value={text}
        onChange={(e) => {
          setEdited(true);
          setLeft(false);
          setText(e.target.value);
          onChange(readDateInput(e.target.value, fmt)?.iso ?? '', e.target.value);
        }}
        onBlur={() => {
          setLeft(true);
          setText((shown) => {
            const day = readDateInput(shown, fmt);
            return day ? renderDateInput(day.iso, fmt) : shown;
          });
          onBlur?.();
        }}
      />
      {refused && (
        <span id={refusalId} aria-live="polite" className="mt-1.5 block text-xs text-negative">
          {t(refused === 'noSuchDay' ? 'date.notADay' : 'date.incomplete')}
        </span>
      )}
      {understood && !refused && (
        <span id={readId} aria-live="polite" className="mt-1.5 block text-xs text-ink-faint">
          {t('date.readAs', { date: understood })}
        </span>
      )}
    </div>
  );
}

export function Card({
  className,
  children,
  id,
  ref,
}: {
  className?: string;
  children: ReactNode;
  id?: string;
  /** For a card measured by its width; give it `overflow-hidden` so content cannot widen it. */
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      id={id}
      ref={ref}
      className={clsx(
        'rounded-card border border-line bg-surface p-5 shadow-[var(--shadow-card)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * A legend that scrolls within the card's remaining height from `lg`, its cut edge faded.
 * `contain-size` keeps the list from asking the row for its own height.
 */
export function ScrollingLegend({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const { ref, fade } = useScrollFade();
  return (
    // The scroller's focus ring is drawn here, since the fade's mask would cut it.
    <div
      className={clsx(
        'flex min-h-0 flex-1 flex-col rounded-[var(--radius-sm)] has-[>:focus-visible]:outline-2 has-[>:focus-visible]:outline-offset-4 has-[>:focus-visible]:outline-brand',
        className,
      )}
    >
      {/* 8px either side, the bleed of a row's hover background, or the box scrolls sideways. */}
      <div
        ref={ref}
        data-scroll-fade={fade}
        className="focus-visible:outline-none lg:-mx-2 lg:flex-1 lg:overflow-y-auto lg:px-2 lg:contain-size"
      >
        {children}
      </div>
    </div>
  );
}

/** A card or section heading, its explanation folded behind the info mark. */
export function SectionTitle({
  title,
  info,
  aside,
  level = 2,
  size = 'lg',
  className,
}: {
  title: string;
  info?: string;
  /** A few words kept visible opposite the title, in sentence case. */
  aside?: string;
  level?: 2 | 3;
  /** `sm` for a heading inside a card that already has one of its own. */
  size?: 'lg' | 'sm';
  className?: string;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className={clsx('flex flex-wrap items-baseline justify-between gap-x-3', className)}>
      {/* The mark stays outside the heading, or its `aria-label` joins the heading's name. */}
      <span className="flex min-w-0 items-center gap-1.5">
        <Heading
          className={clsx(
            'min-w-0',
            size === 'sm' ? 'text-sm font-medium' : 'font-display text-lg tracking-tight',
          )}
        >
          {title}
        </Heading>
        {info && <InfoDot text={info} title={title} />}
      </span>
      {aside && <span className="text-xs text-ink-faint">{aside}</span>}
    </div>
  );
}

/** A small spinning ring, sized to the current font. For inline button busy states. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-hidden
      // Inline: the unlayered `* { border-color }` in index.css beats border utilities.
      style={{ borderColor: 'currentColor', borderTopColor: 'transparent' }}
      className={clsx(
        'inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2',
        className,
      )}
    />
  );
}

/**
 * A refusal about the whole form rather than one field: announced, and focusable so a
 * refused submit can put the reader on it (`useRefusalFocus`).
 */
export function Refusal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" tabIndex={-1} data-refusal className={clsx('text-sm text-negative', className)}>
      {children}
    </p>
  );
}

/** What a save just wrote, announced; an amount in it follows the privacy switch. */
export function Saved({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="status" className={clsx('text-sm text-positive', className)}>
      <MoneyText>{children}</MoneyText>
    </p>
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

/** How many rows a long list opens on, and how many more each press of LoadMore adds. */
const LOT = 20;

/** The first `first` of `items`, grown one lot at a time; `left` is how many are still held back. */
export function useLot<T>(items: readonly T[], first = LOT) {
  const [n, setN] = useState(first);
  return {
    shown: items.slice(0, n),
    left: Math.max(0, items.length - n),
    more: () => setN((k) => k + LOT),
    all: () => setN(Infinity),
  };
}

/** The button under a list shown one lot at a time, and what went wrong with the last lot. */
export function LoadMore({
  label,
  onClick,
  loading = false,
  error,
  className,
}: {
  label: string;
  onClick: () => void;
  loading?: boolean;
  error?: string;
  className?: string;
}) {
  const { t } = useTranslation('common');
  return (
    <div className={className}>
      <Button variant="outline" onClick={onClick} busy={loading}>
        {loading ? t('loading') : label}
      </Button>
      {error && (
        <p role="alert" className="mt-2 text-xs text-negative">
          {error}
        </p>
      )}
    </div>
  );
}

/** A shimmering placeholder block. Compose several to sketch a loading layout. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton rounded-[var(--radius-sm)]', className)} />;
}

/**
 * Shimmering lines for a list or form not yet loaded, where an empty-state sentence would
 * claim something untrue. Drawn only after `PENDING_DELAY_MS`; the label is read at once.
 */
export function PendingRows({
  label,
  rows = 3,
  className,
}: {
  label: string;
  rows?: number;
  className?: string;
}) {
  const show = useDelayedFlag(true);
  return (
    <>
      <span role="status" className="sr-only">
        {label}
      </span>
      {show && (
        <div aria-hidden className={clsx('flex flex-col gap-3', className)}>
          {Array.from({ length: rows }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-full" />
          ))}
        </div>
      )}
    </>
  );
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
  /** One short sentence saying what the entry means; never shown on the trigger. */
  hint?: string;
  /** Shown and refused, its `hint` saying why; `aria-disabled` keeps it reachable. */
  disabled?: boolean;
}

/**
 * Themed dropdown replacing the native <select>. Focus goes to the chosen option on open,
 * `Escape` and focus leaving close it, and the listbox falls back to its trigger for a name.
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  buttonClassName,
  align = 'left',
  ariaLabel,
  fullWidth = false,
  dense = false,
  hintBeside = false,
  more,
  placeholder,
  error,
  searchable = false,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SelectOption<T>[];
  /** What the trigger reads while the value is none of the options. */
  placeholder?: string;
  error?: string | null;
  /** A search box above the entries, for a list too long to scan: the 106 categories. */
  searchable?: boolean;
  buttonClassName?: string;
  align?: 'left' | 'right';
  ariaLabel?: string;
  fullWidth?: boolean;
  /** Cell padding rather than field padding; the touch floor is unchanged. */
  dense?: boolean;
  /** Hints beside the names rather than under them, for short facts such as dates. */
  hintBeside?: boolean;
  /** A last entry that swaps the list for another screen, such as a custom period. */
  more?: {
    label: string;
    /** The way back to the list, at the head of the other screen. */
    back: string;
    /** `done` closes the whole control and refocuses the trigger. */
    panel: (done: () => void) => ReactNode;
  };
}) {
  const { t: tCommon } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const [onMore, setOnMore] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!open) {
      setOnMore(false);
      setQuery('');
    }
  }, [open]);
  const wanted = foldForSearch(query.trim());
  const shownOptions = wanted
    ? options.filter((o) => foldForSearch(o.label).includes(wanted))
    : options;
  const current = options.find((o) => o.value === value);
  const described = options.some((o) => o.hint);
  // Where focus lands without a current value; -1 focuses nothing.
  const firstOffered = options.findIndex((o) => !o.disabled);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const triggerId = useId();
  const popover = useAnchoredPopover(trigger, () => setOpen(false));
  const close = (giveFocusBack: boolean) => {
    setOpen(false);
    if (giveFocusBack) trigger.current?.focus();
  };
  // Through the Escape stack, or Escape would close the dialog around this list.
  useEscapeLayer(open, () => close(true));
  return (
    <div
      className={clsx('relative min-w-0', fullWidth ? 'block w-full' : 'inline-block')}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={trigger}
        id={triggerId}
        style={popover.anchor}
        // The words on screen first: a voice-control user says what they see (WCAG 2.5.3).
        aria-label={ariaLabel && `${current?.label ?? (placeholder || value)}, ${ariaLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${triggerId}-error` : undefined}
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          buttonClassName ??
            clsx(
              'pointer-coarse:min-h-9',
              fullWidth
                ? clsx(
                    'field-border flex w-full items-center justify-between rounded-[var(--radius-sm)] border bg-surface text-sm text-ink',
                    dense ? 'gap-1 px-2.5 py-2' : 'gap-1.5 px-3.5 py-2.5',
                  )
                : // 34px, the height of the chip groups it shares a header with.
                  'field-border control-fill inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink-soft hover:text-ink',
            ),
        )}
      >
        <span className={clsx('min-w-0 truncate', !current && placeholder && 'text-ink-faint')}>
          {current?.label ?? (placeholder || value)}
        </span>
        <IconCaretUp
          width={13}
          height={13}
          className={clsx('shrink-0 transition-transform', !open && 'rotate-180')}
        />
      </button>
      {open && (
        <div
          {...popover.panel}
          data-align={align === 'right' ? 'end' : undefined}
          className={clsx(
            'anchored max-h-[min(26rem,calc(100dvh-1rem))] overflow-auto overscroll-contain rounded-[var(--radius-sm)] border border-line bg-surface p-1 shadow-[var(--shadow-card)]',
            described ? 'min-w-[17rem]' : 'min-w-[11rem]',
          )}
        >
          {onMore && more ? (
            <div role="group" aria-label={more.label}>
              {/* Says the list was replaced; the focus moving says nothing of it. */}
              <span role="status" className="sr-only">
                {more.label}
              </span>
              <button
                type="button"
                onClick={() => setOnMore(false)}
                className="pointer-coarse:min-h-9 mb-1 flex w-full items-center gap-1.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-sm text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <IconArrowLeft width={13} height={13} className="shrink-0" />
                {more.back}
              </button>
              {more.panel(() => close(true))}
            </div>
          ) : (
            <>
              {searchable && (
                <input
                  type="search"
                  data-autofocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label={tCommon('select.search')}
                  placeholder={tCommon('select.search')}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      e.currentTarget.parentElement
                        ?.querySelector<HTMLElement>('[role=option]:not([aria-disabled])')
                        ?.focus();
                    }
                    // Enter in the box is never a submit of the form around the list.
                    if (e.key === 'Enter') e.preventDefault();
                  }}
                  className="no-native-clear mb-1 w-full rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink placeholder:text-ink-faint pointer-coarse:min-h-9"
                />
              )}
              {searchable && wanted && shownOptions.length === 0 && (
                <p role="status" className="px-3 py-2 text-sm text-ink-faint">
                  {tCommon('select.noMatch')}
                </p>
              )}
              <div
                role="listbox"
                aria-label={ariaLabel}
                aria-labelledby={ariaLabel ? undefined : triggerId}
                onKeyDown={(e) =>
                  moveAmong(e, [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]')])
                }
              >
                {shownOptions.map((o, i) => (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={o.value === value}
                    aria-disabled={o.disabled || undefined}
                    data-autofocus={
                      (!searchable && (current ? o.value === value : i === firstOffered)) ||
                      undefined
                    }
                    onClick={() => {
                      if (o.disabled) return;
                      onChange(o.value);
                      close(true);
                    }}
                    className={clsx(
                      'flex w-full rounded-[var(--radius-sm)] px-3 text-left text-sm transition-colors pointer-coarse:min-h-9',
                      o.hint && !hintBeside
                        ? 'flex-col items-start gap-0.5 py-2'
                        : 'items-center gap-4 py-1.5',
                      o.hint && hintBeside && 'justify-between',
                      o.disabled
                        ? 'cursor-not-allowed text-ink-faint'
                        : o.value === value
                          ? 'bg-surface-2 font-medium text-ink'
                          : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                    )}
                  >
                    <span>{o.label}</span>
                    {o.hint && (
                      <span
                        className={clsx(
                          'text-xs font-normal text-ink-faint',
                          hintBeside && 'whitespace-nowrap',
                        )}
                      >
                        {o.hint}
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {more && (
                <>
                  <div role="separator" className="my-1 h-px bg-line" />
                  <button
                    type="button"
                    onClick={() => setOnMore(true)}
                    className="pointer-coarse:min-h-9 flex w-full items-center rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-sm text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink"
                  >
                    {more.label}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        // A span: this control often sits inside a `<label>`, which cannot hold a `<p>`.
        <span id={`${triggerId}-error`} role="alert" className="mt-1.5 block text-sm text-negative">
          {error}
        </span>
      )}
    </div>
  );
}

/**
 * `Select` for several answers: a funnel trigger with the count ticked, a list that stays
 * open on a click. `summarize` writes the accessible name, since the badge carries no words.
 */
export function MultiSelect<T extends string>({
  value,
  onChange,
  options,
  emptyLabel,
  summarize,
  ariaLabel,
  align = 'left',
}: {
  value: T[];
  onChange: (v: T[]) => void;
  options: SelectOption<T>[];
  /** The first entry's label, and the way back to no restriction. */
  emptyLabel: string;
  /** The accessible name once something is ticked. Given the ticked options, in list order. */
  summarize: (picked: SelectOption<T>[]) => string;
  ariaLabel?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const triggerId = useId();
  const picked = options.filter((o) => value.includes(o.value));
  const name = picked.length === 0 ? ariaLabel : summarize(picked);
  const toggle = (v: T) =>
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  useEscapeLayer(open, () => {
    setOpen(false);
    trigger.current?.focus();
  });
  const popover = useAnchoredPopover(trigger, () => setOpen(false));
  return (
    <div
      className="relative inline-block min-w-0"
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={trigger}
        id={triggerId}
        style={popover.anchor}
        aria-label={name}
        title={name}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="field-border control-fill pointer-coarse:min-h-9 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink-soft hover:text-ink"
      >
        {/* A 20px strut, or the 16px glyph alone would make this trigger 30px, not 34px. */}
        <span className="flex h-5 items-center gap-1.5">
          <IconFunnel aria-hidden width={16} height={16} className="shrink-0" />
          {picked.length > 0 && (
            <span
              aria-hidden
              className="rounded-full bg-brand px-1.5 text-xs font-semibold tabular-nums text-paper"
            >
              {picked.length}
            </span>
          )}
        </span>
        <IconCaretUp
          width={13}
          height={13}
          className={clsx('shrink-0 transition-transform', !open && 'rotate-180')}
        />
      </button>
      {open && (
        <div
          {...popover.panel}
          role="listbox"
          aria-multiselectable
          aria-label={ariaLabel}
          aria-labelledby={ariaLabel ? undefined : triggerId}
          onKeyDown={(e) =>
            moveAmong(e, [...e.currentTarget.querySelectorAll<HTMLElement>('[role=option]')])
          }
          data-align={align === 'right' ? 'end' : undefined}
          className="anchored max-h-[min(26rem,calc(100dvh-1rem))] min-w-[13rem] overflow-auto overscroll-contain rounded-[var(--radius-sm)] border border-line bg-surface p-1 shadow-[var(--shadow-card)]"
        >
          <button
            type="button"
            role="option"
            aria-selected={picked.length === 0}
            data-autofocus
            onClick={() => onChange([])}
            className={clsx(
              'pointer-coarse:min-h-9 flex w-full items-center rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-sm transition-colors',
              picked.length === 0
                ? 'bg-surface-2 font-medium text-ink'
                : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
            )}
          >
            {emptyLabel}
          </button>
          <div className="my-1 h-px bg-line" />
          {options.map((o) => {
            const on = value.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                onClick={() => toggle(o.value)}
                className={clsx(
                  'pointer-coarse:min-h-9 flex w-full items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-left text-sm transition-colors',
                  on
                    ? 'bg-surface-2 font-medium text-ink'
                    : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                )}
              >
                {/* Drawn: a real checkbox would repeat `aria-selected` and take a tab stop. */}
                <span
                  aria-hidden
                  className={clsx(
                    'flex size-4 shrink-0 items-center justify-center rounded-[3px]',
                    on ? 'bg-brand text-paper' : 'shadow-[inset_0_0_0_1px_var(--line-strong)]',
                  )}
                >
                  {on && <IconCheck width={11} height={11} />}
                </span>
                <span className="min-w-0 truncate">{o.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * An on/off control for a setting saved as it is flipped. The knob's `--ink` ring carries
 * the state where the fill's contrast cannot. `disabled` becomes `aria-disabled`: the real
 * attribute blurs the button mid-save and drops keyboard focus to the body.
 */
export function Switch({
  checked,
  onChange,
  disabled,
  label,
  labelledBy,
  describedBy,
  controls,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  /** Accessible name: the setting, never the state. */
  label?: string;
  /** Id of the visible heading naming the setting; preferred over `label`. */
  labelledBy?: string;
  describedBy?: string;
  /** Id of the region this switch reveals, if any. */
  controls?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-controls={controls}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (disabled) return;
        onChange(!checked);
      }}
      className={clsx(
        'relative inline-flex h-[25px] w-[44px] shrink-0 cursor-pointer items-center rounded-full',
        // An empty `::after` grows the tap area to the touch floor without redrawing.
        'pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[1px] pointer-coarse:after:-inset-y-[10px]',
        'transition-colors duration-[160ms] motion-reduce:transition-none',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        'aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        checked ? 'bg-brand' : 'bg-line-strong',
        className,
      )}
    >
      <span
        aria-hidden
        // Inline: the unlayered `* { border-color }` in index.css beats `border-ink`.
        style={{ borderColor: 'var(--ink)' }}
        className={clsx(
          'block h-[19px] w-[19px] rounded-full border bg-surface',
          'transition-transform duration-[160ms] motion-reduce:transition-none',
          checked ? 'translate-x-[22px]' : 'translate-x-[3px]',
        )}
      />
    </button>
  );
}

/**
 * The small button that switches a view. The chosen one is marked by an inset `--ink`
 * ring, not a fill: no ground shows 3:1 against the card (chipContrast.test.tsx), and a
 * border would lose to the unlayered border rule in index.css. `icon` squares the padding
 * for a 16px glyph.
 */
export function Chip({
  active,
  icon = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; icon?: boolean }) {
  return (
    <button
      type="button"
      className={clsx(
        'inline-flex items-center justify-center rounded text-xs font-medium tabular-nums transition-[color,box-shadow]',
        icon ? 'p-1.5' : 'px-3 py-1',
        'pointer-coarse:min-h-9 pointer-coarse:min-w-9',
        active ? 'text-ink shadow-[inset_0_0_0_1px_var(--ink)]' : 'text-ink-soft hover:text-ink',
        className,
      )}
      {...props}
    />
  );
}

/**
 * A link that leads elsewhere: a bordered pill with an arrow. Callers pass an
 * `aria-label` naming the kind of destination, which the text rarely says.
 */
export function LinkPill({
  to,
  children,
  className,
  ...props
}: {
  to: string;
  children: ReactNode;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <Link
      to={to}
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9',
        className,
      )}
      {...props}
    >
      {children}
      <IconArrowRight width={12} height={12} className="text-ink-faint" />
    </Link>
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
  note,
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
  /** A quieter line under `sub`, in the faint ink and blurred like the value when `money`. */
  note?: string;
  info?: string;
  card?: boolean;
  large?: boolean;
  /** Blurs the value in privacy mode. */
  money?: boolean;
}) {
  const body = (
    <>
      {/* A span, since a bare text node in a flex row cannot shrink below its longest word. */}
      <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
        <span className="min-w-0 wrap-anywhere">{label}</span>
        {info && <InfoDot text={info} title={label} />}
      </p>
      <p
        className={clsx(
          'font-display tracking-tight tnum',
          // Amounts cannot wrap, so the size steps down with the tile's own width.
          large
            ? 'text-lg @[12rem]:text-xl @[15rem]:text-2xl @[19rem]:text-3xl'
            : 'text-lg @[11rem]:text-xl @[14rem]:text-2xl',
          !card && 'mt-1.5',
          valueClass,
        )}
      >
        {money ? <Money>{value}</Money> : value}
      </p>
      {sub && <p className={clsx('text-xs', !card && 'mt-0.5', subClass ?? valueClass)}>{sub}</p>}
      {note && <p className="text-xs text-ink-faint">{money ? <Money>{note}</Money> : note}</p>}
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

/**
 * The size at which a figure in the numerals font, every glyph of which is 0.6em wide,
 * fills the line of its `@container` and no more, capped at the size its parent sets: a
 * large amount steps down rather than losing digits to an ellipsis. `reserve` is whatever
 * else shares the line.
 */
export const fitFigure = (text: string, reserve = '0px') => ({
  fontSize: `min(1em, calc((100cqi - ${reserve}) / ${text.length} / 0.6))`,
});

/** What a page shows before it has anything: what it is, what will appear, and the action that fills it. */
export function EmptyState({
  title,
  help,
  action,
  footnote,
  className,
}: {
  title: string;
  help: string;
  action?: ReactNode;
  /** A second, quieter line: the condition under which the page starts filling. */
  footnote?: string;
  className?: string;
}) {
  return (
    <Card className={clsx('animate-rise', className)}>
      <div className="measure-line flex flex-col items-start gap-1">
        <h2 className="font-display text-lg tracking-tight">{title}</h2>
        <p className="text-sm text-ink-soft">{help}</p>
        {action && <div className="mt-3">{action}</div>}
        {footnote && <p className="mt-3 text-xs text-ink-faint">{footnote}</p>}
      </div>
    </Card>
  );
}

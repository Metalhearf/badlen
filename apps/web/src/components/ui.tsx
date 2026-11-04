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
  type ReactNode,
  type Ref,
} from 'react';
import { Link, NavLink, useMatch } from 'react-router';
import { Money, MoneyText } from '../lib/privacy';
import {
  dateInputPattern,
  dateRefusal,
  readDateInput,
  renderDateInput,
  spellDate,
} from '../lib/date';
import { useDateFormat, type DateFormat } from '../lib/preferences';
import { decimalNumber } from '../lib/decimal';
import { activeLocale, formatNumber } from '../lib/format';
import { useDelayedFlag } from '../lib/useDelayedFlag';
import { useScrollFade } from '../lib/useScrollFade';
import { useEscapeLayer } from '../lib/useDialogFocus';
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
import { useTranslation } from 'react-i18next';

/**
 * The ground every modal dialog stands on: the dimmed backdrop, the centring, and a
 * window that gives way when the panel is taller than it.
 *
 * That last one is why this exists as a component instead of a class the ten dialogs each
 * repeated. All ten were `fixed inset-0 grid place-items-center`, none of them scrolled,
 * and `position: fixed` leaves the page behind nothing to scroll either: a panel taller
 * than the window simply had its ends outside it, with no gesture of any kind to bring
 * them back. The entry form is the tallest of them at 784px, so under about 775px of
 * window its Save button was unreachable to a mouse -- which is what a 1366x768 laptop
 * has once the browser's own chrome is taken off.
 *
 * The scroll is on the backdrop and the centring on an inner box of `min-h-full`, rather
 * than `place-items-center` plus `overflow`: centring an item taller than its container
 * overflows it equally at both ends, and the end above the window is one no scrollbar
 * ever reaches. Growing a `min-h-full` box instead puts the whole panel below the top of
 * the scrolled area, however tall it is.
 *
 * The panel stays the caller's: its width, its padding and its `role="dialog"` differ
 * from one dialog to the next, and `useDialogFocus` wants the ref on that node.
 */
export function DialogShell({
  onClose,
  overADialog = false,
  children,
}: {
  /**
   * What a click on the backdrop does while no field has been changed. The panel stops its
   * own clicks from reaching it.
   */
  onClose: () => void;
  /** For the confirmation a dialog opens on top of itself, which has to paint over it. */
  overADialog?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-dialog-shell
      className={clsx(
        'fixed inset-0 overflow-y-auto overscroll-contain bg-ink/40',
        overADialog ? 'z-[60]' : 'z-50',
      )}
      // Once a field has been changed, only the dialog's own buttons may throw it away:
      // this click and `Escape` in `useDialogFocus` both read the mark.
      onChange={(e) => e.currentTarget.setAttribute('data-typed', '')}
      onClick={(e) => {
        if (!e.currentTarget.hasAttribute('data-typed')) onClose();
      }}
    >
      <div className="flex min-h-full items-center justify-center p-4">{children}</div>
    </div>
  );
}

/**
 * `size` is a prop rather than a padding class passed through `className`, because the
 * two would land in the same Tailwind utility layer and the winner would be whichever the
 * stylesheet emits last, not the caller's. `sm` is for a control that must read as
 * secondary next to a full-size button; both sizes take the 36px floor under a coarse
 * pointer and neither changes under a fine one, so the pair still reads as primary and
 * secondary on a desktop.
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
  /**
   * A request this button sent is in flight: it keeps its label beside a spinner and
   * refuses a second press, without `disabled`, which would drop the focus to the body.
   */
  busy?: boolean;
  /**
   * The element itself, for the callers that have to put the focus back on it: a
   * disclosure closing under the keyboard takes the focus away with its panel, and a
   * focus that falls to the body sends the reader back to the top of the page. Declared
   * here because `ButtonHTMLAttributes` does not carry a `ref`.
   */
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
        // The ink of a refusal and no fill, so it never competes with the button the
        // reader is meant to press. A variant rather than `ghost` plus a colour class,
        // which would be two utilities for one property racing on stylesheet order. Its
        // hover is the house grey and not a wash of its own ink, which would not clear
        // 4.5:1 on the palettes where the accent already sits at its floor.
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

/**
 * Shared "folder" tab bar: bordered tabs sitting on a base line, the active one filled and
 * connected to the content below. One pattern for both URL-driven tabs (pass `to`) and
 * state-driven tabs (pass `active`/`onSelect`).
 *
 * The base line lives on an outer wrapper and the folder row one level in, which is the
 * whole reason the wrapper exists: with the line on the row, the tabs' `-mb-px` leaves one
 * pixel of content below the scrollport, and `overflow-x: auto` turns the other axis from
 * `visible` into `auto`, so that pixel is permanently scrollable and a system with classic
 * scrollbars draws a vertical bar beside tabs that fit.
 *
 * Under `sm` it is not a folder row at all but the two-column grid `TabsRail` becomes at
 * the same width: a scroller with no visible edge hides whatever it holds, so the row
 * wraps instead, every entry visible and nothing scrolled sideways.
 */
export interface TabItem<T extends string> {
  key: T;
  /**
   * Usually a string, and a node when the entry carries more than its name. The entry is a
   * flex row either way, so a fragment of an icon and a label lays itself out.
   */
  label: ReactNode;
  to?: string;
  end?: boolean;
  /**
   * This entry opens a second kind of destination, and the rail says so above it.
   * Honoured by `TabsRail` in its `wrap` shape; ignored by the bar and by the `grid`
   * rail, which says it with `groupLabel` instead.
   */
  startsGroup?: boolean;
  /**
   * This entry opens a family of destinations, and the rail writes the family's name
   * above it. Honoured by `TabsRail` in its `grid` shape, which has a column to write
   * one in; ignored by the bar and by the `wrap` rail, where the entries are chips in a
   * row and a name between two of them would read as a third chip, so that shape draws
   * the plain rule `startsGroup` asks for instead.
   */
  groupLabel?: string;
}
/**
 * One entry of the rail beside the content, which is also what a tab of the bar above
 * draws below `sm`. The same shape as the app's own sidebar entry, because it is the same
 * kind of thing: a list of places, one of them the one you are on.
 */
const railTab = (isActive: boolean) =>
  clsx(
    'flex items-center gap-2.5 rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors',
    // `pointer-coarse:` is what turns the 36px floor on, here and at every other target
    // of the app: the floor protects a finger, and a finger is a pointing device, not a
    // width, so a breakpoint gets it wrong in both directions, a narrow laptop window is
    // handed the thumb size, and a 1366px tablet in landscape keeps the pointer sizes.
    //
    // `pointer: coarse` and not `any-pointer: coarse`, which is true of every touch-screen
    // laptop and would hand the floor back to the mouse. The cost is a convertible held as
    // a tablet with its mouse still attached; the trade favours the common reading.
    'pointer-coarse:min-h-9',
    isActive ? 'bg-brand-soft font-medium text-brand' : 'text-ink-soft hover:bg-surface-2',
  );
/**
 * A tab of the bar: the rail's entry on a phone, the folder tab from `sm` up.
 *
 * Written as the rail entry plus what `sm` puts over it rather than as two class lists
 * chosen by a ternary, so the two forms cannot drift apart and the phone form is literally
 * the rail's. Every `sm:` here overrides exactly one utility from the line above it.
 */
const barTab = (isActive: boolean) =>
  clsx(
    railTab(isActive),
    'sm:inline-flex sm:shrink-0 sm:justify-center sm:rounded-b-none sm:border sm:border-line sm:px-4 sm:font-medium sm:whitespace-nowrap',
    // `tab-seam` and not `sm:border-b-transparent`: the unlayered rule in index.css beats
    // every border-colour utility, so the chosen tab kept a `--line` bottom edge and the
    // folder never opened onto its panel.
    isActive ? 'tab-seam sm:bg-surface sm:text-ink' : 'sm:bg-surface-2 sm:hover:text-ink',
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
    <div className={clsx('sm:border-b sm:border-line', className)}>
      {/* The base line and the `-mb-px` that covers it belong to the folder row only:
          under a grid there is no line to cover, and only the last row's tabs would sit
          on one. */}
      {/* Three tabs or fewer make one segmented row on a phone; two columns left the third alone under them. */}
      <div
        role="tablist"
        className={clsx(
          'grid sm:-mb-px sm:flex sm:gap-1 sm:overflow-x-auto',
          items.length <= 3
            ? 'auto-cols-fr grid-flow-col gap-0.5 rounded-[var(--radius-sm)] bg-surface-2 p-0.5 sm:rounded-none sm:bg-transparent sm:p-0 max-sm:[&>*]:justify-center max-sm:[&>*]:px-1.5 max-sm:[&>*]:text-center'
            : 'grid-cols-2 gap-1',
        )}
      >
        {items.map((it) =>
          it.to != null ? (
            <TabLink key={it.key} item={it} styleFor={barTab} />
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

/** Which shape the rail takes, and above all where it stops being a column. */
type RailLayout = 'grid' | 'wrap';

/**
 * The two shapes, each written out whole rather than assembled from knobs: a width passed
 * by the caller would land in the same cascade layer as the one here, where which of the
 * two wins is Tailwind's ordering and not the caller's intent.
 *
 * `grid` is the default: a two-column grid on a phone, a column of full-width entries from
 * `sm` up. It suits a rail whose panel is a form or a calculator, where a fixed column
 * costs the content nothing.
 *
 * `wrap` is for a rail whose panel holds a table of figures, which is the accounts screen.
 * A second column there costs the content the width at which the assets table starts
 * losing its own, on top of what the app's sidebar already takes. So below `xl` this rail
 * is a row of chips that wraps: every entry visible, nothing scrolled sideways, and a chip
 * is only as wide as its own name.
 */
const RAIL_LAYOUTS: Record<RailLayout, string> = {
  grid: 'grid shrink-0 grid-cols-2 gap-1 sm:flex sm:w-52 sm:flex-col sm:gap-0.5',
  wrap: 'flex flex-wrap gap-1 xl:w-52 xl:shrink-0 xl:flex-col xl:flex-nowrap xl:gap-0.5',
};

/**
 * A column of tabs beside the content, rather than a strip above it.
 *
 * A separate component from `TabsBar` rather than an `orientation` prop on it: the folder
 * look is horizontal to the bone (rounded top corners, a transparent bottom border,
 * `-mb-px` covering a base line) and a column wants none of it, so one prop would have
 * made `TabsBar` two components stitched together with ternaries. What they do share, they
 * share by name: `TabItem`, `TabLink`, and `railTab`.
 *
 * What the column buys is that the overflow question stops existing: a column lengthens,
 * it never overflows. Where it stops and what it becomes there is `RAIL_LAYOUTS` above,
 * one whole class list per shape; both keep the two properties the rail exists for, every
 * entry visible and no horizontal scrolling.
 *
 * Arrow-key navigation is the ARIA tab pattern: Up/Down as the orientation asks, plus
 * Left/Right for the grid the same list becomes on a phone, Home and End, wrapping at both
 * ends. Focus moves without following the link, because each entry is a route and
 * automatic activation would push a history entry per arrow press. The tab order holds one
 * stop for the whole rail, which is what a roving tabindex is for.
 */
export function TabsRail<T extends string>({
  items,
  label,
  layout = 'grid',
  className,
}: {
  items: TabItem<T>[];
  /**
   * What a screen reader calls this list. Worth setting when the page carries a second
   * tablist inside the rail's own panel: two unnamed lists of tabs on one page are two
   * lists a reader cannot tell apart.
   */
  label?: string;
  /** Which of the two documented shapes below; see `RAIL_LAYOUTS`. */
  layout?: RailLayout;
  className?: string;
}) {
  const links = useRef<(HTMLAnchorElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const at = links.current.findIndex((el) => el === document.activeElement);
    if (at < 0) return;
    const last = items.length - 1;
    const step =
      e.key === 'ArrowDown' || e.key === 'ArrowRight'
        ? 1
        : e.key === 'ArrowUp' || e.key === 'ArrowLeft'
          ? -1
          : 0;
    const to =
      step !== 0
        ? (at + step + items.length) % items.length
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? last
            : -1;
    if (to < 0) return;
    e.preventDefault();
    links.current[to]?.focus();
  }

  return (
    <div
      role="tablist"
      aria-label={label}
      aria-orientation="vertical"
      onKeyDown={onKeyDown}
      className={clsx(RAIL_LAYOUTS[layout], className)}
    >
      {items.map((it, i) => (
        <Fragment key={it.key}>
          {/* Where one kind of destination stops and the next begins (`startsGroup`). Two
              shapes, because the rail has two: a rule across the column at `xl`, and an
              upright hairline between two chips below it, rather than a forced line break
              that would cost a whole row of rail to say the same thing.

              `role="presentation"` because a `tablist` owns tabs: this is a drawing
              between two of them and must not be counted as one. */}
          {it.startsGroup && layout === 'wrap' && (
            <div
              role="presentation"
              className="max-xl:mx-1 max-xl:w-px max-xl:self-stretch max-xl:bg-line xl:my-1 xl:border-t xl:border-line"
            />
          )}
          {/* The named family of the `grid` shape (`groupLabel`), written where the plain
              rule above would go. It takes the whole width on the phone grid, or it would
              sit in one of the two columns with a calculator beside it.

              `aria-hidden`, like the rule above it: a `tablist` owns tabs, and a name
              inside it that is neither a tab nor hidden is counted as content of the list
              by the ARIA validators and read out between two entries by a screen reader.
              What it would say is already in the entries - "Capacité d'emprunt" names
              itself without the heading over it - so the family stays a scanning aid for
              the eye and the list stays eleven tabs for everyone else. */}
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
            // So the panel beside the rail can name the entry it belongs to.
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
 * One URL-driven tab. Split out of the bars above for one reason: `aria-selected`
 * is what a `role="tab"` says about itself, and `NavLink` only offers its active
 * state to `className` and to a child function, neither of which can put an
 * attribute on the anchor. `useMatch` is the same matcher NavLink runs, given the
 * same `end`, so the attribute and the styling cannot disagree.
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
  /**
   * Set by the rail, which needs the anchors to move focus between them. The bar
   * passes nothing, and then the roving tabindex below stays out of the way: every
   * tab keeps its natural stop in the tab order.
   */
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
  /** The 34px of a filter control rather than the 42px of a form field. See `CONTROL`. */
  dense?: boolean;
  /**
   * Decoration pinned inside the trailing edge of the field, alongside the
   * reveal toggle and the stepper below. It never takes the pointer, so it can
   * sit over text without becoming a target.
   */
  trailing?: ReactNode;
  /**
   * What the field means, or what is done with what is typed in it, behind the same
   * mark the rest of the app explains things with. Forms used to print this under the
   * box as a paragraph of small grey text, and a form of five fields then read as a
   * page of prose.
   */
  info?: string;
  /**
   * A standing note about the field, at the trailing end of the label row: what reads
   * what is typed here, which `info` says only to whoever hovers the mark.
   */
  mark?: ReactNode;
}) {
  const { t } = useTranslation('common');
  // The label is its own element rather than a box around the field as soon as a mark
  // sits beside it: inside the label, the mark's `aria-label` is read as part of the
  // field's own name, and the field would announce itself as a paragraph of method.
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  // Password fields get a reveal toggle and a Caps Lock warning.
  const isPassword = props.type === 'password';
  const [reveal, setReveal] = useState(false);
  const [caps, setCaps] = useState(false);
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
            // 42px, two short of the floor, on every form in the app; 34px where the box
            // stands in a row of filter controls rather than in a form.
            dense ? 'px-3 py-1.5' : 'px-3.5 py-2.5',
            'pointer-coarse:min-h-9',
            'placeholder:text-ink-faint',
            isPassword && 'pr-10',
            className,
          )}
          {...props}
          type={inputType}
          aria-invalid={error ? true : props['aria-invalid']}
          aria-describedby={
            clsx(props['aria-describedby'], error && `${fieldId}-error`) || undefined
          }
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
            // 28px, and it fits: the field it sits in is 36px under a coarse pointer,
            // and the `pr-10` that reserves its lane is wider than the eye either way.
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
      {error && (
        <p id={`${fieldId}-error`} role="alert" className="mt-1.5 text-sm text-negative">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The bare box of a figure a calculator recomputes on every keystroke. Text and not
 * `type="number"`, which Chromium fills by dropping the comma and the spaces of
 * "1 234,56" and reading 123456: what is typed is read the way an amount is
 * (`decimalNumber`), and kept as typed while the box has focus; out of it, the box shows
 * the figure actually used. A blank box reports `null`.
 */
export function DecimalInput({
  value,
  onValue,
  maxDecimals = 4,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | null;
  onValue: (v: number | null) => void;
  maxDecimals?: number;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      value={typed ?? (value === null ? '' : formatNumber(value, { maxDecimals }))}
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
 * The notation a date box asks for, in the reader's letters and in their own order.
 *
 * Assembled from the three words rather than held as one string per format: the letters
 * are translated, the order is not, and a pattern written out per language per format is
 * where the two quietly stop agreeing.
 */
function useDatePattern(fmt: DateFormat): string {
  const { t } = useTranslation('common');
  return dateInputPattern(
    { day: t('date.day'), month: t('date.month'), year: t('date.year') },
    fmt,
  );
}

/**
 * A day, typed.
 *
 * It takes every notation and writes back the one the reader chose: `lib/date.ts` holds
 * why, and does the reading. What is left here is what the reader sees of that decision.
 *
 * `value` is the stored `YYYY-MM-DD`; `onChange` is handed that day, `''` when the text
 * is not one, and, second, the text as it was typed. The second argument is what tells
 * an empty field from an incomplete one, and they are not the same gesture: a field left
 * blank asks for the day on record to be taken away, a field holding `15/01` is a day
 * still being typed. Both reach `''`, so a caller reading only the first argument erases
 * the column when the reader merely stopped halfway, which is what the property dialog
 * did. `dateRefusal` is what such a caller asks about the text. Callers that have one
 * answer for both take the first argument and ignore this.
 *
 * The box follows `value` when it changes from elsewhere, a form loaded, a period
 * picked, a row reset, but it does not fight the reader mid-entry. Backspacing once in
 * `15/01/2015` makes the day fall to `''`, and resynchronising on that alone wiped the
 * four characters still under the cursor: the reader saw an empty field, read it as the
 * erasure they had started, and met a refusal over a box showing nothing. So the text is
 * replaced only when `value` is no longer the day that text spells.
 *
 * **The box rewrites itself on the way out, not while it is being typed.** Reformatting a
 * character at a time fights the cursor, so the text stands exactly as entered until focus
 * leaves, and only then becomes the day in the reader's own notation. That rewrite is the
 * confirmation: type `2026-01-12` with `12 janv. 2026` set and the box answers in words.
 *
 * **What it understood is spelled out underneath when two numbers could be read either
 * way.** `03/04/2026` is two real days and only the reader knows which they meant; a date
 * read the wrong way raises nothing, it just saves the wrong day. The line is dropped once
 * the box itself names the month, which is the same sentence said twice, and it waits for
 * the reader to type: a day the screen filled in is nobody's mistake to catch.
 *
 * **What it could not read is said out loud too.** `31/02/2026` reached `onChange` as the
 * empty day and nothing else happened: no mark on the box, no sentence, and a Save button
 * going grey across the form with no cause a reader could see. The absence of the line
 * above is no signal either, since it only ever speaks about an ambiguous date. So the
 * box says it itself, in the two cases `dateRefusal` tells apart: a day the calendar does
 * not have is answered at once, and a date still being typed waits for the way out of the
 * box, because `15/01` is halfway to a day and not a mistake.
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
  // Whether the reader has left the box since their last keystroke, which is when a date
  // that is merely unfinished becomes a date they are done with.
  const [left, setLeft] = useState(false);
  useEffect(() => {
    setText((shown) =>
      value === (readDateInput(shown, fmt)?.iso ?? '') ? shown : renderDateInput(value, fmt),
    );
  }, [value, fmt]);

  // The day it understood, said in full, on the one text that leaves it a choice: two
  // numbers, neither of them a month the reader named.
  const read = readDateInput(text, fmt);
  const understood =
    edited && read?.ambiguous && !/\p{L}/u.test(text) ? spellDate(read.iso) : undefined;
  // Why nothing was read, and whether it is time to say so: see the note above.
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
        // Digits are all the box ever needs, whatever notation it writes back in.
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
  /** Set only when the card is a link target, so a fragment can land on it. */
  id?: string;
  /**
   * Set only when the card's own width is what decides what it draws. `overflow-hidden`
   * belongs on any card that is measured this way: it is what zeroes a flex item's
   * automatic minimum size, so the content can no longer push the box it is measured
   * against.
   */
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
 * A card's legend that takes the height the card has left and scrolls past it, its cut
 * edge faded. From `lg` only, where the overview's row fixes that height; stacked, the
 * card simply grows. `contain-size` is what keeps the list from asking the row for its
 * own height.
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
    // Overflowing, the scroller is a tab stop of the browser's making. Its ring is drawn
    // here, since the fade's mask would cut one drawn on the scroller itself.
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

/**
 * The name of a card or of a section inside one, with the explanation of what it holds
 * folded behind the app's information mark rather than printed under the heading.
 *
 * Both halves matter. A page drawing its own heading and then a paragraph of small grey
 * text under it is what makes a screen unreadable at a glance; `info` sends that
 * paragraph to `InfoDot`, the one bubble the whole app explains things with. `aside`
 * stays visible, for the handful of words that say what the card is rather than how it
 * works.
 */
export function SectionTitle({
  title,
  info,
  aside,
  level = 2,
  size = 'lg',
  className,
}: {
  title: string;
  /** Sent behind the mark. Nothing is drawn when it is absent. */
  info?: string;
  /** A few words kept visible on the same line, opposite the title. */
  aside?: string;
  /** The heading level, for a section nested inside another. */
  level?: 2 | 3;
  /** `sm` for a heading inside a card that already has one of its own. */
  size?: 'lg' | 'sm';
  className?: string;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className={clsx('flex flex-wrap items-baseline justify-between gap-x-3', className)}>
      {/* The mark is beside the heading and never inside it: inside, its `aria-label` is
          read as part of the heading's own name, and a screen reader would announce the
          section as a paragraph of method. */}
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
      {aside && <span className="text-xs uppercase tracking-wider text-ink-faint">{aside}</span>}
    </div>
  );
}

/** A small spinning ring, sized to the current font. For inline button busy states. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-hidden
      // The arc is set here and not by `border-current border-t-transparent`: index.css
      // closes with an unlayered `* { border-color: var(--line) }`, which beats every
      // layered utility, so both halves painted `--line` and the ring turned as a plain
      // closed circle with nothing in it to see move.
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

/** The first lot of `items`, grown one lot at a time; `left` is how many are still held back. */
export function useLot<T>(items: readonly T[]) {
  const [n, setN] = useState(LOT);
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
      <Button variant="outline" onClick={onClick} disabled={loading}>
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
 * A few shimmering lines standing in for a list or a form that has not arrived.
 *
 * Use it wherever the alternative would be a sentence, because a sentence written before
 * the answer is a claim: "Aucune autre session active" printed over a request still in
 * flight tells a reader that a device they came here to revoke is already gone. Lines say
 * the same "not yet" and claim nothing.
 *
 * Nothing is drawn at all until the wait has lasted `PENDING_DELAY_MS`, so a fast answer
 * is met by the answer rather than by a flash of grey. The sentence a screen reader hears
 * is said from the first frame, since it has no lines to look at.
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
  /**
   * One short sentence under the name, saying what the entry means.
   *
   * For a list whose entries are not self-evident from two words: the net and gross
   * readings of a wealth are one subtraction apart, and the name of each is the name of
   * the other with a different adjective. The trigger never shows it, because the trigger
   * is a heading and a definition under a heading is a second heading.
   */
  hint?: string;
  /**
   * An entry the list shows and refuses, its `hint` saying why.
   *
   * Shown rather than dropped: a list that is two entries long one minute and one the
   * next tells a reader nothing about what happened to the other, and the reason is the
   * one thing they need. `aria-disabled` and not the attribute, so the entry keeps its
   * place in the tab order and is read out with its sentence instead of being skipped.
   */
  disabled?: boolean;
}

/**
 * Themed dropdown replacing the native <select>, so the popover matches the
 * site (surface, borders, brand accent) instead of the OS widget. Closes on
 * outside click; `buttonClassName` lets callers restyle the trigger (e.g. the
 * large display variant used for net/gross).
 *
 * What it owes a visitor with no mouse:
 *
 *  - The trigger says that it opens something and whether that something is open
 *    (`aria-haspopup`, `aria-expanded`). Without them a reader hears a button whose
 *    label is the current value and nothing about there being a list behind it
 *    (WCAG 4.1.2).
 *  - The list owns options. `role="listbox"` over a stack of plain buttons is a listbox
 *    with no options in it, which a screen reader announces as such (WCAG 1.3.1).
 *  - `Escape` closes it and gives focus back to the trigger. Without it the only ways
 *    out are a mouse click outside and a `Tab` that walks into the page while the list
 *    stays open on top of it.
 *  - Focus moves to the chosen option when it opens, and the list closes when focus
 *    leaves it. The options are real buttons, so the tab order is not the difficulty:
 *    going in and coming back is.
 *  - The list itself has a name. `listbox` is a role whose name comes from the author,
 *    so a caller that passes no `ariaLabel` would open a list announced as "list box"
 *    and nothing else (WCAG 4.1.2). It falls back to being labelled by its own
 *    trigger, which is what a visitor reads to know what the list is for.
 *
 * `more` adds a second screen to the panel and owes the same four. The listbox is a box
 * of its own inside the panel rather than the panel itself, so the entry that opens that
 * screen is a sibling of the options and not a child the role forbids; the screen is
 * announced when it replaces the list, and the caller places the focus on its first
 * field.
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
}: {
  value: T;
  onChange: (v: T) => void;
  options: SelectOption<T>[];
  /** What the trigger reads while the value is none of the options: a required choice with no default. */
  placeholder?: string;
  /** Why the last submit refused this choice, said under it, as `TextField` does. */
  error?: string | null;
  buttonClassName?: string;
  align?: 'left' | 'right';
  ariaLabel?: string;
  fullWidth?: boolean;
  /**
   * The trigger with the padding of a cell rather than of a field: for a control that
   * shares a line with two others instead of owning one.
   *
   * It takes eight pixels off each side and two off the top and bottom, and nothing else
   * changes -- the border, the type size, the list and the 36px floor are the ones every
   * other `Select` draws, because a denser control is still a control a finger has to
   * hit. Sixteen pixels is what a month name and a year need to stay readable beside an
   * amount in a 315px column; see the history rows of `SalaryInflation`.
   */
  dense?: boolean;
  /**
   * Put each entry's `hint` beside its name instead of under it, for a list whose hints
   * are facts rather than definitions.
   *
   * The ten windows carry a date, and a date is three words. Measured in the card:
   * stacked, an entry is 54px and the list is 272 by 550, which is a menu that fills a
   * phone from the trigger to the fold; beside the name, an entry is 32px and the same
   * list is 272 by 330. The same ten, the same dates, 220px less of screen.
   *
   * Not for a hint that is a sentence: the net/gross readings define themselves in a
   * clause each, and a clause beside a name is a line nobody finishes reading.
   */
  hintBeside?: boolean;
  /**
   * A last entry under a separator that puts something else in the panel, for the one
   * answer a list cannot hold: a period given as two days among ten shortcuts.
   *
   * It is not an option and does not sit inside the listbox. It picks no value, it
   * changes what the panel shows, and the first thing on that screen is the way back.
   * Here rather than in the caller because the panel is here: Escape, the focus leaving,
   * the placement against the card's edge and the listbox's own name are written once,
   * and a second panel drawn beside this one would be a second set of all four.
   */
  more?: {
    /** The entry at the foot of the list. */
    label: string;
    /** The way back to the shortcuts, at the head of the other screen. */
    back: string;
    /** That screen. `done` closes the whole control and gives the trigger its focus. */
    panel: (done: () => void) => ReactNode;
  };
}) {
  const [open, setOpen] = useState(false);
  // Which of the two screens the panel is showing. Reset on the way out, so reopening
  // lands on the list whatever was last on screen.
  const [onMore, setOnMore] = useState(false);
  useEffect(() => {
    if (!open) setOnMore(false);
  }, [open]);
  const current = options.find((o) => o.value === value);
  // Whether this list defines its entries, which decides how wide it opens. Asked of the
  // options rather than passed in, so a caller that writes one definition cannot forget
  // to say it wrote one.
  const described = options.some((o) => o.hint);
  // Where focus lands when the current value is not among the options: the first entry
  // this list will actually accept. -1 where it would accept none, which autoFocuses
  // nothing rather than opening on an entry that refuses the click it invites.
  const firstOffered = options.findIndex((o) => !o.disabled);
  const trigger = useRef<HTMLButtonElement | null>(null);
  // The list's fallback name, and the reason it has an id at all. See the listbox below.
  const triggerId = useId();
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [shift, setShift] = useState(0);
  const [tallest, setTallest] = useState<number>();
  /* A list is placed from one edge of its trigger and sized by its own content, so a
     wide list on a trigger near an edge hangs off it: the ten windows are 272px on a
     trigger 37px from the left of a 390px phone, and `align="right"` put two thirds of
     them past the screen. Pulled back inside the window, and inside the card, because
     `.animate-rise` makes every `Card` a stacking context -- a list spilling past that
     edge is painted *under* the next card, and the press meant for it lands there.

     The correction is added to the one in force, so reopening measures the list where
     it is rather than where it was first drawn. */
  useLayoutEffect(() => {
    if (!list) return;
    const r = list.getBoundingClientRect();
    const card = list.closest('.rounded-card')?.getBoundingClientRect();
    const right = Math.min(window.innerWidth - 8, card ? card.right - 4 : Infinity);
    const left = Math.max(8, card ? card.left + 4 : -Infinity);
    const delta = Math.round(Math.max(left - r.left, Math.min(0, right - r.right)));
    if (delta) setShift((s) => s + delta);
    // And as tall as the window below it allows, rather than the one height that suits
    // every list: ten windows are 328px under a mouse and 448 under a thumb, and the
    // phone that gives the thumb its floor has the room for them.
    setTallest(Math.max(200, Math.round(window.innerHeight - r.top - 8)));
  }, [list]);
  const close = (giveFocusBack: boolean) => {
    setOpen(false);
    if (giveFocusBack) trigger.current?.focus();
  };
  // `Escape` closes the list and nothing else. Through the dialogs' own stack, because a
  // handler on this control is never reached: `useDialogFocus` listens on the document in
  // the capture phase, and an `Escape` meant for this list was closing the whole dialog
  // around it, form and all, before anything here ran.
  useEscapeLayer(open, () => close(true));
  return (
    // `min-w-0` here and on the label below: the button already truncates, but a
    // flex item's automatic minimum is its content, so the truncation never got a
    // chance and the control simply overflowed whatever held it.
    <div
      className={clsx('relative min-w-0', fullWidth ? 'block w-full' : 'inline-block')}
      // A list left open behind a visitor who tabbed away is an overlay nobody can see
      // the point of and nothing can close but a mouse. `relatedTarget` is where focus
      // is going: inside this control, nothing happens.
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        ref={trigger}
        id={triggerId}
        // The words on screen first: a voice-control user says what they see (WCAG 2.5.3).
        aria-label={ariaLabel && `${current?.label ?? (placeholder || value)}, ${ariaLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${triggerId}-error` : undefined}
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          // The 36px floor rides with the default trigger only. A caller passing
          // `buttonClassName` is drawing its own control (the large net/gross
          // display), and inheriting a minimum it never asked for is how a
          // deliberate size quietly stops being one.
          buttonClassName ??
            clsx(
              'pointer-coarse:min-h-9',
              // `field-border` rather than a border-colour utility. This trigger draws
              // a field box and stands beside native fields in the same form, and
              // index.css gives that class the one border colour with a contrast floor
              // (WCAG 1.4.11: the box is the whole statement that there is something to
              // pick here). A `border-line-strong` here paints `--line` and never
              // `--line-strong`, for the reason the Switch's own comment gives.
              fullWidth
                ? clsx(
                    'field-border flex w-full items-center justify-between rounded-[var(--radius-sm)] border bg-surface text-sm text-ink',
                    dense ? 'gap-1 px-2.5 py-2' : 'gap-1.5 px-3.5 py-2.5',
                  )
                : // 34px tall under a fine pointer, which is the height of the chip
                  // groups this trigger shares a card header with (`ViewToggle`, and
                  // the window chips before it). It was 38px on `py-2`, past the 36px
                  // floor a thumb puts under it, so a row read with a mouse was drawn at
                  // the size a thumb asks for. The floor above is untouched: 36px is
                  // still what a coarse pointer gets, at every width.
                  //
                  // `max-w-full` is what makes the `truncate` below mean anything: an
                  // inline-flex box takes its own content's width, so the trigger kept
                  // its full 158px inside a 104px slot and lay over whatever stood next
                  // to it -- the breakdown's two view buttons, at every width under 265px
                  // and so at 1024 in the layout as it shipped.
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
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            ref={setList}
            style={{ transform: `translateX(${shift}px)`, maxHeight: tallest }}
            className={clsx(
              // `max-h-72` until the layout effect below has measured the room there
              // actually is under the trigger, which is the height that then applies.
              'absolute z-20 mt-1 max-h-72 overflow-auto overscroll-contain rounded-[var(--radius-sm)] border border-line bg-surface p-1 shadow-[var(--shadow-card)]',
              // Wide enough for a sentence where the entries carry one, and the width the
              // app's other lists have always had where they do not. 11rem would wrap a
              // definition onto four lines, which is a paragraph and no longer a label.
              // 17rem is what the longest of them takes in two, and it still fits inside
              // the card on a 390px phone.
              described ? 'min-w-[17rem]' : 'min-w-[11rem]',
              align === 'right' ? 'right-0' : 'left-0',
            )}
          >
            {onMore && more ? (
              <div role="group" aria-label={more.label}>
                {/* The panel's content has just been replaced under a reader who cannot
                    see it happen; the focus landing in the first field says which field
                    it is and nothing about the list being gone. */}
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
                <div
                  role="listbox"
                  // `listbox` takes its name from the author and from nothing else: with
                  // no `ariaLabel`, sixteen of this app's twenty-six lists opened as
                  // "list box" and nothing else (WCAG 4.1.2), which is what the overlay
                  // run of `tools/a11y.mjs` found. The trigger is the fallback because it
                  // is the one thing on screen that says what the list is for: it carries
                  // the current value, and when the control sits inside a `<label>`
                  // (which a `<button>` is labelable by) it carries that field's label
                  // too.
                  aria-label={ariaLabel}
                  aria-labelledby={ariaLabel ? undefined : triggerId}
                >
                  {options.map((o, i) => (
                    <button
                      key={o.value}
                      type="button"
                      role="option"
                      aria-selected={o.value === value}
                      // Announced as refused and still reachable, which is the whole point of
                      // the entry: the sentence under its name is why it is refused, and a
                      // `disabled` attribute would take it out of the tab order and read it to
                      // nobody.
                      aria-disabled={o.disabled || undefined}
                      // The one the list opens on, so focus goes into the list rather than
                      // staying on the trigger with the list floating unreachable above. The
                      // first one it can offer when the current value is not among the options,
                      // which is what a placeholder is: otherwise that list opens focused on
                      // nothing, or on the one entry it is about to refuse.
                      autoFocus={current ? o.value === value : i === firstOffered}
                      onClick={() => {
                        if (o.disabled) return;
                        onChange(o.value);
                        close(true);
                      }}
                      className={clsx(
                        // The floor rides with the entry and not with the list: an entry is
                        // 32px tall on `py-1.5`, which is what a mouse needs and eight pixels
                        // short of what a finger does. Measured at 166 by 32 in every list of
                        // the app by the overlay run of `tools/touch.mjs`, which is the only
                        // sweep that opens one.
                        'flex w-full rounded-[var(--radius-sm)] px-3 text-left text-sm transition-colors pointer-coarse:min-h-9',
                        // A defined entry is two lines and stacks them; the rest keep the one
                        // row every other list in the app draws.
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
                            // A fact fits on its line or the row it shares stops being one row.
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
        </>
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
 * The same dropdown as `Select`, for a question that takes more than one answer.
 *
 * A popover of tick boxes and not a dialog: eight boxes are not worth a modal, and the
 * trigger has to keep its place in the card header beside the period chips. It is also
 * not a list of chips laid out in the open, because the header already wraps onto a
 * second row on a phone and eight always-visible boxes would take a third.
 *
 * The trigger carries no words: a funnel, and beside it the number of ticked boxes as
 * soon as there is one. "Toutes les catégories" took more room to say it filtered
 * nothing than the two other controls of that header together, and its width moved on
 * every click because it followed the names. `emptyLabel` is still what the first entry
 * of the list reads, and that state is a real answer rather than a blank: the caller
 * decides what no restriction means (for the wealth filter, all of them) and that entry
 * is the way back to it. An empty selection that showed an empty screen would be a
 * control whose one clumsy click loses the page.
 *
 * With the words gone, `summarize` is the whole of what a reader who cannot see the
 * badge is told, so it writes the accessible name rather than a label: it names the
 * control and what is ticked in one sentence, and `ariaLabel` is what is left when
 * nothing is.
 *
 * The a11y contract is `Select`'s, with the one difference the role asks for:
 * `aria-multiselectable` on the listbox, so a reader is told the options are not
 * exclusive before ticking one and finding the list still open. The list stays open on
 * a click, since a set is built one box at a time; Escape and a focus leaving the
 * control are what close it, exactly as above.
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
  // The same stack, for the same reason as `Select` above.
  useEscapeLayer(open, () => {
    setOpen(false);
    trigger.current?.focus();
  });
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
        aria-label={name}
        title={name}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        // `Select`'s inline trigger, utility for utility and for the reasons given there.
        className="field-border control-fill pointer-coarse:min-h-9 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink-soft hover:text-ink"
      >
        {/* The strut that keeps this trigger the height of its neighbours. `py-1.5` and
            `text-sm` give the other controls of that header 34px off a 20px line box;
            a 16px glyph alone would make this one 30px. */}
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
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            role="listbox"
            aria-multiselectable
            aria-label={ariaLabel}
            aria-labelledby={ariaLabel ? undefined : triggerId}
            className={clsx(
              'absolute z-20 mt-1 max-h-72 min-w-[13rem] overflow-auto overscroll-contain rounded-[var(--radius-sm)] border border-line bg-surface p-1 shadow-[var(--shadow-card)]',
              align === 'right' ? 'right-0' : 'left-0',
            )}
          >
            {/* The way back, and the state the control starts in. Above the boxes rather
                than beside them as a "clear" link, because it is one of the answers:
                ticking nothing and ticking this are the same request. */}
            <button
              type="button"
              role="option"
              aria-selected={picked.length === 0}
              autoFocus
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
                  {/* Drawn, never an <input>: the button already carries the state to a
                      screen reader through `aria-selected`, and a real checkbox inside it
                      would say it twice and take a tab stop of its own. */}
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
        </>
      )}
    </div>
  );
}

/**
 * An on/off control for a setting that takes effect as it is flipped, rather than on
 * a form's submit. 44 by 25, fully rounded, --line-strong at rest and --brand in
 * motion, with a 19px knob sliding the 19px between the two ends in 160ms.
 *
 * A `<button>` and not a `<div>`, and that is the whole reason it is a button: the
 * element already activates on both Space and Enter, already sits in the tab order,
 * and already takes `disabled`. `role="switch"` narrows what a reader announces from
 * "button" to "switch, on/off", and `aria-checked` is what carries the state to it.
 * A div would have needed every one of those written by hand, which is how they end
 * up half-written.
 *
 * The state is never carried by colour alone, and this was measured rather than
 * assumed. Two things say it besides the hue:
 *
 *  - The knob's position, 3px from one end or 3px from the other. That only counts if
 *    the knob can be seen against its own track, and a --surface knob cannot: against
 *    --line-strong it runs from 1.38:1 (ayu light) to 2.01:1 (github light), which is
 *    no knob at all. Hence the --ink ring, which carries the off state where the fill
 *    cannot. Across the twelve palettes in both appearances the better of the two
 *    edges never drops under 3.64:1 off (solarized light) and 5.14:1 on (ayu light),
 *    where the fill alone already clears it. Contrast is a luminance ratio, so those
 *    are the greyscale figures.
 *  - The word beside it, which every call site here already showed next to the box
 *    this replaces. It is `aria-hidden` because the switch says the same thing through
 *    `aria-checked`, and a reader should hear the state once.
 *
 * So the accessible name is the setting, never the state: pass `labelledBy` pointing
 * at the heading that names it, or `label` when there is no such heading.
 *
 * `disabled` reaches the element as `aria-disabled` and a guard, never as the
 * attribute, and that is not a detail. These settings save as they are flipped, so
 * the call sites hold the switch shut while the request is in flight. A browser blurs
 * an element the moment it takes the real attribute: pressing Space here moved the
 * focus to `<body>` (seen in Chromium against a running instance), so a reader working
 * by keyboard flipped one switch and was dropped at the top of the document, with the
 * second switch reachable only by tabbing the whole page again. `aria-disabled` says
 * the same thing to a screen reader and keeps the focus where the reader put it.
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
  /** Accessible name, when no visible heading already spells it out. */
  label?: string;
  /** Id of the visible heading that names the setting. Preferred over `label`. */
  labelledBy?: string;
  describedBy?: string;
  /**
   * Id of the region this switch brings into being, when it commands one. A switch
   * that only writes a setting leaves this alone; one that reveals a field owes the
   * reader the link between the two.
   */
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
        // The track is 44 by 25, so it is two thirds of a target: a switch is drawn flat
        // and cannot be grown to 36 tall without becoming another control. What a finger
        // needs is the tap, not the drawing, so an empty `::after` takes the missing
        // pixels above and below and nothing on screen moves. Only on a coarse pointer.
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
        // The ring colour is set here and not by a `border-ink` class, and it has to
        // be. index.css closes with an unlayered `* { border-color: var(--line) }`,
        // and unlayered CSS beats every layered rule whatever its specificity, so
        // Tailwind's border-colour utilities never land: `border-ink` painted --line
        // instead, measured in Chromium against a running instance, which put the
        // resting knob at 1.35:1 rather than the 11.00:1 it was designed for. (The
        // same rule quietly overrides `border-line-strong` on every field in the app;
        // that is older and wider than this component and is left alone here.) The
        // value is still the token, so the ring follows the reader's palette.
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
 * The small button that switches a view: the window chips over the wealth curve,
 * net/invested on Performance, grouped/flat on the accounts table, the two readings
 * of the allocation ring.
 *
 * The chosen one is named by a 1px `--ink` box, not by a fill, and that is a contrast
 * result rather than a taste. A fill has to be seen before it says anything, and none of
 * this app's three grounds shows itself against the card it would sit on: `--surface-2`
 * on `--surface` is 1.06:1 at its widest of the twenty-four palettes, `--paper` on it
 * 1.00:1, against the 3:1 a meaningful part of a control owes. So no fill at all, and the
 * distinction moves onto the box, where `--ink` on `--surface` is 5.61 at its floor
 * (solarized dark) and far over that 3:1. `chipContrast.test.tsx` measures all of it.
 *
 * Legibility is not half of that argument: the label over a `--surface-2` fill reads 4.53
 * at its worst of the twenty-four palettes (solarized dark), over the 4.5 it owes, and the
 * test above measures it. What such a fill fails is the 3:1 it owes as a part of a control
 * that carries meaning, which is the paragraph above.
 *
 * The box also settles the second question, which is what a reader who cannot separate
 * two hues has to go on: a box is a shape, and it is there or it is not. Nothing here
 * reads as a colour.
 *
 * It is an inset shadow and not a border, which is not a preference. `index.css` ends
 * with an unlayered `* { border-color: var(--line) }`, and unlayered rules beat every
 * `@layer` including the one Tailwind puts its utilities in, so `border-ink` renders
 * `--line` and the chosen chip was invisible. Measured in a real browser, where the
 * chosen chip and its neighbour came back with the same computed border colour. A
 * shadow is not that rule's business, and it takes no room either, so the resting chip
 * needs nothing to keep the row from shifting when the answer moves.
 *
 * 24px tall as drawn, which is a pointer's target and not a thumb's. The floor takes
 * the height to 36px under a coarse pointer and leaves it alone under a fine one, so
 * the row keeps the density it was drawn with wherever a pointer is the tool, at
 * every width. The box grows, the pill does not: same type step, same padding, same
 * radius. A `<button>`
 * centres its label horizontally on its own but not vertically once a minimum
 * height exceeds the content, hence `inline-flex`, which draws identically at the
 * size the chip already was.
 *
 * The width takes the minimum too, and every row of chips in the app has room for
 * it: three modes in Preferences, two on Performance, two in the Sankey, five plus
 * a sixth in Budget, whose row measures 239px of the 308px a 390px card offers. A chip
 * that is given no room to reach 36px shrinks as it always did, which is the honest
 * failure mode.
 *
 * `icon` is for the chip whose whole label is a glyph. The horizontal padding a word
 * needs makes a 16px glyph sit in a squat 40x24 lozenge, so such a chip takes the
 * same padding on all four sides and comes out 28px square: the size the allocation
 * card's view pair is drawn at, which is the app's other icon-only pair. It is a
 * padding switch and nothing else, so the pill keeps its radius, its type step, its
 * colours and the same 36px floor under a thumb. Pass the glyph at 16px.
 */
export function Chip({
  active,
  icon = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; icon?: boolean }) {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center rounded text-xs font-medium tabular-nums transition-[color,box-shadow]',
        icon ? 'p-1.5' : 'px-3 py-1',
        'pointer-coarse:min-h-9 pointer-coarse:min-w-9',
        // `hover` moves the ink and never the ground, for the reason the chosen state
        // has: the only fill a hover could paint is the one that does not show itself.
        // `--ink-soft` on `--surface-2` clears the label's floor by three thousandths
        // (4.50, tokyo-night light), which is no room for a wash on top of it either.
        active ? 'text-ink shadow-[inset_0_0_0_1px_var(--ink)]' : 'text-ink-soft hover:text-ink',
        className,
      )}
      {...props}
    />
  );
}

/**
 * A link that says it leads elsewhere: a bordered pill with an arrow, the house
 * affordance for "this is a door, not a word".
 *
 * It was drawn four times before it was a component - the Learn area's cross-reference
 * row, the Monte-Carlo sources, the cushion card's way back into the course, and now the
 * links between two calculators - with the same thirteen utilities copied each time.
 * Three of those copies had the same reason for not reusing the first: `CrossRefs` reads
 * its wording from the `learn` namespace, which is registered lazily and carries the whole
 * course text, so a page outside the Learn area that rendered it would either show raw
 * keys or pull several hundred kilobytes of chapters into its own bundle. That reason is
 * about where the words come from and never about how the pill is drawn, which is why the
 * drawing is the part that moves here: the callers keep their own namespace and their own
 * data, and stop keeping their own class list.
 *
 * The text alone rarely says what it opens - a section title, a glossary term, a
 * calculator's name - so every caller passes an `aria-label` naming the kind of
 * destination, in its own words.
 *
 * `pointer-coarse:min-h-9` and `inline-flex`, not `inline`: an inline box takes the
 * height of its line and the 36px floor cannot grow it, which left one of these links
 * 15px tall under a finger.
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
      {/* The label in its own element rather than as bare text: a text node in a
          flex row is an anonymous item that will not shrink below its longest
          word, so on a narrow tile it pushed the info dot out of the tile and,
          on the three plus-value tiles, off the page. Wrapped and allowed to break, the pair
          stays inside whatever width the tile ends up with. */}
      <p className="flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
        <span className="min-w-0 wrap-anywhere">{label}</span>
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
      {sub && <p className={clsx('text-xs', !card && 'mt-0.5', subClass ?? valueClass)}>{sub}</p>}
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
 * What a page shows before it has anything to show: what it is, what will appear
 * here, and the one action that fills it. Modelled on the goals card, which said
 * all three first, so a reader landing on a page for the first time meets the same
 * shape everywhere rather than a different half-answer per page.
 *
 * `action` is the button, and it is optional on purpose: a page whose emptiness the
 * reader cannot act on from here (an history that only time fills) says so and stops
 * rather than inventing a button that leads nowhere.
 */
/**
 * The size at which a figure in the numerals font, every glyph of which is 0.6em wide,
 * fills the line of its `@container` and no more, capped at the size its parent sets: a
 * large amount steps down rather than losing digits to an ellipsis. `reserve` is whatever
 * else shares the line.
 */
export const fitFigure = (text: string, reserve = '0px') => ({
  fontSize: `min(1em, calc((100cqi - ${reserve}) / ${text.length} / 0.6))`,
});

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
      {/* One sentence under a heading, so the sentence measure. What was here was
          Tailwind's own prose ceiling, 65ch: a number this block never chose and could
          not be argued with from here. `index.css` is where the three measures are set
          out and where this one is argued. The old class is named in words rather than
          spelled, for the reason `test/measure.test.ts` gives. */}
      <div className="measure-line flex flex-col items-start gap-1">
        <h2 className="font-display text-lg tracking-tight">{title}</h2>
        <p className="text-sm text-ink-soft">{help}</p>
        {action && <div className="mt-3">{action}</div>}
        {footnote && <p className="mt-3 text-xs text-ink-faint">{footnote}</p>}
      </div>
    </Card>
  );
}

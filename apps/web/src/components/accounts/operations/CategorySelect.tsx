import { clsx } from 'clsx';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  FAMILY_ICON,
  IconArrowLeft,
  IconClose,
  IconChevronRight,
  IconFamily,
  IconSearch,
  IconTick,
  IconUncategorized,
} from '../../icons';
import {
  FAMILY_COLOR,
  foldForSearch,
  groupCategories,
  type CategoryNode,
} from '../../../lib/categoryTree';
import { useMediaQuery } from '../../../lib/useMediaQuery';
import { useEscapeLayer } from '../../../lib/useEscapeLayer';
import type { TxRow } from '../../../lib/movements';
import { composing } from '../../../lib/ime';

/** Below `sm`, where the picker is a sheet rather than a popover. */
const SHEET = '(max-width: 39.99rem)';

/** The family's drawing on a wash of its hue; neutral for a family the reader made. */
function FamilyMark({ family, large = false }: { family?: CategoryNode; large?: boolean }) {
  const key = family?.seedKey ?? '';
  const Icon = family ? (FAMILY_ICON[key] ?? IconFamily) : IconUncategorized;
  const hue = family ? (FAMILY_COLOR[key] ?? 'var(--ink-soft)') : 'var(--ink-faint)';
  // A chart hue drawn as the icon falls under 3:1 on most palettes: it only paints the wash.
  const color = family ? 'var(--ink-soft)' : hue;
  const size = large ? 16 : 13;
  return (
    <span
      aria-hidden
      className={clsx(
        'inline-flex shrink-0 items-center justify-center rounded-[var(--radius-sm)]',
        large ? 'size-7' : 'size-5',
      )}
      style={{ color, backgroundColor: `color-mix(in oklab, ${hue} 14%, transparent)` }}
    >
      <Icon width={size} height={size} />
    </span>
  );
}

/** One line of the list: what choosing it files the operation under, or the family it opens. */
interface Entry {
  key: string;
  /** null files the operation nowhere. */
  id: string | null;
  name: string;
  family?: CategoryNode;
  /** The line under the name: the family of a search result, or "the whole family". */
  context?: string;
  /** How many sub-categories choosing it reveals, instead of choosing it. */
  opens?: number;
}

/**
 * The category of one operation, changed where it is read.
 *
 * Opens on the families, each with its drawing and hue; a family opens on its own
 * sub-categories, and typing searches the whole tree at once. Named after the operation it
 * categorises, because the 189 of them are otherwise one unnamed control read 189 times.
 * Nothing but the trigger is mounted until the reader reaches for it.
 */
export function CategorySelect({
  tx,
  categories,
  onChange,
  saving = false,
  disabled = false,
  placeholder,
  className,
}: {
  tx: TxRow;
  categories: CategoryNode[];
  onChange: (categoryId: string | null) => void;
  /** Shown instead of "Uncategorized" when the operation has no category, or one not in `categories`. */
  placeholder?: string;
  /** The choice shown is not saved yet. */
  saving?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('pages');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = categories.find((c) => c.id === tx.categoryId);
  const family = current?.parentId ? categories.find((c) => c.id === current.parentId) : current;
  const label = current
    ? family && family !== current
      ? `${family.name} > ${current.name}`
      : current.name
    : (placeholder ?? t('transactions.uncategorized'));
  // A family with its own icon is already named by it; `title` keeps the full path.
  const shown =
    current && family !== current && FAMILY_ICON[family?.seedKey ?? ''] ? current.name : label;
  const close = (giveFocusBack: boolean) => {
    setOpen(false);
    if (giveFocusBack) trigger.current?.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        aria-label={t('transactions.categoryOf', { label: tx.label })}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-busy={saving || undefined}
        disabled={disabled}
        title={label}
        onClick={() => setOpen(true)}
        className={clsx(
          'field-border control-fill inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border bg-surface py-1 pr-2 pl-1 text-left text-xs text-ink-soft transition-colors hover:text-ink pointer-coarse:min-h-9',
          saving && 'animate-pulse motion-reduce:animate-none motion-reduce:opacity-60',
          className,
        )}
      >
        <FamilyMark family={family} />
        <span className="min-w-0 truncate">{shown}</span>
      </button>
      {open &&
        createPortal(
          <CategoryPanel
            tx={tx}
            categories={categories}
            anchor={trigger.current!}
            onPick={(id) => {
              close(true);
              if (id !== (tx.categoryId ?? null)) onChange(id);
            }}
            onClose={close}
          />,
          document.body,
        )}
    </>
  );
}

function CategoryPanel({
  tx,
  categories,
  anchor,
  onPick,
  onClose,
}: {
  tx: TxRow;
  categories: CategoryNode[];
  anchor: HTMLElement;
  onPick: (id: string | null) => void;
  onClose: (giveFocusBack: boolean) => void;
}) {
  const { t, i18n } = useTranslation('pages');
  const sheet = useMediaQuery(SHEET);
  const coarse = useMediaQuery('(pointer: coarse)');
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  // In the reader's alphabet, where the API's order puts every accented name last.
  const groups = useMemo(() => {
    const byName = new Intl.Collator(i18n.language).compare;
    return groupCategories([...categories].sort((a, b) => byName(a.name, b.name)));
  }, [categories, i18n.language]);
  const value = tx.categoryId ?? null;
  const currentFamily = groups.find(
    (g) => g.parent.id === value || g.children.some((c) => c.id === value),
  );

  const [query, setQuery] = useState('');
  const [familyId, setFamilyId] = useState<string | null>(null);
  // Which way the list last moved, so a family slides in from the side it opens on.
  const [forward, setForward] = useState(true);
  const [active, setActive] = useState(() =>
    currentFamily ? groups.indexOf(currentFamily) + 1 : 0,
  );

  const folded = foldForSearch(query.trim());
  const inside = folded ? undefined : groups.find((g) => g.parent.id === familyId);
  const entries: Entry[] = useMemo(() => {
    const uncategorized: Entry = { key: 'none', id: null, name: t('transactions.uncategorized') };
    if (folded) {
      // Where the words start before where they merely contain it: "eau" finds Eau first.
      const rank = (name: string) => {
        const n = foldForSearch(name);
        const at = n.indexOf(folded);
        return at < 0 ? -1 : at === 0 ? 0 : /[\s'’-]/.test(n[at - 1]!) ? 1 : 2;
      };
      return [
        uncategorized,
        ...groups.flatMap(({ parent, children }) => [
          {
            key: parent.id,
            id: parent.id,
            name: parent.name,
            family: parent,
            context: t('transactions.categoryPicker.wholeFamily'),
          },
          ...children.map((c) => ({
            key: c.id,
            id: c.id,
            name: c.name,
            family: parent,
            context: parent.name,
          })),
        ]),
      ]
        .map((e) => [rank(e.name), e] as const)
        .filter(([r]) => r >= 0)
        .sort(([a], [b]) => a - b)
        .map(([, e]) => e);
    }
    if (inside)
      return [
        {
          key: inside.parent.id,
          id: inside.parent.id,
          name: inside.parent.name,
          family: inside.parent,
          context: t('transactions.categoryPicker.wholeFamily'),
        },
        ...inside.children.map((c) => ({
          key: c.id,
          id: c.id,
          name: c.name,
          family: inside.parent,
        })),
      ];
    return [
      uncategorized,
      ...groups.map(({ parent, children }) => ({
        key: parent.id,
        id: parent.id,
        name: parent.name,
        family: parent,
        opens: children.length || undefined,
      })),
    ];
  }, [folded, inside, groups, t]);
  const activeEntry = entries[Math.min(active, entries.length - 1)];

  const enter = (id: string) => {
    const group = groups.find((g) => g.parent.id === id)!;
    const at = group.children.findIndex((c) => c.id === value);
    setForward(true);
    setFamilyId(id);
    setActive(at >= 0 ? at + 1 : 1);
  };
  const back = () => {
    setForward(false);
    setActive(groups.findIndex((g) => g.parent.id === familyId) + 1);
    setFamilyId(null);
  };
  const choose = (entry: Entry) => {
    if (entry.opens) enter(entry.id!);
    else onPick(entry.id);
  };

  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEscapeLayer(true, () => onClose(true));
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    panel.current!.focus();
    return () => node.close();
  }, []);

  useEffect(() => {
    document
      .getElementById(`${listId}-${activeEntry?.key}`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [listId, activeEntry?.key]);

  // A popover is placed against its trigger, so it goes when the trigger moves.
  const [place, setPlace] = useState<CSSProperties>();
  useLayoutEffect(() => {
    if (sheet) return;
    const r = anchor.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    setPlace(
      below >= 320 || below >= above
        ? { left, width, top: r.bottom + 4, height: Math.min(440, below) }
        : ({
            left,
            width,
            bottom: window.innerHeight - r.top + 4,
            height: Math.min(440, above),
            '--arrive-y': '-4px',
          } as CSSProperties),
    );
    // Asked of the trigger and not of the event: the focus that opened it scrolls its row
    // into view, and that scroll is only reported once the panel is up.
    const away = () => {
      const now = anchor.getBoundingClientRect();
      if (now.top !== r.top || now.left !== r.left) onClose(false);
    };
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => {
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  }, [anchor, sheet, onClose]);

  const announcement = folded
    ? entries.length
      ? t('transactions.categoryPicker.results', { count: entries.length })
      : t('transactions.categoryPicker.noMatch', { query: query.trim() })
    : inside
      ? t('transactions.categoryPicker.opened', {
          family: inside.parent.name,
          count: inside.children.length,
        })
      : '';

  return (
    <dialog
      ref={dialog}
      aria-label={t('transactions.categoryOf', { label: tx.label })}
      onCancel={(e) => {
        e.preventDefault();
        onClose(true);
      }}
      onClick={(e) => e.target === e.currentTarget && onClose(false)}
      className={clsx(
        'fixed inset-0 m-0 size-full max-h-none max-w-none p-0 backdrop:bg-transparent',
        sheet ? 'bg-[var(--scrim)]' : 'bg-transparent',
      )}
    >
      <div
        ref={panel}
        tabIndex={-1}
        style={sheet ? undefined : place}
        // The panel takes the focus on open. A keyboard on the desktop then types straight
        // into the search; a phone would raise its keyboard over the families, so it waits.
        onFocus={(e) => {
          if (e.target === e.currentTarget && !coarse) input.current?.focus();
        }}
        className={clsx(
          'animate-arrive fixed flex flex-col overflow-hidden border border-line bg-surface shadow-[var(--shadow-card)]',
          sheet
            ? 'inset-x-0 top-12 bottom-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)] [--arrive-y:24px]'
            : 'rounded-[var(--radius-sm)] [--arrive-y:4px]',
          !sheet && !place && 'invisible',
        )}
      >
        {sheet && (
          <div className="flex items-center justify-between gap-2 pt-2 pr-1 pl-4">
            <p className="truncate text-sm font-medium text-ink">
              {t('transactions.categoryOf', { label: tx.label })}
            </p>
            <button
              type="button"
              aria-label={t('common:close')}
              onClick={() => onClose(true)}
              className="flex size-11 shrink-0 items-center justify-center rounded-full text-ink-soft hover:bg-surface-2 hover:text-ink"
            >
              <IconClose width={18} height={18} aria-hidden />
            </button>
          </div>
        )}
        <div className="relative border-b border-line p-2">
          <IconSearch
            width={15}
            height={15}
            className="pointer-events-none absolute top-1/2 left-4.5 -translate-y-1/2 text-ink-faint"
            aria-hidden
          />
          <input
            ref={input}
            role="combobox"
            aria-label={t('transactions.categoryPicker.search')}
            aria-expanded
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeEntry ? `${listId}-${activeEntry.key}` : undefined}
            placeholder={t('transactions.categoryPicker.search')}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                setActive(
                  Math.max(0, Math.min(entries.length - 1, entries.indexOf(activeEntry!) + step)),
                );
              } else if (e.key === 'Enter') {
                if (composing(e.nativeEvent)) return;
                e.preventDefault();
                if (activeEntry) choose(activeEntry);
              } else if (e.key === 'ArrowRight' && !query && activeEntry?.opens) {
                e.preventDefault();
                choose(activeEntry);
              } else if ((e.key === 'Backspace' || e.key === 'ArrowLeft') && !query && inside) {
                e.preventDefault();
                back();
              }
            }}
            // 16px under `sm`, or iOS zooms the page in on focus.
            className="w-full rounded-[var(--radius-sm)] bg-surface-2 py-2.5 pr-3 pl-8 text-base text-ink placeholder:text-ink-faint sm:py-1.5 sm:text-sm"
          />
        </div>
        {inside && (
          <button
            type="button"
            onClick={back}
            className="flex items-center gap-1.5 border-b border-line px-3 py-2 text-left text-xs font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-11"
          >
            <IconArrowLeft width={13} height={13} aria-hidden />
            {t('transactions.categoryPicker.families')}
          </button>
        )}
        <p role="status" className="sr-only">
          {announcement}
        </p>
        {folded && !entries.length && (
          <p aria-hidden className="px-4 py-8 text-center text-sm text-ink-faint">
            {announcement}
          </p>
        )}
        <ul
          key={folded ? 'search' : (familyId ?? 'families')}
          id={listId}
          role="listbox"
          aria-label={inside?.parent.name ?? t('transactions.categoryPicker.families')}
          style={{ '--arrive-x': folded ? '0px' : forward ? '16px' : '-16px' } as CSSProperties}
          className="animate-arrive min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 [--arrive-y:0px]"
        >
          {entries.map((entry) => {
            const isActive = entry === activeEntry;
            return (
              <li
                key={entry.key}
                id={`${listId}-${entry.key}`}
                role="option"
                aria-selected={isActive}
                // Keeps the focus in the search box, where the keys are read.
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => !isActive && setActive(entries.indexOf(entry))}
                onClick={() => choose(entry)}
                className={clsx(
                  'flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-sm pointer-coarse:min-h-11',
                  isActive && !coarse ? 'bg-surface-2 text-ink' : 'text-ink-soft',
                )}
              >
                <FamilyMark family={entry.family} large />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{entry.name}</span>
                  {entry.context && (
                    <span className="truncate text-xs text-ink-faint">{entry.context}</span>
                  )}
                </span>
                {(entry.id === value ||
                  (entry.opens && entry.family === currentFamily?.parent)) && (
                  <IconTick width={15} height={15} className="shrink-0 text-brand" aria-hidden />
                )}
                {entry.opens && (
                  <>
                    <span className="sr-only">
                      {t('transactions.categoryPicker.subcategories', { count: entry.opens })}
                    </span>
                    <IconChevronRight
                      width={15}
                      height={15}
                      className="shrink-0 text-ink-faint"
                      aria-hidden
                    />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}

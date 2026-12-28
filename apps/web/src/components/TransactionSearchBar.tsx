import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { Card, Chip, DateField, Select, Switch } from './ui';
import { IconClose, IconFunnel, IconSearch } from './icons';
import { groupCategories, type CategoryNode } from '../lib/categoryTree';
import {
  hasFilters,
  NO_FILTERS,
  periodReversed,
  type TransactionFilters,
} from '../lib/transactionFilters';
import { composing } from '../lib/ime';

export interface AccountChoice {
  id: string;
  name: string;
}

/**
 * The trigger of a dropdown, 34px tall: the one height a filter control is drawn at in
 * this app, which is `Select`'s own default and the dashboard's whole header row. The
 * date boxes beside it take the same height through `dense`.
 *
 * The minimum width is what `Select`'s default has not got: these two triggers carry an
 * account name and a category path, and a trigger sized by its value moves the controls
 * after it on every pick.
 */
const CONTROL =
  'flex min-w-[11rem] items-center justify-between gap-1.5 rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink pointer-coarse:min-h-9';

/** How long a reader stops typing before the search leaves for the server. */
const TYPING_PAUSE_MS = 300;

/**
 * The search box and the filters above the transaction list.
 *
 * Everything here narrows what the API is asked for, never what the browser draws, which
 * is why it takes a `filters` object and gives it back rather than holding the rows: the
 * list is paged, so a control that sifted the loaded rows would answer "no such payment"
 * about an operation the reader owns and has simply not scrolled to.
 *
 * The bar is drawn whether or not the list has anything in it: a reader whose filters
 * match nothing is exactly the reader who needs the controls.
 */
export function TransactionSearchBar({
  filters,
  onChange,
  accounts,
  categories,
  withAccount = true,
}: {
  filters: TransactionFilters;
  onChange: (next: TransactionFilters) => void;
  accounts: AccountChoice[];
  categories: CategoryNode[];
  /** False inside one account, where the perimeter IS the filter and a dropdown offering
      the account you are already on is a control that can only do nothing. */
  withAccount?: boolean;
}) {
  const { t } = useTranslation('pages');
  const set = (patch: Partial<TransactionFilters>) => onChange({ ...filters, ...patch });
  const uncategorizedId = useId();
  const panelId = useId();
  // Phones only: from `md` the controls are always on view.
  const [folded, setFolded] = useState(true);

  /**
   * The text as it is being typed, which is not yet the search: each keystroke would
   * otherwise be a request over the whole table. It leaves after a pause, or on Enter.
   */
  const [typed, setTyped] = useState(filters.q);
  const committed = useRef(filters.q);
  // The box follows the filters when they change from elsewhere: the address bar on a
  // reload, or "tout effacer". It must not fight the reader mid-word, so it only resets
  // when the committed value is not the one this box last sent.
  useEffect(() => {
    if (filters.q !== committed.current) {
      committed.current = filters.q;
      setTyped(filters.q);
    }
  }, [filters.q]);
  // Read through a ref rather than closed over, so the pause is restarted by a keystroke
  // and by nothing else: a reader who typed a word and then picked an account would
  // otherwise keep pushing their own search away.
  const latest = useRef({ filters, onChange });
  latest.current = { filters, onChange };
  useEffect(() => {
    if (typed === committed.current) return;
    const id = setTimeout(() => {
      committed.current = typed;
      latest.current.onChange({ ...latest.current.filters, q: typed });
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(id);
  }, [typed]);

  const accountOptions = useMemo(
    () => [
      { value: '', label: t('transactions.filters.allAccounts') },
      ...accounts.map((a) => ({ value: a.id, label: a.name })),
    ],
    [accounts, t],
  );

  /**
   * The picker, with the parents kept apart from their children by name. `categoryOptions`
   * is not reused because this list has one entry the row picker cannot have, `''` for
   * every category; it shares the naming rule, which is the part that matters.
   */
  const categoryOptions = useMemo(
    () => [
      { value: '', label: t('transactions.filters.allCategories') },
      ...groupCategories(categories).flatMap(({ parent, children }) => [
        { value: parent.id, label: parent.name },
        ...children.map((c) => ({ value: c.id, label: `${parent.name} > ${c.name}` })),
      ]),
    ],
    [categories, t],
  );

  const parentIds = useMemo(
    () => new Set(categories.filter((c) => !c.parentId).map((c) => c.id)),
    [categories],
  );
  const categoryName = (id: string) => categoryOptions.find((o) => o.value === id)?.label ?? id;

  /**
   * Every filter currently narrowing the list, spelled out.
   *
   * A control shows its own value, but a reader looking at a short list wants to know why
   * it is short, and reading six controls to find the two that are set is not knowing. Each
   * one comes off on its own, and the whole set comes off in one gesture.
   */
  const active: { key: string; label: string; clear: Partial<TransactionFilters> }[] = [];
  if (filters.q.trim()) {
    active.push({
      key: 'q',
      label: t('transactions.filters.chip.search', { value: filters.q.trim() }),
      clear: { q: '' },
    });
  }
  if (filters.accountId) {
    active.push({
      key: 'account',
      label: t('transactions.filters.chip.account', {
        value: accounts.find((a) => a.id === filters.accountId)?.name ?? filters.accountId,
      }),
      clear: { accountId: '' },
    });
  }
  if (filters.uncategorized) {
    active.push({
      key: 'uncategorized',
      label: t('transactions.filters.chip.uncategorized'),
      clear: { uncategorized: false },
    });
  } else if (filters.categoryId) {
    active.push({
      key: 'category',
      // A parent says out loud that it brings its children, because that is the one thing
      // about this filter a reader could otherwise get wrong in the direction that hides
      // money: `Logement` matching three lines when four hundred are filed beneath it.
      label: t(
        parentIds.has(filters.categoryId)
          ? 'transactions.filters.chip.categoryTree'
          : 'transactions.filters.chip.category',
        { value: categoryName(filters.categoryId) },
      ),
      clear: { categoryId: '' },
    });
  }
  if (filters.from || filters.to) {
    active.push({
      key: 'period',
      label:
        filters.from && filters.to
          ? t('transactions.filters.chip.period', { from: filters.from, to: filters.to })
          : filters.from
            ? t('transactions.filters.chip.since', { from: filters.from })
            : t('transactions.filters.chip.until', { to: filters.to }),
      clear: { from: '', to: '' },
    });
  }
  if (filters.direction) {
    active.push({
      key: 'direction',
      // Named "Sens : Sorties" and not "Sorties", because the chip repeats the word the
      // button beside it already carries and a reader has to be able to tell the summary
      // of the filter from the control that sets it.
      label: t('transactions.filters.chip.direction', {
        value: t(`transactions.filters.${filters.direction === 'in' ? 'in' : 'out'}`),
      }),
      clear: { direction: '' },
    });
  }
  if (filters.spending) {
    active.push({
      key: 'spending',
      label: t('transactions.filters.chip.spending', {
        value: filters.spending
          .split(',')
          .map((id) =>
            id === 'none' ? t('transactions.filters.chip.uncategorized') : categoryName(id),
          )
          .join(', '),
      }),
      clear: { spending: '' },
    });
  }

  return (
    // `relative z-10` so the two dropdowns open over the list instead of under it. Their
    // popover is absolute inside this card, and a card with no stacking context of its own
    // lets the card that follows it in the document paint on top: the options were drawn,
    // and the operations table swallowed every click on them. The other `Select` in this
    // app sit in page headers with nothing below them to lose to.
    <Card className="animate-rise relative z-10">
      <div className="flex flex-col gap-4">
        <div className="relative">
          <IconSearch
            width={16}
            height={16}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-faint"
          />
          <input
            type="search"
            aria-label={t('transactions.filters.search')}
            placeholder={t('transactions.filters.searchPlaceholder')}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => {
              if (composing(e.nativeEvent)) return;
              if (e.key === 'Enter') {
                committed.current = typed;
                set({ q: typed });
              }
              if (e.key === 'Escape' && typed) {
                setTyped('');
                committed.current = '';
                set({ q: '' });
              }
            }}
            className="no-native-clear w-full rounded-[var(--radius-sm)] border bg-surface py-1.5 pr-10 pl-10 text-sm text-ink placeholder:text-ink-faint pointer-coarse:min-h-9"
          />
          {typed && (
            <button
              type="button"
              aria-label={t('transactions.filters.searchClear')}
              onClick={() => {
                setTyped('');
                committed.current = '';
                set({ q: '' });
              }}
              className="absolute top-1/2 right-2 -translate-y-1/2 inline-flex items-center justify-center rounded p-1.5 text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9 pointer-coarse:min-w-9"
            >
              <IconClose width={14} height={14} />
            </button>
          )}
        </div>

        <button
          type="button"
          aria-expanded={!folded}
          aria-controls={panelId}
          onClick={() => setFolded((v) => !v)}
          className="field-border control-fill inline-flex items-center justify-center gap-2 self-start rounded-[var(--radius-sm)] border bg-surface px-3 py-1.5 text-sm text-ink pointer-coarse:min-h-9 md:hidden"
        >
          <IconFunnel width={14} height={14} aria-hidden />
          {active.length
            ? t('transactions.filters.toggleCount', { count: active.length })
            : t('transactions.filters.toggle')}
        </button>

        <div id={panelId} className={clsx('flex-col gap-4 md:flex', folded ? 'hidden' : 'flex')}>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            {withAccount && (
              <Field label={t('transactions.filters.account')}>
                <Select
                  ariaLabel={t('transactions.filters.account')}
                  value={filters.accountId}
                  onChange={(v) => set({ accountId: v })}
                  options={accountOptions}
                  buttonClassName={CONTROL}
                />
              </Field>
            )}
            <Field label={t('transactions.filters.category')}>
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  ariaLabel={t('transactions.filters.category')}
                  value={filters.categoryId}
                  // Picking a category puts "sans catégorie" down: the two are the same
                  // question and the route refuses to be asked both at once.
                  onChange={(v) => set({ categoryId: v, uncategorized: false })}
                  options={categoryOptions}
                  searchable
                  buttonClassName={CONTROL}
                />
                {/* The only filter that asks for an absence, and the other half of the
                picker beside it rather than a third answer to "sens": the operations
                nothing files are exactly the ones a reader opens this page to file. */}
                <span className="flex items-center gap-2">
                  <span id={uncategorizedId} className="text-sm text-ink-soft">
                    {t('transactions.filters.uncategorized')}
                  </span>
                  <Switch
                    checked={filters.uncategorized}
                    onChange={(on) => set({ uncategorized: on, categoryId: '' })}
                    labelledBy={uncategorizedId}
                  />
                </span>
              </div>
            </Field>
            <div className="w-36">
              <DateField
                dense
                label={t('transactions.filters.from')}
                value={filters.from}
                onChange={(iso) => set({ from: iso })}
              />
            </div>
            <div className="w-36">
              <DateField
                dense
                label={t('transactions.filters.to')}
                value={filters.to}
                onChange={(iso) => set({ to: iso })}
              />
            </div>
            <Field label={t('transactions.filters.direction')}>
              {/* Words rather than arrows: an arrow pointing down read as "sort" or "less"
              as often as "money in". `Tout` is a choice of its own, so the way back is on
              screen rather than a second press on the pressed one. The frame goes under a
              coarse pointer, where the chips take the 36px floor. */}
              <div
                role="group"
                aria-label={t('transactions.filters.direction')}
                // The 34px of the boxes beside it, or its label sits lower than theirs.
                className="inline-flex min-h-[2.125rem] gap-1 rounded-[var(--radius-sm)] field-border control-fill border bg-surface p-0.5 pointer-coarse:border-0 pointer-coarse:bg-transparent pointer-coarse:bg-none pointer-coarse:p-0"
              >
                {(['', 'in', 'out'] as const).map((way) => (
                  <Chip
                    key={way}
                    type="button"
                    active={filters.direction === way}
                    aria-pressed={filters.direction === way}
                    onClick={() => set({ direction: way })}
                  >
                    {t(`transactions.filters.${way || 'bothWays'}`)}
                  </Chip>
                ))}
              </div>
            </Field>
          </div>

          {periodReversed(filters) && (
            // Beside the two boxes that caused it, and not only on the list below: the reader
            // who typed the second date before correcting the first is looking here.
            <p role="alert" className="text-xs text-negative">
              {t('transactions.filters.periodReversed')}
            </p>
          )}

          {filters.categoryId && parentIds.has(filters.categoryId) && (
            <p className="text-xs text-ink-faint">{t('transactions.filters.categoryHint')}</p>
          )}
        </div>

        {hasFilters(filters) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <span className="text-xs text-ink-faint">{t('transactions.filters.active')}</span>
            {active.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-label={t('transactions.filters.remove', { label: f.label })}
                onClick={() => set(f.clear)}
                className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-xs text-ink transition-colors hover:bg-line pointer-coarse:min-h-9"
              >
                {f.label}
                <IconClose width={12} height={12} aria-hidden />
              </button>
            ))}
            <button
              type="button"
              onClick={() => onChange({ ...NO_FILTERS, sort: filters.sort, order: filters.order })}
              className="ml-auto inline-flex items-center rounded-[var(--radius-sm)] px-2 py-1 text-xs font-medium text-ink-soft underline-offset-2 transition-colors hover:text-ink hover:underline pointer-coarse:min-h-9"
            >
              {t('transactions.filters.clearAll')}
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}

/** A control with the same small caps label the form fields carry, so the bar reads as one row. */
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium tracking-wider text-ink-faint uppercase">{label}</span>
      {children}
    </div>
  );
}

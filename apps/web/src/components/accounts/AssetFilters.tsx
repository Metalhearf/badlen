import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { IconClose, IconPlus, IconSearch } from '../icons';

/** One thing a filter can be narrowed to, and how many rows carry it. */
export interface FilterChoice {
  key: string;
  label: string;
  count: number;
}

/**
 * A filter offered as a chip that grows into the list of what is actually there.
 *
 * "+ Type" rather than a dropdown reading "Tous les types": the closed state says what
 * can be added and takes the width of two words, which is what lets three of them and a
 * search box share one line above a table. Open, it is a list of checkboxes, because
 * narrowing to two types at once is the gesture this replaces and a select cannot make it.
 *
 * The choices are built from the rows on screen and carry their counts, so a filter never
 * offers a value nothing has: an empty result is a dead end a reader has to undo, and the
 * only way to reach one here is to combine two filters that disagree.
 */
export function FilterChip({
  label,
  choices,
  selected,
  onChange,
}: {
  label: string;
  choices: FilterChoice[];
  selected: string[];
  onChange: (keys: string[]) => void;
}) {
  const { t } = useTranslation('wealth');
  const [open, setOpen] = useState(false);
  const id = useId();
  if (choices.length < 2) return null;

  const active = selected.length > 0;
  const toggle = (key: string) =>
    onChange(selected.includes(key) ? selected.filter((it) => it !== key) : [...selected, key]);

  return (
    // Escape closes it, from anywhere inside. Without that the only way out of an open
    // menu is a click on the sheet behind it, which a reader working by keyboard cannot
    // make and which leaves an invisible overlay swallowing every other control on the
    // bar -- seen in a real browser, where the grouping switch beside it stopped
    // answering entirely.
    <div
      className="relative inline-block"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      {/* 44px tall under a coarse pointer, like every other control a thumb has to hit
          on this screen. The chip and its clear button are two targets and not one: pressing
          "Type: 2" has to reopen the list, or the only way back to the list is to clear
          the filter first. */}
      <span
        className={clsx(
          'inline-flex items-center rounded-full border text-xs font-medium pointer-coarse:min-h-11',
          active ? 'border-brand bg-brand-soft text-brand' : 'border-dashed border-line-strong',
        )}
      >
        <button
          type="button"
          // Named "Filtrer par Type" and not "Type": the column header of the table
          // below is also a button called Type, and two controls of the same name doing
          // different things is one control a reader working by ear cannot pick.
          aria-label={t('accounts.assets.filterBy', { label })}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => setOpen((it) => !it)}
          className={clsx(
            'inline-flex items-center gap-1.5 rounded-full py-2 pl-3 pointer-coarse:min-h-11',
            active ? 'pr-1.5' : 'pr-3 text-ink-soft hover:text-ink',
          )}
        >
          {!active && <IconPlus width={13} height={13} className="shrink-0" />}
          {active ? t('accounts.assets.filterOn', { label, count: selected.length }) : label}
        </button>
        {active && (
          <button
            type="button"
            onClick={() => onChange([])}
            aria-label={t('accounts.assets.filterClear', { label })}
            className="mr-1 grid h-6 w-6 place-items-center rounded-full text-brand hover:bg-brand-soft"
          >
            <IconClose width={12} height={12} />
          </button>
        )}
      </span>

      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div
            id={id}
            className="absolute left-0 z-20 mt-1 max-h-72 min-w-[13rem] overflow-auto rounded-[var(--radius-sm)] border border-line bg-surface p-1 shadow-[var(--shadow-card)]"
          >
            {choices.map((choice) => (
              <label
                key={choice.key}
                className="flex cursor-pointer items-center gap-2.5 rounded-[var(--radius-sm)] px-2.5 py-2 text-sm text-ink-soft hover:bg-surface-2 hover:text-ink"
              >
                <input
                  type="checkbox"
                  checked={selected.includes(choice.key)}
                  onChange={() => toggle(choice.key)}
                  className="h-4 w-4 shrink-0 accent-[var(--brand)]"
                />
                <span className="min-w-0 flex-1 break-words">{choice.label}</span>
                <span className="shrink-0 tnum text-xs text-ink-faint">{choice.count}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The search box beside those chips: one field over the three things a row says.
 *
 * Named by its placeholder alone would leave it unlabelled the moment something is typed
 * into it, so the label is there and only hidden. `type="search"` is what gives a phone
 * keyboard its "rechercher" key and the field its own clear button.
 */
export function AssetSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation('wealth');
  const id = useId();
  return (
    <div className="relative w-full min-w-0 sm:w-auto sm:max-w-56 sm:flex-1">
      <label htmlFor={id} className="sr-only">
        {t('accounts.assets.search')}
      </label>
      <IconSearch
        width={14}
        height={14}
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-faint"
      />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t('accounts.assets.search')}
        className="w-full rounded-full border border-line-strong bg-surface py-2 pr-3 pl-8 text-sm text-ink placeholder:text-ink-faint focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-brand pointer-coarse:min-h-11"
      />
    </div>
  );
}

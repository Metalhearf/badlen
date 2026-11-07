import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { useEscapeLayer } from '../../lib/useDialogFocus';
import { GOAL_ICONS, GoalGlyph, type GoalIcon } from './goalIcons';

/**
 * A goal's mark, from a dropdown holding a radio group. A keyboard arrow selects without
 * closing; a pointer click closes, unmounting the input before its `change`, so it names
 * its choice in the label's click.
 */
export function IconPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (icon: GoalIcon) => void;
}) {
  const { t } = useTranslation('goals');
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const radios = panel?.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    const target = radios && (Array.from(radios).find((r) => r.checked) ?? radios[0]);
    target?.focus();
  }, [open]);

  // Through the dialogs' stack, or `useDialogFocus` would close the whole goal dialog.
  useEscapeLayer(open, close);

  // By lookup, so a mark no longer offered falls back to the empty square.
  const chosen = GOAL_ICONS.find((name) => name === value) ?? null;

  return (
    <div className="relative shrink-0">
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('goal.form.icon')}
      </span>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={t('goal.form.iconTrigger', {
          name: chosen ? t(`icons.${chosen}`) : t('goal.form.iconNone'),
        })}
        onClick={() => setOpen((v) => !v)}
        className={clsx(
          // Above the backdrop, so a click on the square reaches the square.
          'relative z-20 flex aspect-square items-center justify-center rounded-[var(--radius-sm)] border p-2.5 transition-colors pointer-coarse:min-h-9 pointer-coarse:min-w-9',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
          chosen ? 'bg-brand-soft text-brand' : 'bg-surface text-ink-soft hover:bg-surface-2',
        )}
      >
        <GoalGlyph icon={chosen ?? 'PiggyBank'} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={close} />
          <div
            id={panelId}
            ref={panelRef}
            className="absolute left-0 z-20 mt-1 w-[16.5rem] max-w-[calc(100vw-5rem)] rounded-[var(--radius-sm)] border border-line bg-surface p-1.5 shadow-[var(--shadow-card)]"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                close();
              }
            }}
          >
            {/* Five by four, the shape the marks were asked for. */}
            <fieldset>
              <legend className="sr-only">{t('goal.form.icon')}</legend>
              <div className="grid grid-cols-5 gap-1.5">
                {GOAL_ICONS.map((name) => (
                  <label
                    key={name}
                    title={t(`icons.${name}`)}
                    onClick={(e) => {
                      // A pointer click: the close unmounts the input before any `change`.
                      if (e.detail === 0) return;
                      onChange(name);
                      close();
                    }}
                    className={clsx(
                      'flex aspect-square cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border transition-colors',
                      'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand',
                      chosen === name
                        ? 'bg-brand-soft text-brand'
                        : 'border-line text-ink-soft hover:bg-surface-2',
                    )}
                  >
                    <input
                      type="radio"
                      name="goal-icon"
                      className="sr-only"
                      value={name}
                      checked={chosen === name}
                      onChange={() => onChange(name)}
                      aria-label={t(`icons.${name}`)}
                    />
                    <GoalGlyph icon={name} />
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
        </>
      )}
    </div>
  );
}

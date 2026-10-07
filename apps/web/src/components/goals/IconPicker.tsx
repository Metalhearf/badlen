import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { useEscapeLayer } from '../../lib/useDialogFocus';
import { GOAL_ICONS, GoalGlyph, type GoalIcon } from './goalIcons';

/**
 * The mark a goal wears, chosen from a dropdown rather than from a grid laid out in the
 * form: open on the page the grid took two fifths of the dialog's height for a field most
 * readers leave alone, and pushed the name away from the mark it goes with.
 *
 * The square is built from the input's own recipe rather than from a chosen number, so the
 * two align because they are the same sum and keep aligning if that sum changes.
 *
 * Still a radio group inside, which is what makes it walkable: arrow keys move through the
 * choices, each announces its own name, and a screen reader hears one control with a
 * chosen value instead of twenty unrelated toggles.
 *
 * That is also why selecting does not always close the panel, and why the two paths name
 * the choice in two different places. A keyboard arrow moves the selection through a click
 * the browser dispatches with `detail` at 0, and closing on that would end the walk on its
 * first step. A pointer click does close the panel, which unmounts the input inside the
 * same gesture: the label's activation then flips `checked` on a node React has already
 * removed and no `change` is emitted at all, so a selection left to `onChange` never
 * reaches the group. The pointer therefore names its own choice in the label's click,
 * before the close, while the keyboard keeps the radio's own `change`.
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
  // A disclosure rather than a menu: `aria-expanded` and `aria-controls` say what the
  // square opens, and the grid inside keeps the radio group's own semantics.
  const panelId = useId();

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  // Opening puts the focus on the chosen mark, so the arrow keys start from where the
  // reader is rather than from the top left.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const radios = panel?.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    const target = radios && (Array.from(radios).find((r) => r.checked) ?? radios[0]);
    target?.focus();
  }, [open]);

  // `Escape` closes the panel and leaves the goal dialog around it alone. Through the
  // dialogs' own stack, because a listener of this component's own was never reached:
  // `useDialogFocus` answers on the document in the capture phase, and that answer was
  // closing the whole dialog, with everything typed into it.
  useEscapeLayer(open, close);

  // Narrowed by lookup rather than by cast, so a mark this build no longer offers falls
  // back to the empty square instead of asking for a glyph that is not there.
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
          // Above the backdrop while the panel is open, so a click meant for the square
          // reaches the square. Under the backdrop it still closed the panel, by landing
          // on the backdrop instead, but the square was then not hoverable, not a target
          // for anything that aims at it, and a press that reads as one thing did
          // another. A disclosure closes from its own button.
          // 42 square on `p-2.5` around an 18px glyph, which is two pixels short of the
          // floor. The square stays square: the minimum applies to both sides.
          'relative z-20 flex aspect-square items-center justify-center rounded-[var(--radius-sm)] border p-2.5 transition-colors pointer-coarse:min-h-11 pointer-coarse:min-w-11',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
          chosen ? 'bg-brand-soft text-brand' : 'bg-surface text-ink-soft hover:bg-surface-2',
        )}
      >
        <GoalGlyph icon={chosen ?? 'PiggyBank'} />
      </button>
      {open && (
        <>
          {/* Closing on an outside click hands the focus back to the square rather than
              dropping it on the body, which is where it would land when the panel
              holding it unmounts. */}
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
                      // A pointer click, which is about to unmount this input: say the
                      // choice here, where the input is still React's, rather than
                      // leaving it to a `change` the close makes sure never happens.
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

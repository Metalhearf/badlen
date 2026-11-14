import { useCallback, useEffect, useRef, useState } from 'react';
import { composing } from './ime';

/**
 * Every layer `Escape` dismisses, oldest first. Dialogs and the lists inside them share
 * it; only a dialog owns the focus cycle, hence `kind`.
 */
type EscapeLayer = { kind: 'dialog' | 'overlay' };
const stack: EscapeLayer[] = [];

/**
 * A layer that `Escape` dismisses without disturbing what is under it (a dropdown list, a
 * picker panel). On the document in the capture phase like the dialogs, since a handler
 * on the control would run after the dialog had already closed.
 */
export function useEscapeLayer(open: boolean, onEscape: () => void) {
  // A ref, as in `useDialogFocus`: callers pass a fresh arrow each render.
  const dismiss = useRef(onEscape);
  dismiss.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const mine: EscapeLayer = { kind: 'overlay' };
    stack.push(mine);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || composing(event) || stack[stack.length - 1] !== mine) return;
      event.preventDefault();
      event.stopPropagation();
      dismiss.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const index = stack.indexOf(mine);
      if (index >= 0) stack.splice(index, 1);
    };
  }, [open]);
}

/**
 * The four things a modal dialog owes a visitor who has no mouse. Put the returned ref on
 * the panel carrying `role="dialog"`, mounted only while open, and pass whatever closes it:
 *
 *  - **Focus goes in**, so the panel's name is read and `Tab` lands inside (WCAG 2.4.3).
 *  - **Focus stays in**, as `aria-modal="true"` promises.
 *  - **`Escape` closes it** (WCAG 2.1.2), unless a field has changed, like the backdrop of
 *    `DialogShell`: a reflex key must not throw away a form.
 *  - **Focus comes back** to the opener, not to `<body>`.
 *
 * Measured by `tools/dialogs.mjs`. The listener is on the document in the capture phase:
 * focus may be outside the panel, and field-level `Escape` handlers come after. Only the
 * topmost layer answers `Escape` (a confirmation over a form, a list inside a dialog);
 * `Tab` belongs to the innermost dialog. A ref callback over state, as in
 * `useNarrowerThan`.
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(onClose?: () => void) {
  const [panel, setPanel] = useState<T | null>(null);
  const ref = useCallback((el: T | null) => setPanel(el), []);
  // A ref, so the effect runs once on open: re-running it would pull focus back to the
  // panel on every keystroke.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!panel) return;
    const mine: EscapeLayer = { kind: 'dialog' };
    stack.push(mine);

    // Read before anything is focused here.
    const opener = document.activeElement as HTMLElement | null;

    // The panel itself, so its name is heard and nothing is pre-selected; `tabindex` set
    // here, or a panel that cannot take focus makes the hook do nothing.
    if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
    panel.focus();

    // `checkVisibility`: an sr-only control is a stop, a collapsed field is not. jsdom
    // lacks it, so the default counts.
    const stops = () =>
      [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex^="-"])',
        ),
      ].filter((el) => el.checkVisibility?.() ?? true);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (composing(event) || stack[stack.length - 1] !== mine || !close.current) return;
        event.preventDefault();
        event.stopPropagation();
        if (!panel.closest('[data-dialog-shell]')?.hasAttribute('data-typed')) close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      // The innermost dialog, not the topmost layer: an open list owns `Escape`, not `Tab`.
      const dialogs = stack.filter((layer) => layer.kind === 'dialog');
      if (dialogs[dialogs.length - 1] !== mine) return;
      const list = stops();
      if (!list.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement;
      if (!panel.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      // The panel is the stop before the first control and after the last.
      if (active === panel) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      const index = stack.indexOf(mine);
      if (index >= 0) stack.splice(index, 1);
      // Only if still attached: a dialog may have deleted its own trigger row.
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    };
  }, [panel]);

  return ref;
}

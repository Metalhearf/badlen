import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Every layer `Escape` dismisses, oldest first. Dialogs and the lists that open inside
 * them share it: the dismissing goes top down whatever a layer is, while the focus cycle
 * is a dialog's alone, so each entry says which it is.
 */
type EscapeLayer = { kind: 'dialog' | 'overlay' };
const stack: EscapeLayer[] = [];

/**
 * A layer that `Escape` dismisses without disturbing what is under it: a dropdown list,
 * a picker panel, anything that opens over a dialog or over the page.
 *
 * It listens the way the dialogs do -- on the document, in the capture phase -- because
 * that listener is what it has to be heard before. A handler on the control itself never
 * runs: capture reaches the document first, and the dialog it is inside closes on the
 * same key.
 */
export function useEscapeLayer(open: boolean, onEscape: () => void) {
  // The same reason `useDialogFocus` keeps its own callback in a ref: every caller passes
  // a fresh arrow function and the effect has to run on open and on nothing else.
  const dismiss = useRef(onEscape);
  dismiss.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const mine: EscapeLayer = { kind: 'overlay' };
    stack.push(mine);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || stack[stack.length - 1] !== mine) return;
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
 * The four things a modal dialog owes a visitor who has no mouse.
 *
 * Put the returned ref on the panel that carries `role="dialog"`, mount that panel only
 * while the dialog is open, and pass whatever closes it. From then on:
 *
 *  - **Focus goes in**, so a screen reader reads the panel's name and the next `Tab` lands
 *    on its first control rather than walking into the page behind it (WCAG 2.4.3).
 *  - **Focus stays in.** `Tab` and `Shift+Tab` cycle inside the panel, which is what
 *    `aria-modal="true"` already promises a screen reader.
 *  - **`Escape` closes it**, because a dialog whose only way out is a mouse click on the
 *    backdrop is a keyboard trap (WCAG 2.1.2). Once a field has been changed it keeps it
 *    open instead, like the backdrop of `DialogShell`: a key pressed by reflex must not
 *    throw away a form, and the dialog's own Cancel still does that in one press.
 *  - **Focus comes back**, or it falls to `<body>` and the next `Tab` restarts at the top
 *    of the document, hundreds of stops from the row the dialog was opened from.
 *
 * All four are measured on this app's dialogs by `tools/dialogs.mjs`.
 *
 * The key listener is on the document, in the capture phase, and not on the panel: focus
 * is not guaranteed to be inside when a key is pressed, and a dialog mounted while focus
 * is elsewhere would never see the `Tab` that has to be brought back in. Capture also puts
 * it ahead of the field-level handlers that answer `Escape` in a few places.
 *
 * Only the topmost open layer answers `Escape`: two dialogs can be mounted at once, a
 * confirmation opened from inside a form dialog, and without the stack below one `Escape`
 * would close both. A dropdown list opened inside a dialog is a layer of that stack too
 * (`useEscapeLayer`), which is what keeps `Escape` in an open list from taking the whole
 * form down with it. `Tab` is a different question and asks a different top: the panel a
 * list belongs to still owns the focus cycle while that list is open.
 *
 * What comes back is a ref *callback* over a piece of state and not a plain ref, for the
 * reason `useNarrowerThan` gives: the work has to happen when the node arrives, and
 * assigning a ref re-runs nothing.
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(onClose?: () => void) {
  const [panel, setPanel] = useState<T | null>(null);
  const ref = useCallback((el: T | null) => setPanel(el), []);
  // Kept in a ref so that the effect runs once, on open, and never again: every caller
  // passes a fresh arrow function on each render, and an effect depending on it would
  // hand focus back to the panel every time a field in it is typed into.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!panel) return;
    const mine: EscapeLayer = { kind: 'dialog' };
    stack.push(mine);

    // Where focus was, so it can be given back. Read before anything is focused here.
    const opener = document.activeElement as HTMLElement | null;

    // The panel itself and not its first control: the reader hears the name of the thing
    // that just opened, and nothing in a form is pre-selected. `tabindex` is set here
    // rather than asked of every caller, a panel that cannot take focus making the whole
    // hook silently do nothing.
    if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
    panel.focus();

    // `checkVisibility` and not a box measurement: a control under a screen-reader class
    // is a real stop, while a field in a collapsed section is not. jsdom implements
    // neither, so the call is optional and the default is "it counts".
    const stops = () =>
      [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex^="-"])',
        ),
      ].filter((el) => el.checkVisibility?.() ?? true);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (stack[stack.length - 1] !== mine || !close.current) return;
        event.preventDefault();
        event.stopPropagation();
        if (!panel.closest('[data-dialog-shell]')?.hasAttribute('data-typed')) close.current();
        return;
      }
      if (event.key !== 'Tab') return;
      // The innermost dialog and not the topmost layer: a list open inside this panel is
      // above it in the stack and owns `Escape`, but the cycle it would otherwise suspend
      // is what keeps `Tab` from walking out of the dialog into the page behind.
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
      // The panel itself is the stop before the first control and after the last one, so
      // a cycle from it goes to whichever end the direction asks for.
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
      // Only if it is still there: a dialog opened from a row that the dialog itself
      // deleted has no trigger left to give focus back to, and focusing a detached node
      // is focusing nothing.
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus();
    };
  }, [panel]);

  return ref;
}

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The four things a modal dialog owes a visitor who has no mouse.
 *
 * Put the returned ref on the panel that carries `role="dialog"`, mount that panel only
 * while the dialog is open, and pass whatever closes it. From then on:
 *
 *  - **Focus goes in.** The panel takes focus the moment it opens, so a screen reader
 *    reads its name and the next `Tab` lands on its first control. Without this, focus
 *    stays on the button behind the backdrop and the first `Tab` walks into the page the
 *    dialog is covering (WCAG 2.4.3).
 *  - **Focus stays in.** `Tab` and `Shift+Tab` cycle inside the panel. This is what
 *    `aria-modal="true"` already promises a screen reader: that the rest of the document
 *    is not there. Before this, the two halves of the page disagreed and a keyboard
 *    visitor was typing into a form they could not see.
 *  - **`Escape` closes it.** Not decoration: a dialog whose only way out is a mouse click
 *    on the backdrop is a keyboard trap (WCAG 2.1.2). Every dialog in this app had a
 *    Cancel button, so none of them was quite that, but none of them answered the key
 *    every visitor tries either.
 *  - **Focus comes back.** Closing a dialog destroys the element focus was on. Nothing
 *    caught it, so it fell to `<body>` and the next `Tab` restarted at the top of the
 *    document: on the operations page, three hundred stops from the row the visitor had
 *    just opened the dialog from (WCAG 2.4.3).
 *
 * All four were measured on the eight dialogs of this app by `tools/dialogs.mjs`, which
 * opens every overlay it can find and presses keys at it.
 *
 * ## Two choices worth their sentence
 *
 * The key listener is on the document, in the capture phase, and not on the panel. Focus
 * is not guaranteed to be inside when a key is pressed — something can steal it, and a
 * dialog mounted while focus is elsewhere would otherwise never see the `Tab` that has to
 * be brought back in. Capture also puts this ahead of the field-level handlers that
 * already answer `Escape` in a few places (the inline editor of the operations table).
 *
 * Only the topmost open dialog answers. Two of these can be mounted at once — a
 * confirmation opened from inside a form dialog — and without the stack below, one
 * `Escape` would close both, which is one dialog more than anyone asked for.
 *
 * What comes back is a ref *callback* over a piece of state, and not a plain ref, for the
 * reason `useNarrowerThan` gives for the same shape: the work has to happen when the node
 * arrives, and assigning a ref re-runs nothing. Two of the eight dialogs are written as
 * `{open && <div role="dialog">}` inside a component that is mounted the whole time, so a
 * plain ref would have this run once, against nothing, on a page where no dialog is open.
 */
const stack: symbol[] = [];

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
    const mine = Symbol('dialog');
    stack.push(mine);

    // Where focus was, so it can be given back. Read before anything is focused here.
    const opener = document.activeElement as HTMLElement | null;

    // The panel itself and not its first control: the reader hears the name of the thing
    // that just opened, and nothing in a form is pre-selected. `tabindex` is set here
    // rather than asked of every caller, because a panel that cannot take focus makes the
    // whole hook silently do nothing.
    if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
    panel.focus();

    // `checkVisibility` and not a box measurement: a control drawn one pixel wide under a
    // screen-reader class is a real stop and has to stay in the cycle, while a field in a
    // collapsed section is not one. jsdom implements neither, and answers `undefined`
    // there, which is why the call is optional and the default is "it counts".
    const stops = () =>
      [
        ...panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex^="-"])',
        ),
      ].filter((el) => el.checkVisibility?.() ?? true);

    const onKey = (event: KeyboardEvent) => {
      if (stack[stack.length - 1] !== mine) return;
      if (event.key === 'Escape') {
        if (!close.current) return;
        event.preventDefault();
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== 'Tab') return;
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

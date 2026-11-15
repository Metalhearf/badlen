import { useEffect, useRef } from 'react';
import { composing } from './ime';

/** Every layer `Escape` dismisses, oldest first: dialogs and the lists opened inside them. */
const stack: object[] = [];

/**
 * A layer that `Escape` dismisses without disturbing what is under it. On the document in
 * the capture phase, ahead of the dialog's own close request, so only the topmost layer
 * answers: a list inside a form closes, the form stays.
 */
export function useEscapeLayer(open: boolean, onEscape: () => void) {
  // A ref: callers pass a fresh arrow each render.
  const dismiss = useRef(onEscape);
  dismiss.current = onEscape;

  useEffect(() => {
    if (!open) return;
    const mine = {};
    stack.push(mine);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || composing(event) || stack[stack.length - 1] !== mine) return;
      // Cancelling the key also cancels the browser's own close request on a modal dialog.
      event.preventDefault();
      event.stopPropagation();
      dismiss.current();
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      stack.splice(stack.indexOf(mine), 1);
    };
  }, [open]);
}

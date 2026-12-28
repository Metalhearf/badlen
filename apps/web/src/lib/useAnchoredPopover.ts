import { useCallback, useId, useRef, type CSSProperties, type RefObject } from 'react';
import { useScrollFade } from './useScrollFade';

/**
 * Where the browser has no anchor positioning: under the trigger, or above it when there is
 * more room there, lined up with the edge `data-align` names and kept inside the window. A
 * panel the stylesheet placed itself (`--area: none`) is left where it is.
 */
function place(trigger: HTMLElement, panel: HTMLElement) {
  if (getComputedStyle(panel).getPropertyValue('--area').trim() === 'none') return;
  const t = trigger.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const below = vh - t.bottom - 8;
  const up = panel.scrollHeight > below && t.top - 8 > below;
  panel.style.maxHeight = `${up ? t.top - 8 : below}px`;
  const p = panel.getBoundingClientRect();
  const align = panel.dataset.align;
  const left =
    align === 'end'
      ? t.right - p.width
      : align === 'center'
        ? t.left + (t.width - p.width) / 2
        : t.left;
  panel.style.left = `${Math.max(8, Math.min(left, vw - p.width - 8))}px`;
  // The 4px gap is the panel's own margin.
  panel.style.top = `${up ? t.top - 8 - p.height : t.bottom}px`;
}

/**
 * A list or menu in the top layer, hung off the control that opens it: no card paints over
 * it, no scroller clips it, and a press anywhere else closes it (`popover="auto"`). Mount
 * the panel only while open, spread `panel` on it and `anchor` into its trigger's style;
 * `onDismiss` hears that the browser closed it. A `data-autofocus` row inside takes the
 * focus once it shows, which React's `autoFocus` cannot: the panel is hidden until then.
 */
export function useAnchoredPopover(trigger: RefObject<HTMLElement | null>, onDismiss: () => void) {
  const name = `--${useId().replace(/[^\w-]/g, '')}`;
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  const { ref: fadeRef, fade } = useScrollFade();

  const ref = useCallback(
    (panel: HTMLElement | null) => {
      fadeRef(panel);
      if (!panel) return;
      panel.showPopover({ source: trigger.current ?? undefined } as ShowPopoverOptions);
      panel.querySelector<HTMLElement>('[data-autofocus]')?.focus();
      // Fired after the press that caused it, so a press on the trigger toggles it first.
      const onToggle = (e: Event) => {
        if ((e as ToggleEvent).newState === 'closed') dismiss.current();
      };
      panel.addEventListener('toggle', onToggle);
      const follow =
        typeof CSS === 'undefined' || !CSS.supports || CSS.supports('position-area', 'block-end')
          ? null
          : () => trigger.current && place(trigger.current, panel);
      follow?.();
      if (follow) window.addEventListener('scroll', follow, true);
      if (follow) window.addEventListener('resize', follow);
      return () => {
        panel.removeEventListener('toggle', onToggle);
        if (follow) window.removeEventListener('scroll', follow, true);
        if (follow) window.removeEventListener('resize', follow);
      };
    },
    [trigger, fadeRef],
  );

  return {
    anchor: { anchorName: name } as CSSProperties,
    panel: {
      ref,
      popover: 'auto' as const,
      style: { positionAnchor: name } as CSSProperties,
      // A list cut at the window's edge says so, or its last entries read as not there.
      'data-scroll-fade': fade,
    },
  };
}

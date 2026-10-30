import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { clsx } from 'clsx';
import { useEscapeLayer } from '../lib/useDialogFocus';

/**
 * A button that opens a panel under it: the account's menu and the progress ring in the top bar.
 *
 * A disclosure rather than an ARIA menu, since what it holds are links and buttons: the
 * button says whether it is open, `Tab` walks into the panel in reading order, and the
 * arrows move from row to row as well. `Escape` hands the focus back to the button; a
 * press outside, or the focus leaving, closes it.
 */
export function Dropdown({
  label,
  ariaLabel,
  buttonClassName,
  panelClassName = 'absolute right-0 top-full mt-1.5 w-56',
  children,
}: {
  label: (open: boolean) => ReactNode;
  ariaLabel?: string;
  buttonClassName: (open: boolean) => string;
  /** Where the panel sits and how wide it is. */
  panelClassName?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // Which row an arrow opening the panel asked for, focused once the rows exist.
  const landOn = useRef<'first' | 'last' | null>(null);
  // A row hidden at this width (`md:hidden`) is not one to land on. jsdom lacks the check.
  const rows = () =>
    [...(panel.current?.querySelectorAll<HTMLElement>('a, button') ?? [])].filter(
      (row) => row.checkVisibility?.() ?? true,
    );
  const close = () => setOpen(false);

  useEscapeLayer(open, () => {
    close();
    trigger.current?.focus();
  });
  useEffect(() => {
    if (!open) return;
    if (landOn.current) rows()[landOn.current === 'first' ? 0 : rows().length - 1]?.focus();
    landOn.current = null;
    const outside = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = rows();
    const at = list.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (e.key === 'ArrowDown') next = at + 1;
    else if (e.key === 'ArrowUp') next = at < 0 ? -1 : at - 1;
    else if (e.key === 'Home' && open) next = 0;
    else if (e.key === 'End' && open) next = -1;
    else return;
    e.preventDefault();
    if (!open) {
      landOn.current = e.key === 'ArrowUp' ? 'last' : 'first';
      setOpen(true);
      return;
    }
    list[(next + list.length) % list.length]?.focus();
  };

  return (
    <div
      ref={wrap}
      className="relative"
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (open && !e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className={buttonClassName(open)}
      >
        {label(open)}
      </button>
      {open && (
        <div
          ref={panel}
          className={clsx(
            'z-40 rounded-card border border-line bg-surface p-1 shadow-[var(--shadow-card)]',
            panelClassName,
          )}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

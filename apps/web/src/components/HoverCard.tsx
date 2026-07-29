import { clsx } from 'clsx';
import type { ReactNode } from 'react';

/**
 * The app's explanation bubble: a styled card that appears on hover and on
 * keyboard focus, replacing the browser's native `title` tooltip. One skin for
 * every place that explains something in passing (metric definitions, glossary
 * terms, table headers), so they all read the same.
 *
 * The trigger must stay focusable for the card to be reachable without a mouse;
 * `InfoDot` and `HintText` below do that for the two common shapes.
 */
export function HoverCard({
  title,
  body,
  align = 'left',
  placement = 'above',
  className,
  children,
}: {
  /** Optional heading, e.g. the term being defined. */
  title?: string;
  body: ReactNode;
  align?: 'left' | 'center' | 'right';
  /** Which way the card opens. Use `below` for a trigger near the top of the
   * viewport, where an upward card would be cut off. */
  placement?: 'above' | 'below';
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={clsx('group/hc relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={clsx(
          // Hidden with `display: none` rather than `visibility`: an absolutely
          // positioned card still takes part in the scrollable area, and a 288px
          // bubble near the right edge would widen the whole page on a phone.
          'pointer-events-none absolute z-40 hidden w-72 max-w-[calc(100vw-2rem)] flex-col gap-1 rounded-card border border-line bg-surface p-3 text-left normal-case shadow-[var(--shadow-card)]',
          'group-hover/hc:flex group-focus-within/hc:flex',
          placement === 'above' ? 'bottom-full mb-2' : 'top-full mt-2',
          align === 'left' && 'left-0',
          align === 'center' && 'left-1/2 -translate-x-1/2',
          align === 'right' && 'right-0',
        )}
      >
        {title ? (
          <span className="font-display text-sm tracking-tight text-ink">{title}</span>
        ) : null}
        <span className="text-xs leading-relaxed font-normal tracking-normal text-ink-soft">
          {body}
        </span>
      </span>
    </span>
  );
}

/** The small "i" badge next to a label, explaining the number it sits on. */
export function InfoDot({
  text,
  title,
  align = 'left',
}: {
  text: string;
  title?: string;
  align?: 'left' | 'center' | 'right';
}) {
  return (
    <HoverCard title={title} body={text} align={align}>
      <span
        tabIndex={0}
        aria-label={text}
        className="grid h-3.5 w-3.5 cursor-help place-items-center rounded-full border border-line-strong text-[9px] font-semibold normal-case text-ink-faint outline-none focus-visible:border-brand focus-visible:text-brand"
      >
        i
      </span>
    </HoverCard>
  );
}

/** A word or phrase in running text that carries its own explanation. */
export function HintText({
  children,
  text,
  title,
  align = 'left',
}: {
  children: ReactNode;
  text: ReactNode;
  title?: string;
  align?: 'left' | 'center' | 'right';
}) {
  return (
    <HoverCard title={title} body={text} align={align}>
      <span
        tabIndex={0}
        className="cursor-help underline decoration-dotted decoration-brand/70 underline-offset-[3px] outline-none focus-visible:bg-brand/10"
      >
        {children}
      </span>
    </HoverCard>
  );
}

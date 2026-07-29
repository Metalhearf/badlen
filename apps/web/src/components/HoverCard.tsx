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
  className,
  children,
}: {
  /** Optional heading, e.g. the term being defined. */
  title?: string;
  body: ReactNode;
  align?: 'left' | 'center' | 'right';
  className?: string;
  children: ReactNode;
}) {
  return (
    <span className={clsx('group/hc relative inline-flex', className)}>
      {children}
      <span
        role="tooltip"
        className={clsx(
          'pointer-events-none invisible absolute bottom-full z-40 mb-2 flex w-72 flex-col gap-1 rounded-card border border-line bg-surface p-3 text-left normal-case opacity-0 shadow-[var(--shadow-card)] transition-opacity duration-150',
          'group-hover/hc:visible group-hover/hc:opacity-100 group-focus-within/hc:visible group-focus-within/hc:opacity-100',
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

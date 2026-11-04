import type { ComponentType, ReactNode } from 'react';
import { Link } from 'react-router';
import { Card } from './ui';
import { IconChevronLeft, IconChevronRight } from './icons';
import { useMediaQuery } from '../lib/useMediaQuery';

/** Below `sm`, where a page's own list of sections becomes a list, then a page per section. */
export const usePhone = () => useMediaQuery('(max-width: 639.98px)');

export interface IndexRow {
  key: string;
  to: string;
  label: string;
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  /** The family the row is listed under. */
  group: string;
  summary?: ReactNode;
}

/** Every section of a page as rows under their family, each opening its own screen. */
export function PhoneIndex({ rows, label }: { rows: IndexRow[]; label: string }) {
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <nav aria-label={label} className="flex flex-col gap-5">
      {groups.map((group) => (
        <section key={group} className="flex flex-col gap-1.5">
          <h2 className="px-1 text-xs font-medium uppercase tracking-wider text-ink-faint">
            {group}
          </h2>
          <Card className="overflow-hidden !p-0">
            <ul className="divide-y divide-line">
              {rows
                .filter((r) => r.group === group)
                .map(({ key, to, label: name, icon: Icon, summary }) => (
                  <li key={key}>
                    <Link
                      to={to}
                      className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-surface-2"
                    >
                      <Icon width={18} height={18} className="shrink-0 text-ink-soft" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-ink">{name}</span>
                        {summary && (
                          <span className="block truncate text-xs text-ink-soft">{summary}</span>
                        )}
                      </span>
                      <IconChevronRight
                        width={16}
                        height={16}
                        className="shrink-0 text-ink-faint"
                      />
                    </Link>
                  </li>
                ))}
            </ul>
          </Card>
        </section>
      ))}
    </nav>
  );
}

/** The way back to the index, at the top of a section's own screen. */
export function BackTo({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="-ml-1 inline-flex w-fit items-center gap-1 rounded-[var(--radius-sm)] px-1 text-sm text-ink-soft hover:text-ink pointer-coarse:min-h-11"
    >
      <IconChevronLeft width={16} height={16} aria-hidden />
      {label}
    </Link>
  );
}

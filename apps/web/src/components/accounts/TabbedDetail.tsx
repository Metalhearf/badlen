import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { compareAmounts } from '@badlen/shared';
import { TabsBar } from '../ui';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { IconArrowLeft } from '../icons';
import type { CategoryTabKey } from '../../lib/wealthScreen';

/**
 * The frame a category and an account are both opened in: what the thing is worth, and the
 * tabs it answers on.
 *
 * One component and not two, because a tab bar has to mean the same thing wherever it is:
 * same order, same folder look, figure in the same corner. The one label that differs is
 * the first, since a category lists comptes and an account lists what it holds; which tabs
 * there are and what each is called is `categoryTabs`/`accountTabs`' answer, and this
 * frame only draws what it is handed.
 */
export function TabbedDetail({
  back,
  title,
  subtitle,
  amount,
  note,
  tabs,
  tab,
  children,
}: {
  /**
   * The immediate parent, named: an account goes back to its category. Optional because a
   * category carries none, the sidebar already leads to the section's home from every
   * page, while back to *this* category by name is the step it does not make.
   */
  back?: { to: string; label: string };
  title: string;
  subtitle: string;
  /** A decimal string, formatted here so both levels round and colour it the same way. */
  amount: string;
  /** What the amount rests on, when it rests on something worth qualifying. */
  note?: ReactNode;
  tabs: readonly {
    key: CategoryTabKey;
    slug: string;
    label: string;
    to: string;
    /**
     * Set on a tab whose address is a prefix of its sibling's, which is the category's
     * first tab: it writes no segment of its own, so without this the bar would show two
     * selected tabs at once.
     */
    end?: boolean;
  }[];
  tab: CategoryTabKey;
  children: ReactNode;
}) {
  const active = tabs.find((it) => it.key === tab);

  return (
    <div className="flex flex-col gap-6">
      {/* The way back, above the heading and reachable from the keyboard: a reader who
          opened this from the list must not need the browser's own button to leave it. The
          padding is what makes it 36px tall for a thumb, and the negative margins put the
          text back where it would sit without it. */}
      {back && (
        <Link
          to={back.to}
          className="-mx-2 -my-3 inline-flex items-center gap-1.5 self-start px-2 py-3 text-sm text-ink-soft hover:text-ink"
        >
          <IconArrowLeft width={16} height={16} />
          {back.label}
        </Link>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h1 className="break-words font-display text-3xl tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>
        </div>
        {/* Left on a phone, where the figure drops under the title and starts at its edge. */}
        <div className="sm:text-right">
          <p
            className={`tnum font-display text-2xl tracking-tight ${
              compareAmounts(amount, '0') < 0 ? 'text-negative' : ''
            }`}
          >
            <Money>{formatEur(amount)}</Money>
          </p>
          {note}
        </div>
      </div>

      <TabsBar
        items={tabs.map((it) => ({ key: it.key, label: it.label, to: it.to, end: it.end }))}
      />

      {/* Named by the tab it belongs to, which the page has already made sure is one of
          the tabs above: an address for a tab this thing does not show is redirected to
          the first one before anything is drawn. The title is what is left if that ever
          stops being true, so the panel is never announced with no name at all. */}
      <div role="tabpanel" aria-label={active?.label ?? title}>
        {children}
      </div>
    </div>
  );
}

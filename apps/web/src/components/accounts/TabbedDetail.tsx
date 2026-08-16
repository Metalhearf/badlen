import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { compareAmounts } from '@badlen/shared';
import { TabsBar } from '../ui';
import { formatEur } from '../../lib/format';
import { Money } from '../../lib/privacy';
import { IconArrowLeft } from '../icons';
import type { CategoryTabKey } from './categories';

/**
 * The frame a category and an account are both opened in: what the thing is worth, and
 * the tabs it answers on.
 *
 * One component and not two, because the two levels are the same screen a level apart.
 * The maintainer's shape has an account carrying "its own tabs 1 to 5", which only works
 * if a tab bar means the same thing wherever it is: same order, same folder look, and a
 * figure in the same corner. Written twice, the two would drift the first time one of
 * them gained a tab.
 *
 * The one label that is not the same at both levels is the first, and that is the whole
 * point of it: a category lists comptes and an account lists what it holds, so naming
 * both "Actifs" would have been one word covering two different lists. Which tabs there
 * are and what each is called is `categoryTabs`/`accountTabs`' answer; this frame only
 * draws what it is handed.
 *
 * What differs between the levels is passed in and nothing else: the trail, the name,
 * the line under it, the amount, which tabs are shown, and the panel itself.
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
   * The immediate parent, named: an account goes back to its category.
   *
   * Optional because a category no longer carries one. The rail beside this frame
   * lists the categories with the section's home at its head, so from a category the
   * home is one click away already, and a second link to it directly above the tabs
   * was a second control for a reader to weigh. The account keeps its own, which is
   * the step the rail names but does not make: back to *this* category by name.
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
     * Set on a tab whose address is a prefix of its siblings', which is the category's
     * first tab: it writes no segment of its own, so `/comptes/investissement` would
     * otherwise stay matched from every one of the four tabs hanging off it and the bar
     * would show two selected tabs at once.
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
          opened this from the list must not need the browser's own button to leave it.
          One step at a time and up the same path they came down, so an account leads to
          its category. The padding is what makes it 44px tall for a thumb, and the
          negative margins put the text back where it would sit without it. */}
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
        <div className="text-right">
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

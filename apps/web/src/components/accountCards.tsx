import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import type { AccountRow } from '../lib/accounts';
import { formatEur, formatPct, signClass } from '../lib/format';
import { Money } from '../lib/privacy';
import { accountTypeLabel, CATEGORY_COLOR } from '../lib/assetClasses';
import { AccountColorDot, ArchivedBadge, accountCategory } from './accountsTable';
import { AccountActions, CategoryRing, type AccountGroup } from './accountRows';
import { PriceFreshnessMark } from './PriceFreshness';
import { ValueAgeMark } from './ValueAge';
import { RecordCard, RecordFact } from './recordList';
import { IconCaretUp } from './icons';

/**
 * One account, as a record rather than a table row.
 *
 * The name and the balance share the first line and nothing else does: those are
 * the two things a reader opens this page for, and the table used to put the
 * second one past the right edge of a phone. Everything the other columns said is
 * underneath — what kind of account it is, where it is held, what it has gained —
 * in the order the columns had, so moving between the two presentations does not
 * mean learning a second reading order.
 */
export function AccountCard({
  account: a,
  indented = false,
  onSync,
  syncing,
  onEdit,
  onArchive,
  archiving,
  onDelete,
}: {
  account: AccountRow;
  indented?: boolean;
  onSync: () => void;
  syncing: boolean;
  onEdit: () => void;
  onArchive: () => void;
  archiving: boolean;
  onDelete: () => void;
}) {
  const { t } = useTranslation('wealth');
  const typeLabel = accountTypeLabel(a.type);
  // Grouped: the category is on the header above, so the row shows the finer type.
  const kind = indented ? typeLabel : accountCategory(a.type).label;
  return (
    <RecordCard
      indented={indented}
      muted={a.archived}
      title={
        <span className="text-sm">
          <AccountColorDot assetClass={a.assetClass} />
          <span className="font-medium">{a.name}</span>
          {a.archived && <ArchivedBadge />}
        </span>
      }
      amount={
        <RecordFact
          label={t('accountsCol.value')}
          className={`tnum text-sm font-medium ${Number(a.valueEur) < 0 ? 'text-negative' : ''}`}
        >
          <Money>{formatEur(a.valueEur)}</Money>
          {/* The same two caveats the table hangs on the same figure: a total that
              could not price every line is not complete, and a balance somebody
              typed in March is not current. Neither of them widens the amount. */}
          <PriceFreshnessMark
            pricing={{
              pricedHoldings: a.pricedHoldings,
              unpricedHoldings: a.unpricedHoldings,
              asOf: a.priceAsOf,
              asOfByKind: a.priceAsOfByKind,
              foreignCurrency: a.foreignCurrency,
            }}
          />
          {a.balanceAsOf && (
            <span className="block">
              <ValueAgeMark date={a.balanceAsOf} />
            </span>
          )}
        </RecordFact>
      }
      meta={
        <>
          <span className="min-w-0 break-words">
            <RecordFact label={t('accountsCol.category')}>{kind}</RecordFact>
            {a.institution && (
              <>
                {' · '}
                <RecordFact label={t('accountsCol.institution')}>{a.institution}</RecordFact>
              </>
            )}
          </span>
          {a.gainAbs !== null && a.gainPct !== null && (
            <RecordFact label={t('accountsCol.gain')} className={`tnum ${signClass(a.gainPct)}`}>
              {Number(a.gainAbs) >= 0 ? '+' : ''}
              <Money>{formatEur(a.gainAbs)}</Money> {formatPct(a.gainPct)}
              {a.openedAt && (
                <span className="text-ink-faint">
                  {' '}
                  {t('accountsCol.since', { year: new Date(a.openedAt).getUTCFullYear() })}
                </span>
              )}
            </RecordFact>
          )}
        </>
      }
    >
      <div className="mt-2">
        <AccountActions
          account={a}
          roomy
          onSync={onSync}
          syncing={syncing}
          onEdit={onEdit}
          onArchive={onArchive}
          archiving={archiving}
          onDelete={onDelete}
        />
      </div>
    </RecordCard>
  );
}

/**
 * A category and the accounts under it, folded or unfolded.
 *
 * A nested `<ul>` inside the group's own `<li>`, which is what the grouping
 * actually is: the table said the same thing with an indent and nothing a screen
 * reader could hear. The fold is a real `<button aria-expanded>` for the same
 * reason — in the table it is a `<tr onClick>`, reachable by pointer only.
 */
export function AccountGroupCards({
  group: g,
  assetTotal,
  open,
  onToggle,
  children,
}: {
  group: AccountGroup;
  assetTotal: number;
  open: boolean;
  onToggle: () => void;
  /** The account records of the category, already rendered by the caller. */
  children: ReactNode;
}) {
  const { t } = useTranslation('wealth');
  const share = assetTotal > 0 && g.total > 0 ? (g.total / assetTotal) * 100 : null;
  const color = CATEGORY_COLOR[g.key] ?? 'var(--c-other)';
  // A category whose every account is archived keeps its header and its total,
  // since both are in the figure above, but it has nothing to fold.
  const foldable = g.accounts.length > 0;

  const head = (
    <>
      <CategoryRing pct={share} color={color} />
      <span className="min-w-0 flex-1 break-words text-sm font-medium">{g.label}</span>
      {foldable && !open && (
        <RecordFact label={t('manager.foldedCount')} className="shrink-0 text-xs text-ink-faint">
          {g.accounts.length}
        </RecordFact>
      )}
      <span className="shrink-0 whitespace-nowrap tnum text-sm font-medium">
        <Money>{formatEur(g.total)}</Money>
      </span>
    </>
  );

  return (
    <li className="border-b border-line last:border-0">
      {foldable ? (
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2"
        >
          {head}
          <IconCaretUp
            width={14}
            height={14}
            aria-hidden
            className={`shrink-0 text-ink-faint transition-transform ${open ? '' : 'rotate-180'}`}
          />
        </button>
      ) : (
        <div className="flex items-center gap-3 px-5 py-3">{head}</div>
      )}
      {foldable && open && (
        <ul aria-label={g.label} className="border-t border-line">
          {children}
        </ul>
      )}
    </li>
  );
}

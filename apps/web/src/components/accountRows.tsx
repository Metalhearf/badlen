import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { ReactNode } from 'react';
import { LINE_FORM, type AccountRow } from '../lib/accounts';
import { formatEur, formatPct, signClass } from '../lib/format';
import { Money } from '../lib/privacy';
import { accountTypeLabel, CATEGORY_COLOR } from '../lib/assetClasses';
import { AccountColorDot, ArchivedBadge, accountCategory } from './accountsTable';
import { PriceFreshnessMark, type Pricing } from './PriceFreshness';
import { ValueAgeMark } from './ValueAge';
import {
  IconRefresh,
  IconArchive,
  IconArchiveRestore,
  IconTrash,
  IconEdit,
  IconPlus,
  IconCaretUp,
} from './icons';

/** Accounts of one category, as the grouped view lists them. */
export interface AccountGroup {
  key: string;
  label: string;
  /** Every account of the category, archived ones included, like the figure in the head. */
  total: number;
  /** The rows the list is currently showing, which the filter can leave shorter than the total. */
  accounts: AccountRow[];
  /** What the group's total rests on, rolled up over the same set it counts. */
  pricing: Pricing;
}

/** One account: its identity, value, gain and the actions it accepts. `inGroup`
 * indents it under a category header and moves the category to that header. */
export function AccountTableRow({
  account: a,
  inGroup = false,
  onSync,
  syncing,
  onEdit,
  onArchive,
  archiving,
  onDelete,
}: {
  account: AccountRow;
  inGroup?: boolean;
  onSync: () => void;
  syncing: boolean;
  onEdit: () => void;
  onArchive: () => void;
  archiving: boolean;
  onDelete: () => void;
}) {
  const { t } = useTranslation('wealth');
  const typeLabel = accountTypeLabel(a.type);
  const showType = typeLabel.toLowerCase() !== a.name.toLowerCase();
  return (
    <tr
      className={`border-b border-line last:border-0 hover:bg-surface-2 ${a.archived ? 'opacity-55' : ''}`}
    >
      <td className={inGroup ? 'py-3 pl-12' : 'py-3 pl-5'}>
        {/* Nested rows get a faint guide line to tie them to their category header. */}
        {inGroup && (
          <span className="mr-3 inline-block h-3.5 w-px translate-y-0.5 bg-line align-middle" />
        )}
        <AccountColorDot assetClass={a.assetClass} />
        <span className="font-medium">{a.name}</span>
        {!inGroup && showType && <span className="ml-2 text-xs text-ink-faint">{typeLabel}</span>}
        {a.archived && <ArchivedBadge />}
      </td>
      {/* Grouped: the group header owns the category, so show the finer account type here. */}
      <td className="py-3 text-ink-soft">{inGroup ? typeLabel : accountCategory(a.type).label}</td>
      <td className="py-3 text-ink-faint">{a.institution ?? '—'}</td>
      <td
        className={`py-3 text-right tnum font-medium ${Number(a.valueEur) < 0 ? 'text-negative' : ''}`}
      >
        <Money>{formatEur(a.valueEur)}</Money>
        {/* The account value is a total like any other: it must not look complete
            when one of its lines could not be priced, nor current when the price
            behind it stopped moving weeks ago. */}
        <PriceFreshnessMark
          pricing={{
            pricedHoldings: a.pricedHoldings,
            unpricedHoldings: a.unpricedHoldings,
            asOf: a.priceAsOf,
            asOfByKind: a.priceAsOfByKind,
            foreignCurrency: a.foreignCurrency,
          }}
        />
        {/* And the other half of the same question, for the accounts the marks above
            can say nothing about: a value nobody quotes and somebody typed. On its
            own line rather than beside the figure, because it is shown on every such
            account and always will be, so it must not push the amount around. */}
        {a.balanceAsOf && (
          <div>
            <ValueAgeMark date={a.balanceAsOf} />
          </div>
        )}
      </td>
      <td
        className={`py-3 text-right tnum ${a.gainPct !== null ? signClass(a.gainPct) : 'text-ink-faint'}`}
      >
        {a.gainAbs !== null && a.gainPct !== null ? (
          <div className="leading-tight">
            <div>
              {Number(a.gainAbs) >= 0 ? '+' : ''}
              <Money>{formatEur(a.gainAbs)}</Money>
            </div>
            {/* No opacity here: every skin tunes its sign colours to 4.5:1 exactly,
                so fading one to 80% drops it under the threshold. Size carries the
                hierarchy instead. */}
            <div className="text-xs">{formatPct(a.gainPct)}</div>
            {a.openedAt && (
              <div className="text-[10px] text-ink-faint">
                {t('accountsCol.since', { year: new Date(a.openedAt).getUTCFullYear() })}
              </div>
            )}
          </div>
        ) : (
          '—'
        )}
      </td>
      <td className="py-3 pr-5 pl-4 text-right">
        <AccountActions
          account={a}
          onSync={onSync}
          syncing={syncing}
          onEdit={onEdit}
          onArchive={onArchive}
          archiving={archiving}
          onDelete={onDelete}
        />
      </td>
    </tr>
  );
}

/** What an account row lets the reader do, wherever the row is drawn. Shared by
 * the table and by the record list the same accounts become on a narrow screen, so
 * neither presentation can quietly end up with fewer gestures than the other. */
export function AccountActions({
  account: a,
  onSync,
  syncing,
  onEdit,
  onArchive,
  archiving,
  onDelete,
  /** Thumb-sized targets, for the record list. */
  roomy = false,
}: {
  account: AccountRow;
  onSync: () => void;
  syncing: boolean;
  onEdit: () => void;
  onArchive: () => void;
  archiving: boolean;
  onDelete: () => void;
  roomy?: boolean;
}) {
  const { t } = useTranslation('wealth');
  // 44 by 44 in the record list, which is the size the platform guide asks of anything
  // a thumb has to hit. The table keeps its 32px targets: a pointer is not a thumb, and
  // six columns have no room to spare.
  const pad = roomy ? 'flex h-11 w-11 items-center justify-center' : 'p-2';
  return (
    <div className={roomy ? 'flex flex-wrap gap-0.5' : 'flex justify-end gap-0.5'}>
      {/* Containers get a direct route to their own "add a line" form. */}
      {LINE_FORM[a.type] && !a.archived && (
        <Link
          to={`/ajouter/${LINE_FORM[a.type]}?account=${a.id}`}
          aria-label={t('manager.actionAddLine')}
          title={t('manager.actionAddLine')}
          className={`rounded ${pad} text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink`}
        >
          <IconPlus width={16} height={16} />
        </Link>
      )}
      {a.type === 'crypto_wallet' && (
        <IconBtn label={t('manager.actionSync')} onClick={onSync} disabled={syncing} pad={pad}>
          <IconRefresh width={16} height={16} />
        </IconBtn>
      )}
      <IconBtn label={t('manager.actionEdit')} onClick={onEdit} pad={pad}>
        <IconEdit width={16} height={16} />
      </IconBtn>
      <IconBtn
        label={a.archived ? t('manager.actionUnarchive') : t('manager.actionArchive')}
        onClick={onArchive}
        disabled={archiving}
        pad={pad}
      >
        {a.archived ? (
          <IconArchiveRestore width={16} height={16} />
        ) : (
          <IconArchive width={16} height={16} />
        )}
      </IconBtn>
      <IconBtn label={t('manager.actionDelete')} danger onClick={onDelete} pad={pad}>
        <IconTrash width={16} height={16} />
      </IconBtn>
    </div>
  );
}

/** Category header row of the grouped view: the category's share of assets, its
 * total, and the click target that folds its accounts away. */
export function AccountGroupRow({
  group: g,
  assetTotal,
  open,
  onToggle,
}: {
  group: AccountGroup;
  assetTotal: number;
  open: boolean;
  onToggle: () => void;
}) {
  const share = assetTotal > 0 && g.total > 0 ? (g.total / assetTotal) * 100 : null;
  const color = CATEGORY_COLOR[g.key] ?? 'var(--c-other)';
  // A category whose every account is archived keeps its header and its total, since
  // both are in the figure above, but it has nothing to fold: no caret, no click.
  const foldable = g.accounts.length > 0;
  return (
    <tr
      className={`border-b border-line ${foldable ? 'cursor-pointer hover:bg-surface-2' : ''}`}
      onClick={foldable ? onToggle : undefined}
    >
      <td colSpan={2} className="py-2.5 pl-5">
        <div className="flex items-center gap-3">
          <CategoryRing pct={share} color={color} />
          <span className="font-medium">{g.label}</span>
          {foldable && (
            <IconCaretUp
              width={13}
              height={13}
              className={`text-ink-faint transition-transform ${open ? '' : 'rotate-180'}`}
            />
          )}
          {foldable && !open && <span className="text-xs text-ink-faint">{g.accounts.length}</span>}
        </div>
      </td>
      <td />
      <td className="py-2.5 text-right tnum font-medium">
        <Money>{formatEur(g.total)}</Money>
        <PriceFreshnessMark pricing={g.pricing} />
      </td>
      <td />
      <td className="pr-5" />
    </tr>
  );
}

/**
 * Small hollow donut for a category group header: the ring fills to the
 * category's share of assets, with the percentage in the centre. Pure CSS
 * (conic-gradient), no chart lib. `pct` null (e.g. a debt) shows a plain dot.
 *
 * `size` and `bare` are what let a table cell borrow it. At 16px there is no room for a
 * figure inside the hole, and none is wanted: the share is written in full beside the
 * ring there, so the ring is the length and the text is the figure. It stays the same
 * mark either way, which is the point of it being one component -- the share of a
 * category and the share of one asset are the same quantity a level apart, and a second
 * way of drawing it would be a third visual language on a screen that already carries two.
 */
export function CategoryRing({
  pct,
  color,
  size = 36,
  bare = false,
}: {
  pct: number | null;
  color: string;
  size?: number;
  bare?: boolean;
}) {
  if (pct === null) {
    return <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />;
  }
  // The hole, as a share of the ring rather than a fixed inset: a 4px wall reads as a
  // ring at 36px and as a filled disc at 16px.
  const hole = Math.round(size * (bare ? 0.5 : 0.72));
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full"
      style={{
        width: size,
        height: size,
        background: `conic-gradient(${color} ${pct}%, var(--surface-2) ${pct}%)`,
      }}
    >
      <span
        className="grid place-items-center rounded-full bg-surface text-[10px] font-semibold tabular-nums text-ink"
        style={{ width: hole, height: hole }}
      >
        {!bare && Math.round(pct)}
      </span>
    </span>
  );
}

function IconBtn({
  label,
  onClick,
  disabled,
  danger,
  pad,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  pad: string;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`rounded ${pad} text-ink-soft transition-colors hover:bg-surface-2 disabled:opacity-40 ${
        danger ? 'hover:text-negative' : 'hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

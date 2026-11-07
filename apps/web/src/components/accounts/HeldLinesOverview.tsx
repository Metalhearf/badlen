import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { accountCategoryOf } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import type { AccountRow } from '../../lib/accounts';
import { CATEGORY_COLOR } from '../../lib/assetClasses';
import { formatEur } from '../../lib/format';
import { signedEurClass, signedEurText } from '../SignedFigure';
import { formatQty, type PositionsData } from '../../lib/positions';
import { Button, EmptyState, StatTile } from '../ui';
import { LoadError } from '../LoadError';
import { GhostPage } from '../ghost/GhostPage';
import ghostFixture from '../ghost/fixtures/lines.json';
import { PriceFreshnessNote } from '../PriceFreshness';
import { AssetsTable } from './AssetsTable';
import { LISTS_LINES } from '../../lib/wealthScreen';
import { LinePanel, useOpenedLine } from './LinePanel';
import { LineRepairDialog } from './LineRepairDialog';
import { linesAsAssets } from './assets';

/**
 * Every held line at once, whichever account holds it. The account's own Lignes tab answers
 * the same question inside one perimeter, from the same route and through the same table;
 * what is here and cannot be there is the account column, the filter over it, and the three
 * figures below.
 *
 * **The three tiles are here and nowhere else.** The realized gain and the sum are answered
 * by `summary` on the positions route and by nothing else in the product. The figure
 * `/performance` calls "plus-value latente" is a different subtraction, what the invested
 * accounts are worth minus what was paid into them, so it never stood in for this one.
 */
export function HeldLinesOverview() {
  const { t } = useTranslation('wealth');
  const { data, isError, isFetching, isLoading, refetch } = useQuery({
    queryKey: qk.positions(),
    queryFn: () => api.get<PositionsData>('/positions'),
  });
  // Already in the cache: the screen framing this one reads the same key. It is here for
  // the one thing the positions route does not say, which is whether the account holding
  // a line is closed.
  const { data: accounts } = useQuery({
    queryKey: qk.accounts(),
    queryFn: () => api.get<AccountRow[]>('/accounts'),
  });
  // Two states because they are two dialogs onto two questions, and the id rather than the
  // row in both: every write refreshes this query, and a row captured at opening time would
  // go on showing the figures the reader just corrected.
  const [opened, openLine, closeLine] = useOpenedLine();
  const [repairing, setRepairing] = useState<string | null>(null);

  const archived = useMemo(
    () => new Set((accounts ?? []).filter((it) => it.archived).map((it) => it.id)),
    [accounts],
  );

  const rows = useMemo(
    () =>
      linesAsAssets(
        data?.positions ?? [],
        // The colour of the category the line's account is filed under, so the hue a
        // reader learnt on the category cards means the same thing here.
        (line) => CATEGORY_COLOR[accountCategoryOf({ type: line.accountType })] ?? 'var(--brand)',
        (kind) => t(`positions.kind.${kind}`, { defaultValue: kind }),
        {
          heldQuantity: (qty) => t('accounts.quantityHeld', { qty: formatQty(qty) }),
          openLine: t('accounts.openLine'),
          withAccount: true,
        },
        archived,
      ),
    [data, archived, t],
  );

  if (isError && !data) return <LoadError onRetry={() => void refetch()} retrying={isFetching} />;
  // This very view, rendered against sample answers with its ink taken away, rather than a
  // spinning ring alone on an empty screen while the two routes answer. It renders
  // *itself*, which is the point: a skeleton that cannot drift from the page it stands
  // for. Nothing is drawn for the first 200 ms, and the nested copy meets `GhostContext`
  // before it can ask for a skeleton of its own. The fixture came off /positions with the
  // page, and is regenerated: this screen reads the accounts route too.
  if (isLoading || !data)
    return (
      <GhostPage fixture={ghostFixture} label={t('loading')}>
        <HeldLinesOverview />
      </GhostPage>
    );

  /* No line at all: three tiles reading +0,00 € beside two dashes, over a table with a
     header and no rows. Each of those is right once there is a book to describe, and none
     of them is the answer to a reader who has not bought anything yet. */
  if (data.positions.length === 0) {
    return (
      <EmptyState
        title={t('accounts.lines.blank.title')}
        help={t('accounts.lines.blank.help')}
        action={
          <Link to="/ajouter">
            <Button>{t('accounts.lines.blank.cta')}</Button>
          </Link>
        }
      />
    );
  }

  const onSheet = data.positions.find((it) => it.id === opened) ?? null;
  const onRepair = data.positions.find((it) => it.id === repairing) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        {/* The `h1` of this address, at the same 30 px as the other destinations of the
            wealth section; see the twin block in `OperationsOverview` for why the two
            readings that cross the envelopes need one of their own. */}
        <h1 className="font-display text-3xl tracking-tight">{t('accounts.lines.title')}</h1>
        <p className="measure-line mt-1 text-sm text-ink-soft">{t('accounts.lines.subtitle')}</p>
        <PriceFreshnessNote pricing={data.pricing} className="mt-1" />
      </div>

      <div className="grid grid-cols-3 gap-5 max-md:grid-cols-1">
        <GainTile
          title={t('positions.summaryUnrealized')}
          value={data.summary.unrealized}
          // What this total covers, said here rather than inferred: /performance carries
          // a gain under a label of the same family, computed over the envelopes and so
          // including the cash idling in them. Two right figures, and nothing on this
          // side used to say which one a reader was looking at.
          note={t('positions.summaryUnrealizedNote')}
        />
        <GainTile
          title={t('positions.summaryRealized')}
          value={data.summary.realized}
          // The note carries the reason for the dash: no dated lot on file means the
          // realized gain is unknown, and saying zero would be a claim about sells.
          note={
            data.summary.realized === null
              ? t('positions.summaryRealizedUnknown')
              : t('positions.summaryRealizedNote')
          }
        />
        <GainTile title={t('positions.summaryTotal')} value={data.summary.total} />
      </div>

      <AssetsTable
        rows={rows}
        label={t('accounts.lines.title')}
        holds={LISTS_LINES}
        storageKey="badlen:accounts:assets:lines"
        // The filter over the account holding each line, which is the one narrowing this
        // list has that an account's own tab cannot: there, every row is held in the same
        // place. `AssetRow.institution` carries the account name for that reason.
        withInstitution
        institutionLabel={t('accounts.assets.filterAccount')}
        emptyLabel={t('accounts.noLines')}
        onOpenRow={(row) => openLine(row.id)}
        // The pencil beside each line, which is the one door onto the seven figures
        // declared about it. A line held in a closed account does not get one, and the
        // table reads `archived` off the row to decide that.
        onRepairRow={(row) => setRepairing(row.id)}
      />

      {onSheet && (
        <LinePanel
          name={onSheet.name}
          kind={onSheet.kind}
          ticker={onSheet.ticker}
          contract={onSheet.contract}
          holdingId={onSheet.id}
          onClose={closeLine}
        />
      )}

      {onRepair && (
        <LineRepairDialog
          name={onRepair.name}
          kind={onRepair.kind}
          ticker={onRepair.ticker}
          contract={onRepair.contract}
          accountId={onRepair.accountId}
          holdingId={onRepair.id}
          // The declared state travels on the row rather than inside `editable`, exactly
          // as the account's own tab passes it: the list reads it too, and a second copy
          // in the payload would be one more thing to keep in step.
          editable={{ ...onRepair.editable, worthlessAt: onRepair.worthlessAt }}
          fromLots={onRepair.quantityFromLots}
          feesFromLots={onRepair.feesFromLots}
          heldQuantity={formatQty(onRepair.quantity)}
          heldCostBasis={onRepair.costBasis === null ? '\u2014' : formatEur(onRepair.costBasis)}
          heldFees={onRepair.feesTotal === null ? null : formatEur(onRepair.feesTotal)}
          // A deleted line has no row left to correct, so the dialog goes with it.
          onDone={() => setRepairing(null)}
          onClose={() => setRepairing(null)}
        />
      )}
    </div>
  );
}

/**
 * One of the three gains, as the tile /positions drew it.
 *
 * Null is a dash and never a zero: "nobody knows what you realized" and "you realized
 * nothing" are two different sentences, and only one of them is a claim about sells.
 * That rule is `SignedFigure`'s rule 5 now, and this tile no longer holds its own copy
 * of it, nor of the sign, the ink or the precision beside it.
 */
function GainTile({ title, value, note }: { title: string; value: string | null; note?: string }) {
  return (
    <StatTile
      card
      large
      money={value !== null}
      label={title}
      value={signedEurText(value)}
      valueClass={signedEurClass(value)}
      sub={note}
      subClass="text-ink-faint"
    />
  );
}

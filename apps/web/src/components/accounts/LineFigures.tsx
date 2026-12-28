import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/preferences';
import { Money } from '../../lib/privacy';
import { formatQty, type PositionDetail, type PositionRow } from '../../lib/positions';
import { signedEurClass, signedEurText, signedPctClass, signedPctText } from '../SignedFigure';
import { LoadMore, StatTile, useLot } from '../ui';

/**
 * What the line holds and what it has gained, over the curve: the figures its row prints in
 * a table, said in full here where the reader has opened the line to understand it.
 */
export function LineFigures({ line }: { line: PositionRow }) {
  const { t } = useTranslation('wealth');
  return (
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatTile label={t('positions.panel.quantity')} value={formatQty(line.quantity)} />
      <StatTile
        money={line.costBasis !== null}
        label={t('positions.panel.cost')}
        value={line.costBasis === null ? '—' : formatEur(line.costBasis)}
        note={
          line.costBasisUnit === null
            ? undefined
            : t('positions.panel.perUnit', { amount: formatEur(line.costBasisUnit) })
        }
      />
      <StatTile
        money={line.value !== null}
        label={t('positions.panel.value')}
        value={line.value === null ? '—' : formatEur(line.value)}
      />
      <StatTile
        money={line.gainAbs !== null}
        label={t('positions.panel.gain')}
        value={signedEurText(line.gainAbs)}
        valueClass={signedEurClass(line.gainAbs)}
        sub={signedPctText(line.gainPct)}
        subClass={signedPctClass(line.gainPct)}
      />
    </div>
  );
}

const RECENT_ORDERS = 5;

/**
 * The orders behind the line, the latest first: a line fed by a monthly plan has a
 * hundred of them, and the reader comes for the recent ones. Read, not edited: an order is
 * a movement of the account and is corrected on its Mouvements tab.
 */
export function LineOrders({ detail }: { detail: PositionDetail | null }) {
  const { t } = useTranslation('wealth');
  const page = useLot(
    useMemo(() => [...(detail?.lots ?? [])].reverse(), [detail]),
    RECENT_ORDERS,
  );
  if (detail === null) return null;
  if (detail.lots.length === 0) {
    return <p className="mb-6 text-xs text-ink-soft">{t('positions.panel.noOrders')}</p>;
  }

  return (
    <section className="mb-6">
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-faint">
        {t('positions.panel.orders')}
      </h3>
      <ul className="flex flex-col gap-1.5">
        {page.shown.map((lot) => (
          <li key={lot.id} className="rounded-[var(--radius-sm)] bg-surface-2 px-3 py-2 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <span className="tnum whitespace-nowrap text-ink-soft">{formatDate(lot.date)}</span>
              <span className="tnum">
                <Money>{formatEur(lot.amount)}</Money>
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-soft">
              {t(
                lot.opening
                  ? 'positions.panel.opening'
                  : lot.type === 'buy'
                    ? 'positions.panel.buy'
                    : 'positions.panel.sell',
                { quantity: formatQty(String(lot.quantity)) },
              )}
              {' · '}
              <Money>
                {t('positions.panel.at', { price: formatEur(lot.unitPrice, { decimals: 2 }) })}
              </Money>
            </p>
          </li>
        ))}
      </ul>
      {page.left > 0 && (
        <LoadMore
          className="mt-3"
          label={t('positions.panel.loadMore', { count: page.left })}
          onClick={page.more}
        />
      )}
    </section>
  );
}

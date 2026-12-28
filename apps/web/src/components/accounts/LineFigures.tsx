import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/preferences';
import { Money } from '../../lib/privacy';
import { formatQty, type PositionDetail, type PositionRow } from '../../lib/positions';
import { SignedEur, SignedPct } from '../SignedFigure';
import { LoadMore, useLot } from '../ui';

/**
 * What the line holds and what it has gained, over the curve: the figures its row prints in
 * a table, said in full here where the reader has opened the line to understand it.
 */
export function LineFigures({ line }: { line: PositionRow }) {
  const { t } = useTranslation('wealth');
  return (
    <dl className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Figure label={t('positions.panel.quantity')}>
        <span className="tnum">{formatQty(line.quantity)}</span>
      </Figure>
      <Figure label={t('positions.panel.cost')}>
        {line.costBasis === null ? (
          '—'
        ) : (
          <span className="tnum">
            <Money>{formatEur(line.costBasis)}</Money>
          </span>
        )}
        {line.costBasisUnit !== null && (
          <span className="mt-0.5 block text-xs font-normal text-ink-faint">
            <Money>{t('positions.panel.perUnit', { amount: formatEur(line.costBasisUnit) })}</Money>
          </span>
        )}
      </Figure>
      <Figure label={t('positions.panel.value')}>
        {line.value === null ? (
          '—'
        ) : (
          <span className="tnum">
            <Money>{formatEur(line.value)}</Money>
          </span>
        )}
      </Figure>
      <Figure label={t('positions.panel.gain')}>
        <SignedEur value={line.gainAbs} />
        <span className="mt-0.5 block">
          <SignedPct value={line.gainPct} dense />
        </span>
      </Figure>
    </dl>
  );
}

function Figure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-[var(--radius-sm)] border border-line px-3 py-2.5">
      <dt className="text-xs font-medium uppercase tracking-wider text-ink-faint">{label}</dt>
      <dd className="mt-1 text-base font-medium">{children}</dd>
    </div>
  );
}

/**
 * The orders behind the line, the latest first: a line fed by a monthly plan has a
 * hundred of them, and the reader comes for the recent ones. Read, not edited: an order is
 * a movement of the account and is corrected on its Mouvements tab.
 */
export function LineOrders({ detail }: { detail: PositionDetail | null }) {
  const { t } = useTranslation('wealth');
  const page = useLot(useMemo(() => [...(detail?.lots ?? [])].reverse(), [detail]));
  if (detail === null || detail.lots.length === 0) return null;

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
              {t(lot.type === 'buy' ? 'positions.panel.buy' : 'positions.panel.sell', {
                quantity: formatQty(String(lot.quantity)),
              })}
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

import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SAFE_WITHDRAWAL_RATE_PCT } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { Card, SectionTitle, StatTile } from '../../components/ui';
import { formatEur, formatNumber } from '../../lib/format';
import { usePrivacyFormat } from '../../lib/privacy';

/** The longest horizon this card will date. See the loop that reads it. */
const FIRE_SEARCH_YEARS = 60;

/**
 * Financial independence, on the withdrawal rule the Learn area teaches and qualifies:
 * the rate is `SAFE_WITHDRAWAL_RATE_PCT`, held once for every screen that applies it.
 * Years to FI compound the net worth at the chosen rate plus the last 12 months of
 * savings.
 *
 * The card reads the budget itself, and says nothing at all until it has one: with no
 * expenses on record there is no figure to be independent of, and a number of years
 * computed from zero would be a promise about a book nobody has kept.
 */
export function IndependenceCard({ latestNet, rate }: { latestNet: number; rate: number }) {
  const { t } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const { data: budget } = useQuery({
    queryKey: qk.budget('1y', 'all', 'projections'),
    queryFn: () =>
      api.get<{ income: string; expenses: string; available: string }>('/budget?window=1y'),
  });

  const SWR = SAFE_WITHDRAWAL_RATE_PCT / 100;
  // The card names the rate and the multiple it inverts to; both are read off the one
  // constant rather than spelled in the locale files, where "4 %" and "25x" sat as two
  // more copies of the rule -- the second with the division already done by hand.
  const swrRate = formatNumber(SAFE_WITHDRAWAL_RATE_PCT, { maxDecimals: 2 });
  const swrMultiple = formatNumber(1 / SWR, { maxDecimals: 1 });
  const annualExpenses = budget ? Number(budget.expenses) : 0;
  const annualSavings = budget ? Number(budget.available) : 0;
  const passiveIncome = latestNet * SWR;
  const fireNumber = annualExpenses > 0 ? annualExpenses / SWR : 0;
  const progress = fireNumber > 0 ? Math.min(latestNet / fireNumber, 1) : 0;
  let yearsToFire: number | null = null;
  if (fireNumber > 0 && latestNet < fireNumber) {
    let nw = latestNet;
    const g = 1 + rate / 100;
    // Sixty years and then the answer is "not from here": a horizon longer than a
    // working life dates nothing a reader can act on, and the search has to stop
    // somewhere or a zero rate with no savings never ends.
    for (let y = 1; y <= FIRE_SEARCH_YEARS; y++) {
      nw = nw * g + annualSavings;
      if (nw >= fireNumber) {
        yearsToFire = y;
        break;
      }
    }
  } else if (fireNumber > 0) {
    yearsToFire = 0;
  }

  if (fireNumber <= 0) return null;

  return (
    <Card className="animate-rise">
      <SectionTitle
        className="mb-4"
        title={t('projections.fire.title')}
        info={t('projections.fire.info')}
        aside={t('projections.fire.subtitle', { rate: swrRate })}
      />
      <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
        <StatTile
          label={t('projections.fire.passive')}
          value={`${formatEur(passiveIncome)}`}
          sub={`${pf.amount(formatEur(passiveIncome / 12))}/${t('projections.fire.perMonth')}`}
          info={t('projections.fire.passiveInfo', { rate: swrRate })}
          money
        />
        <StatTile
          label={t('projections.fire.number')}
          value={formatEur(fireNumber)}
          info={t('projections.fire.numberInfo', { rate: swrRate, multiple: swrMultiple })}
          money
        />
        <StatTile
          label={t('projections.fire.progress')}
          value={`${Math.round(progress * 100)} %`}
          valueClass="text-brand"
        />
        <StatTile
          label={t('projections.fire.years')}
          value={
            yearsToFire === 0
              ? t('projections.fire.reached')
              : yearsToFire != null
                ? `${yearsToFire} ${t('projections.fire.yearsUnit')}`
                : '—'
          }
        />
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-brand"
          style={{ width: `${Math.max(progress * 100, 1)}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-ink-faint">{t('projections.fire.note')}</p>
    </Card>
  );
}

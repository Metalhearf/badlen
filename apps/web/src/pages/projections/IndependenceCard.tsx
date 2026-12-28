import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { SAFE_WITHDRAWAL_RATE_PCT } from '@badlen/shared';
import { api } from '../../lib/api';
import { qk } from '../../lib/queryKeys';
import { Card, SectionTitle, StatTile } from '../../components/ui';
import { IconArrowRight } from '../../components/icons';
import { crossRefHref, crossRefLabel, MONTE_CARLO } from '../../components/learn/crossRefs';
import { formatEstimate, formatNumber, pctSign, progressPercent } from '../../lib/format';
import { MoneyText, usePrivacyFormat } from '../../lib/privacy';
import type { ProfileData } from '../../lib/profile';

/** The longest horizon this card will date. See the loop that reads it. */
const FIRE_SEARCH_YEARS = 60;

/**
 * Financial independence, on the withdrawal rule the Learn area teaches and qualifies:
 * the rate is `SAFE_WITHDRAWAL_RATE_PCT`, held once for every screen that applies it.
 * Years to FI compound the net worth at the chosen rate with no new contributions, the
 * basis of the curve and the milestone ladder above, so the dates agree; the dated
 * reading that adds the last 12 months of savings is the line under it.
 *
 * The spending behind the target leaves out the loan instalments: they stop on a known
 * date, and a lifelong rule applied to them multiplied a debt into a capital.
 *
 * The card reads the average month of `/profile`, the one the reserve is measured in, and
 * says nothing at all until it has one: with no expenses on record there is no figure to
 * be independent of, and a number of years computed from zero would be a promise about a
 * book nobody has kept.
 *
 * It sits last on the page, and names the question rather than the movement. What the
 * tiles compute is what an estate can pay out each year without shrinking, and how far the
 * reader is from the capital that would cover their spending: that answers "could I stop
 * working" and "what would this add to a pension" with the same figures, so the sentence
 * under the heading is written for both and keeps "FIRE" as a word it uses. The way
 * further in is the simulator, which is where the four percent rule stops being a single
 * number.
 */
export function IndependenceCard({ latestNet, rate }: { latestNet: number; rate: number }) {
  const { t, i18n } = useTranslation('analytics');
  const pf = usePrivacyFormat();
  const { data: budget } = useQuery({
    queryKey: qk.budget('1y', 'all', 'projections'),
    queryFn: () =>
      api.get<{ income: string; expenses: string; available: string }>('/budget?window=1y'),
  });
  const { data: profile } = useQuery({
    queryKey: qk.profile(),
    queryFn: () => api.get<ProfileData>('/profile'),
  });

  const SWR = SAFE_WITHDRAWAL_RATE_PCT / 100;
  // The card names the rate and the multiple it inverts to; both are read off the one
  // constant rather than spelled in the locale files, where "4 %" and "25x" sat as two
  // more copies of the rule, the second with the division already done by hand.
  const swrRate = formatNumber(SAFE_WITHDRAWAL_RATE_PCT, { maxDecimals: 2 });
  const swrMultiple = formatNumber(1 / SWR, { maxDecimals: 1 });
  // Capped at the spending itself: an instalment paid from an account this page does not
  // read is not part of it, and cannot be taken off.
  const loanMonthly = profile ? Math.min(profile.loanMonthly, profile.monthlyExpenses) : 0;
  const monthlyBasis = profile ? profile.monthlyExpenses - loanMonthly : 0;
  const annualExpenses = monthlyBasis * 12;
  const annualSavings = budget ? Number(budget.available) : 0;
  const passiveIncome = latestNet * SWR;
  const fireNumber = annualExpenses > 0 ? annualExpenses / SWR : 0;
  const progress = fireNumber > 0 ? Math.min(latestNet / fireNumber, 1) : 0;
  const yearsWith = (savings: number): number | null => {
    if (fireNumber <= 0) return null;
    if (latestNet >= fireNumber) return 0;
    let nw = latestNet;
    const g = 1 + rate / 100;
    // Sixty years and then the answer is "not from here": a horizon longer than a
    // working life dates nothing a reader can act on, and the search has to stop
    // somewhere or a zero rate with no savings never ends.
    for (let y = 1; y <= FIRE_SEARCH_YEARS; y++) {
      nw = nw * g + savings;
      if (nw >= fireNumber) return y;
    }
    return null;
  };
  const yearsToFire = yearsWith(0);
  const yearsSaving = annualSavings > 0 ? yearsWith(annualSavings) : null;

  if (fireNumber <= 0) return null;

  return (
    <Card className="animate-rise">
      <SectionTitle
        title={t('projections.fire.title')}
        info={t('projections.fire.info')}
        aside={t('projections.fire.subtitle', { rate: swrRate })}
      />
      <p className="mt-1 mb-4 text-sm text-ink-soft">{t('projections.fire.movement')}</p>
      <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
        <StatTile
          label={t('projections.fire.passive')}
          value={`${formatEstimate(passiveIncome)}`}
          sub={`${pf.amount(formatEstimate(passiveIncome / 12))}/${t('projections.fire.perMonth')}`}
          info={t('projections.fire.passiveInfo', { rate: swrRate })}
          money
        />
        <StatTile
          label={t('projections.fire.number')}
          value={formatEstimate(fireNumber)}
          info={t('projections.fire.numberInfo', { rate: swrRate, multiple: swrMultiple })}
          money
        />
        <StatTile
          label={t('projections.fire.progress')}
          value={`${progressPercent(progress)}${pctSign()}`}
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
          note={
            yearsToFire !== 0 && yearsSaving !== null
              ? t('projections.fire.yearsSaving', {
                  years: yearsSaving,
                  amount: formatEstimate(annualSavings),
                })
              : undefined
          }
          money
        />
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          className="h-full rounded-full bg-brand"
          style={{ width: `${Math.max(progress * 100, 1)}%` }}
        />
      </div>
      <p className="mt-3 text-xs text-ink-faint">
        {t('projections.fire.note')}{' '}
        <MoneyText>
          {t(loanMonthly > 0 ? 'projections.fire.basisNoLoans' : 'projections.fire.basis', {
            amount: formatEstimate(monthlyBasis),
            loans: formatEstimate(loanMonthly),
          })}
        </MoneyText>
      </p>

      {/* The way out to the simulator, shaped like the rows the Learn area, the Objectifs
          page and the Monte Carlo tab itself draw for a reference, and deliberately not
          using any of them: those read their wording from the `learn` namespace, which is
          registered lazily with the whole course text behind it. The reference is the
          shared one, so a retitled tool fails `crossRefs.test.ts` rather than quietly
          pointing at nothing. */}
      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3.5">
        <span className="font-medium text-xs tracking-wider text-ink-faint uppercase">
          {t('projections.fire.further')}
        </span>
        <Link
          to={crossRefHref(MONTE_CARLO, i18n.language)}
          // The title alone does not say what it leads to, so the kind is repeated in the
          // accessible name, the way every other renderer of a reference does it.
          aria-label={t('projections.fire.openTool', {
            title: crossRefLabel(MONTE_CARLO, i18n.language),
          })}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-line px-2.5 py-1 text-xs font-medium text-ink-soft transition-colors hover:bg-surface-2 hover:text-ink pointer-coarse:min-h-9"
        >
          {crossRefLabel(MONTE_CARLO, i18n.language)}
          <IconArrowRight width={12} height={12} className="text-ink-faint" />
        </Link>
      </div>
    </Card>
  );
}

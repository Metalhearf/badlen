import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { formatEur } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import type { PositionRow } from '../../lib/positions';
import { Card, StatTile } from '../ui';

/**
 * How long an envelope has to be held before its income-tax share falls away, by type.
 * Anything absent from this table has no threshold at all: a compte-titres ordinaire and
 * a crypto wallet are taxed the same the day they are opened as ten years later.
 */
const MATURITY_YEARS: Record<string, number> = { pea: 5, av: 8 };

/**
 * What this account would owe if its lines were sold, and what waiting would change.
 *
 * Null when no line of the account shows a positive gain: there is nothing to tax, and
 * the caller has to know that before it draws a heading over an empty card.
 */
interface Estimate {
  taxNow: number;
  taxMatured: number;
  /** The threshold this envelope carries, in years, or null when it carries none. */
  years: number | null;
  /** True once the threshold is behind us, so the reduced rate already applies. */
  matured: boolean;
}

/**
 * Rough tax on the positive unrealized gains of one account.
 *
 * The whole calculation turns on the envelope, which is why it belongs to the account
 * and not to a list of every line the reader holds: a PEA past five years keeps only the
 * social charges, a compte-titres ordinaire carries the lot, an assurance vie has its own
 * rate and its own threshold. One rate per screen would have been a lie about at least one
 * of them.
 *
 * `now` is passed in rather than read here, so the maturity of an envelope is a fact the
 * caller can state and a test can fix.
 */
function estimate(lines: PositionRow[], type: string, openedAt: string | null, now: number) {
  // Since 2026 social charges split by asset: 18.6 % on securities, crypto and the PEA,
  // 17.2 % kept on life insurance. Income tax on gains stays at 12.8 %.
  const IR = 0.128;
  const social = type === 'av' ? 0.172 : 0.186;
  const years = MATURITY_YEARS[type] ?? null;

  // A threshold nobody can date is a threshold not yet crossed: the figures below stay
  // right, and the card says the opening date is missing rather than assume either way.
  let matured = false;
  if (years !== null && openedAt) {
    const day = new Date(openedAt);
    day.setFullYear(day.getFullYear() + years);
    matured = now >= day.getTime();
  }

  let taxNow = 0;
  let taxMatured = 0;
  let any = false;
  for (const line of lines) {
    if (line.gainAbs == null || line.gainAbs <= 0) continue;
    any = true;
    // Today's rate reflects the envelope as it stands; "matured" is the target, which on
    // an envelope with no threshold is the same figure.
    taxNow += line.gainAbs * (matured ? social : social + IR);
    taxMatured += line.gainAbs * (years === null ? social + IR : social);
  }
  if (!any) return null;
  return { taxNow, taxMatured, years, matured } satisfies Estimate;
}

/**
 * What the reader would owe on this account's latent gains, and the argument for waiting.
 *
 * An estimate and never a declaration, which is why the word is in the heading: no
 * allowance, no deduction and no withdrawal of the reader's is known here, and a figure
 * this card is right about to the euro would be an accident.
 *
 * It is not a fee and it does not belong beside them. A fee is what holding this account
 * costs; this is what leaving it would cost, and adding the two would make a total of
 * neither. It sits under the lines the gain comes from instead, on the one screen that
 * knows which envelope those lines are in.
 *
 * Three figures only where there is still something to wait for: today, at maturity, and
 * the gap between them, which is the whole argument for patience. One figure everywhere
 * else -- an envelope with no threshold, an envelope that has already passed its own --
 * because there the second is the first repeated and the third a zero dressed up as a
 * lever. The sentence under the tiles is what says which of the two the reader is looking
 * at, so the missing tiles read as an answer rather than as something not loaded.
 */
export function FiscalEstimate({
  lines,
  type,
  openedAt,
  /** Fixed by the caller in tests; the day itself everywhere else. */
  now = Date.now(),
}: {
  lines: PositionRow[];
  type: string;
  openedAt: string | null;
  now?: number;
}) {
  const { t } = useTranslation('wealth');
  const found = estimate(lines, type, openedAt, now);
  if (!found) return null;
  const { taxNow, taxMatured, years, matured } = found;
  // Whether waiting is still worth anything here, which is the only state where the
  // second and third figures say something the first has not already said.
  const stillToWaitFor = years !== null && !matured;

  // Where this envelope stands, in one sentence, because the three figures above mean
  // different things in each of the four states and none of them says which it is in.
  const status = (() => {
    if (years === null) return t('accounts.fiscal.noThreshold');
    if (matured) return t('accounts.fiscal.matured', { years });
    if (!openedAt) return t('accounts.fiscal.openedUnknown', { years });
    const day = new Date(openedAt);
    day.setFullYear(day.getFullYear() + years);
    return t('accounts.fiscal.reachedOn', {
      years,
      date: formatDate(day.toISOString().slice(0, 10)),
    });
  })();

  return (
    <Card className="@container animate-rise">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-display text-lg tracking-tight">{t('accounts.fiscal.title')}</h2>
        <span className="text-xs uppercase tracking-wider text-ink-faint">
          {t('accounts.fiscal.subtitle')}
        </span>
      </div>
      {/* Three across only when this card really is wide, which is not the same question
          as whether the viewport is: it sits in a column the sidebar has already taken
          248px out of. 26rem is the width at which the tiles clear 115px. */}
      <div
        className={clsx(
          'grid grid-cols-1 gap-3',
          // A lone tile keeps the width of a figure rather than stretching across the
          // card: three columns with two of them empty is a hole, not a layout.
          stillToWaitFor ? '@[26rem]:grid-cols-3' : '@[26rem]:max-w-xs',
        )}
      >
        {/* The rates the whole card runs on hang off the first figure rather than closing
            the card in grey type: they are what turns a gain into this amount, and they
            apply in full to this figure, the other two being the same arithmetic with the
            income-tax share removed. */}
        <StatTile
          label={t('accounts.fiscal.today')}
          money
          value={formatEur(taxNow)}
          valueClass="text-negative"
          info={t('accounts.fiscal.rates')}
        />
        {stillToWaitFor && (
          <>
            <StatTile
              label={t('accounts.fiscal.atMaturity', { years })}
              money
              value={formatEur(taxMatured)}
            />
            <StatTile
              label={t('accounts.fiscal.saving')}
              money
              value={formatEur(taxNow - taxMatured)}
              valueClass="text-positive"
              info={t('accounts.fiscal.savingInfo', { years })}
            />
          </>
        )}
      </div>
      <p className="measure mt-3 text-xs text-ink-soft">{status}</p>
    </Card>
  );
}

import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import {
  taxMaturityYears,
  taxRateOnGains,
  taxRatesFor,
  type StatedTaxRates,
  type TaxRates,
} from '@badlen/shared';
import { formatEur, formatNumber } from '../../lib/format';
import { formatDate } from '../../lib/prefs';
import type { PositionRow } from '../../lib/positions';
import { Card, StatTile } from '../ui';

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
  /** The three rates the two amounts were computed with, defaults and corrections mixed. */
  rates: TaxRates;
  /** What a gain bears today, and what it would bear past the threshold, in percent. */
  nowPct: number;
  afterPct: number;
  /**
   * What a gain bears while the envelope is under its threshold, in percent, whichever
   * side of it this account is on. It is what `afterPct` has to be compared against for
   * the threshold to be a lever rather than a date: the rates are the reader's to set,
   * so nothing guarantees the far side of a threshold is any cheaper than this side.
   */
  beforePct: number;
}

/**
 * Whether this card would draw anything at all.
 *
 * The caller needs the answer before it offers a tab onto it: a tab that opens on nothing
 * promises an answer and hands back an apology. Same call, same rule, one place: the card
 * below returns null on the very condition this reports.
 *
 * The reader's own rates are not passed and do not need to be: they change the amounts,
 * never whether there is one. A gain of zero is untaxed at any rate, and a gain above zero
 * is an estimate to draw even where every rate has been corrected to nothing -- which is
 * the reader's answer to give, and a card saying "rien" is how it is given.
 */
export function hasFiscalEstimate(
  lines: PositionRow[],
  type: string,
  openedAt: string | null,
  now = Date.now(),
): boolean {
  return estimate(lines, type, openedAt, now, undefined) !== null;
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
 * Not one figure of the barème is written here any more. The thresholds and the three
 * rates come from `@badlen/shared`, which is the one place they are declared, with
 * whatever the reader corrected on this account laid over them -- so the amounts below,
 * the sentence under them and the advice engine's own sentence all quote one set of
 * numbers.
 *
 * `now` is passed in rather than read here, so the maturity of an envelope is a fact the
 * caller can state and a test can fix.
 */
function estimate(
  lines: PositionRow[],
  type: string,
  openedAt: string | null,
  now: number,
  stated: StatedTaxRates | undefined,
) {
  const rates = taxRatesFor(type, stated);
  const years = taxMaturityYears(type);
  // What a gain bears today, and what it would bear on the far side of the threshold. On
  // an envelope that has none the two are the same number by construction, because
  // `maturedIncomePct` repeats `incomePct` there.
  const beforePct = taxRateOnGains(rates, false);
  const afterPct = years === null ? beforePct : taxRateOnGains(rates, true);

  // A threshold nobody can date is a threshold not yet crossed: the figures below stay
  // right, and the card says the opening date is missing rather than assume either way.
  let matured = false;
  if (years !== null && openedAt) {
    const day = new Date(openedAt);
    day.setFullYear(day.getFullYear() + years);
    matured = now >= day.getTime();
  }

  const nowPct = matured ? afterPct : beforePct;
  let taxNow = 0;
  let taxMatured = 0;
  let any = false;
  for (const line of lines) {
    if (line.gainAbs == null || line.gainAbs <= 0) continue;
    any = true;
    // Today's rate reflects the envelope as it stands; "matured" is the target, which on
    // an envelope with no threshold is the same figure.
    taxNow += (line.gainAbs * nowPct) / 100;
    taxMatured += (line.gainAbs * afterPct) / 100;
  }
  if (!any) return null;
  return {
    taxNow,
    taxMatured,
    years,
    matured,
    rates,
    nowPct,
    afterPct,
    beforePct,
  } satisfies Estimate;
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
 * else -- an envelope with no threshold, an envelope that has already passed its own, and
 * an envelope whose far-side rate the reader has stated no lower than today's -- because
 * there the second is the first repeated and the third a zero dressed up as a lever, or
 * worse a negative one painted green. The last of the three is reachable precisely because
 * the rates are settable: a contract past 150 000 EUR of premiums keeps 12,8 % on the far
 * side of its eight years, and the threshold it still carries then buys nothing. The
 * sentence under the tiles is what says which state the reader is looking at, so the
 * missing tiles read as an answer rather than as something not loaded.
 */
export function FiscalEstimate({
  lines,
  type,
  openedAt,
  /**
   * What the reader corrected about this account's taxation, if anything. Absent means
   * the ordinary case, which is what every account starts out as: the shipped defaults
   * then apply and the sentence under the tiles says so in as many words.
   */
  rates,
  /**
   * Whether this account is closed, which decides one clause of the line at the foot of
   * the card and nothing else. An archived account is read and not written -- that is the
   * rule every tab of an account keeps -- so the rate card hides its button, and a
   * sentence that went on pointing at it would send the reader to a door that is not
   * there.
   */
  archived = false,
  /** Fixed by the caller in tests; the day itself everywhere else. */
  now = Date.now(),
}: {
  lines: PositionRow[];
  type: string;
  openedAt: string | null;
  rates?: StatedTaxRates;
  archived?: boolean;
  now?: number;
}) {
  const { t } = useTranslation('wealth');
  const found = estimate(lines, type, openedAt, now, rates);
  if (!found) return null;
  const { taxNow, taxMatured, years, matured, nowPct, afterPct, beforePct } = found;
  // The rates as the reader reads them, in their own punctuation. One decimal, because
  // that is what a French tax rate has: 17,2 and 18,6 and 7,5.
  const pct = (value: number) => formatNumber(value, { decimals: 1 });
  // The income-tax share this envelope bears as it stands, which is the figure the
  // assumption quotes and the one an allowance would bite into.
  const incomePct = matured ? found.rates.maturedIncomePct : found.rates.incomePct;
  const shares = {
    rate: pct(nowPct),
    income: pct(incomePct),
    social: pct(found.rates.socialPct),
  };
  // Whether this threshold moves the rate at all, which is a comparison and not a type:
  // the far-side rate is one of the three the reader can state, and one stated at or above
  // today's leaves a threshold that changes nothing.
  const reduces = afterPct < beforePct;
  // Whether waiting is still worth anything here, which is the only state where the
  // second and third figures say something the first has not already said.
  const stillToWaitFor = years !== null && !matured && reduces;

  // Where this envelope stands, in one sentence, because the three figures above mean
  // different things in each of the four states and none of them says which it is in.
  const status = (() => {
    if (years === null) return t('accounts.fiscal.noThreshold');
    // Past the cap, in the two shapes that has: the ordinary one, where a reduced rate
    // really did take over, and the one where the reader's own figures leave the far side
    // at today's rate. The second dates the cap and says nothing about a rate, because the
    // sentence that follows it says the rate did not fall -- and a card that promised a
    // reduced rate in one clause and denied it in the next would be the false statement
    // this whole table was written to end, one state further in. The date is one clause and
    // the reduced rate another, so the half that is true in both states is written once.
    if (matured) {
      const past = t('accounts.fiscal.matured', { years });
      return reduces ? `${past} ${t('accounts.fiscal.maturedDrop')}` : past;
    }
    if (!openedAt) return t('accounts.fiscal.openedUnknown', { years });
    const day = new Date(openedAt);
    day.setFullYear(day.getFullYear() + years);
    return t('accounts.fiscal.reachedOn', {
      years,
      date: formatDate(day.toISOString().slice(0, 10)),
    });
  })();

  // And, where the threshold moves no rate, the one extra thing that has to be said: the
  // two tiles are gone because the far-side rate is not lower, and for no other reason.
  // It is added to the date rather than put in its place, because the date still means
  // something -- it is the day this contract's annual allowance opens, whatever the rate
  // on the far side of it -- and the sentence claims nothing beyond the comparison it has
  // actually made.
  const noSaving = years !== null && !reduces ? t('accounts.fiscal.noSaving') : null;

  // The allowance qualifies a figure, not an account, and this card draws up to three of
  // them. A withdrawal made today from a contract still under its eight years costs the
  // full rate, so the figure at the top of the card gets no reserve; but the two tiles
  // beside it are amounts computed at the far-side rate by construction, and past the cap
  // income tax bites only what exceeds the annual allowance. Left unreserved they overstate
  // the future tax and understate the saving -- which is to weaken the very argument those
  // two tiles exist to make.
  //
  // So the reserve follows whichever figure the card is actually showing, and never both:
  // a matured contract draws no maturity tile (`stillToWaitFor` is false there), and a
  // young one has its visible figure qualify today rather than the cap. Excluded either
  // way: every envelope but the assurance-vie, which carries no allowance at all, and a
  // rate of zero income tax, which leaves an allowance nothing to reduce.
  const allowance = (() => {
    if (type !== 'av') return null;
    if (matured) return incomePct > 0 ? t('accounts.fiscal.assumptionAllowance') : null;
    return stillToWaitFor && found.rates.maturedIncomePct > 0
      ? t('accounts.fiscal.assumptionAllowanceAhead')
      : null;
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
        {/* No mark on this one: the rates behind this figure are the line at the foot of
            the card, in the open and in the same three numbers, and one rule written twice
            on one card is one rule that can be half-corrected. The tile beside it does
            carry a mark, and is not a repeat of anything: it runs on the rate of the far
            side of the threshold, which no other sentence here quotes. */}
        <StatTile
          label={t('accounts.fiscal.today')}
          money
          value={formatEur(taxNow)}
          valueClass="text-negative"
        />
        {stillToWaitFor && (
          <>
            <StatTile
              label={t('accounts.fiscal.atMaturity', { years })}
              money
              value={formatEur(taxMatured)}
              // The second figure runs on a rate of its own, so it carries its own mark
              // rather than borrowing the first one's: an estimate that states what it
              // rests on has to state it beside each figure it rests differently on.
              info={t('accounts.fiscal.maturityRate', {
                years,
                rate: pct(afterPct),
                income: pct(found.rates.maturedIncomePct),
                social: pct(found.rates.socialPct),
              })}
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
      {/* One paragraph out of the clauses this state has earned, in the order a reader
          needs them: where the envelope stands, and -- where the reader's own figures leave
          the far side no cheaper -- the fact that the threshold moves no rate. Composed
          rather than written out state by state: a clause that exists once is a clause that
          cannot be corrected in one place and left stale in another.

          The clause about a missing opening date names where to state it, and that is new:
          it used to say only that the threshold could not be dated. It had to, because
          there was nowhere to go -- the route accepted `openedAt` and no screen in this
          application wrote it, so telling a reader to fill it in was pointing at a door
          that did not exist. The door was built with the account's own settings, beside
          the ceiling on its payments and the platform fees, exactly where this comment
          said it belonged, so the clause points there now. */}
      <p className="measure-note mt-3 text-xs text-ink-soft">
        {[status, noSaving].filter(Boolean).join(' ')}
      </p>
      {/* The hypothesis, in one line and in the open: the rates and the base they are
          applied to. An estimate that applies a barème in silence asks to be trusted; one
          that says what it used asks to be checked. The base is named as loudly as the
          rates because a reader who reads the amount as their tax would otherwise be wrong
          in the comfortable direction. Visible and not behind a mark, because it is the one
          sentence a reader who never opens a tooltip still has to be told, and the only
          place these three rates are written.

          The allowance is a clause of its own, and which figure it qualifies is decided
          above, where the states are laid out. It is written in the open here rather than
          behind either tile's mark because it is a reserve on an amount, and a reader who
          never opens a tooltip is exactly the reader who would otherwise read one of these
          amounts as a bill.

          It is said here and nowhere else. The rate card explains what Badlen cannot know
          about a contract, and it is on the Réglages tab with the rest of what this
          account can be set to; the amounts an allowance would lower are on this card, so
          the reserve belongs beside them and exists once.

          The offer to correct the rates is a clause of its own for the same reason: the
          rate and the base it is applied to are as true of a closed account as of an open
          one, and only the offer is not. */}
      <p className="measure-note mt-1 text-xs text-ink-faint">
        {t('accounts.fiscal.assumption', shares)}
        {allowance ? ` ${allowance}` : ''}
        {archived ? '' : ` ${t('accounts.fiscal.assumptionSet')}`}
      </p>
    </Card>
  );
}

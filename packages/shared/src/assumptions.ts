/**
 * The default figures the projections and the simulators start from.
 *
 * Every screen that projects has to open on *some* number, and each one used to write
 * its own: the growth rate was a `5` in the API service, a `5` in the page's `useState`
 * and a `5` spelled out in a DTO comment. None of the three knew about the others, so
 * the first one moved would have left a page drawing its curve at one rhythm while the
 * server dated the milestones under it at another.
 *
 * What belongs here is a figure the product *chose* and offers as a starting point.
 * A figure somebody else sets -- the SMIC, the HCSF ceiling, a tax rate -- is not an
 * assumption and does not go here: it needs a source and a date, not a name.
 *
 * Percentages are held as percent (5 means 5 %), because that is what the fields the
 * reader edits are in and what the query string carries.
 */

/**
 * The annual growth rate the wealth projection opens on, in percent.
 *
 * A chosen value and nothing more: no source is claimed for it and none should be
 * invented. It is the round figure a reader recognises as "a long-run average" and
 * immediately overrides with their own -- the field beside the curve exists for that,
 * and the API takes `?rate=` from anyone who has an opinion.
 *
 * Read by `AnalyticsService` when the query carries no rate, and by the projections
 * page for the first render before the API's own answer arrives. Those two have to be
 * the same number: the page draws the curve and the server dates the milestones printed
 * under it, and a reader looking at both is looking at one projection.
 */
export const DEFAULT_GROWTH_RATE_PCT = 5;

/**
 * The withdrawal rate the "how much capital would cover my expenses" figures use, in
 * percent.
 *
 * Not a product invention: the Learn area teaches it, and `monteCarlo.intro` spends a
 * whole section saying what it is worth -- that 4 % rests on an average return, that the
 * average almost never happens, and that the order of the good and bad years decides the
 * outcome as much as their mean. The course anchors it at
 * `flux-reserve-et-discipline#0`, which pairs it with the ~5 % real return of
 * `arithmetique-du-long-terme#3`.
 *
 * It was written four times over: `SWR = 0.04` inside the body of the projections page,
 * the withdrawal field of the wealth simulator, the Monte-Carlo page's own slider, and
 * -- worst of the four -- `25 times annual expenses` in `bridges.ts`, which is the same
 * rule with the division already done by hand, in a second file, in words. A page that
 * teaches "4 % is not a safe number" while four copies of it sit in the code is a page
 * that cannot change its mind.
 *
 * Percent, like everything here. The two figures it drives are a passive income
 * (`net * rate`) and the capital that would produce one (`expenses / rate`), so callers
 * divide by 100 once at the point of use.
 */
export const SAFE_WITHDRAWAL_RATE_PCT = 4;

/**
 * The long-run real return of a developed-market equity portfolio, in percent.
 *
 * The course names it, in `arithmetique-du-long-terme#3`: "over more than a century, the
 * real return of developed-market equities comes out on the order of 5 % a year, within a
 * point or two depending on the market". Real, so inflation is already out of it and any
 * amount grown at this rate is in today's euros.
 *
 * This is the figure four screens were each answering with on their own: compound
 * interest opened on 5, the savings goal on 6, the wealth simulator on 8 nominal, and
 * Monte-Carlo on 5 real. A reader who walked the four in one sitting got four answers to
 * the one question they had asked, and nothing on screen said which of the four the
 * application stands behind. They all open on this now; a reader who disagrees still has
 * the field.
 *
 * The nominal-facing tools do not restate it as a nominal figure. They derive one, with
 * `realToNominalPct`, so that the pair they show is arithmetically the pair below rather
 * than a second opinion typed beside it.
 */
export const EQUITY_REAL_RETURN_PCT = 5;

/**
 * The inflation the product assumes when it has to assume one, in percent.
 *
 * The course states the regime in `arithmetique-du-long-terme#1`: "the euro area's
 * central bank targets 2 % over the medium term and French inflation has run around 2 %
 * a year over recent decades, with peaks above 5 % during shocks". That is the figure,
 * and it is the one an erosion tool should open on.
 *
 * Two tools sitting next to each other used to assume two different rates -- 2.5 % in the
 * erosion tool, 3 % in the wealth simulator -- so the same capital lost a different amount
 * of purchasing power depending on which one a reader happened to open. The 2.5 came from
 * a worked example in that same course section ("1.5 % against 2.5 % inflation loses about
 * 10 % over ten years"); an illustration is not the assumption, and either tool takes the
 * reader's own figure in one keystroke.
 */
export const INFLATION_PCT = 2;

/**
 * The nominal rate that yields `realPct` once `INFLATION_PCT` is taken out, in percent.
 *
 * The course's own arithmetic, from `arithmetique-du-long-terme#1`: real is obtained by
 * dividing and not by subtracting, `(1 + nominal) / (1 + inflation) - 1`, so the nominal
 * that produces a given real is the multiplication back. At 5 % real and 2 % inflation
 * that is 7.1 %, not 7 %, and the gap widens with inflation -- which is exactly why the
 * figure is computed rather than typed.
 *
 * Rounded to two decimals because the result lands in a field a reader edits, and a rate
 * carrying fifteen digits is not a rate anybody typed.
 */
export function realToNominalPct(realPct: number): number {
  const nominal = ((1 + realPct / 100) * (1 + INFLATION_PCT / 100) - 1) * 100;
  return Math.round(nominal * 100) / 100;
}

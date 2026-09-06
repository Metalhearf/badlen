/**
 * Figures this codebase does not decide.
 *
 * A number somebody else sets -- a regulator, a ministry, a statistical institute -- is
 * not an assumption and does not belong beside one (see `assumptions.ts`, which holds the
 * figures the product chose). What it needs is not a name: it is the text that set it and
 * the day it took effect, so that a reader who has to check whether it is still true knows
 * where to look and how old the answer is.
 *
 * Not every such figure lives here. One belongs next to its single reader instead:
 * `SMIC_NET_MONTHLY`, in `apps/api/src/insights/insights.service.ts`, is read once, in one
 * sentence, and carries its own freshness test beside it. The rule is the same either way
 * -- one place, a source, a date -- and the choice is only about which single place. What
 * puts a figure here is more than one reader, which is what the ceiling below has.
 */

/**
 * The maximum share of net income a household's loan instalments should take, in percent.
 *
 * Set by France's Haut Conseil de stabilité financière. It is not advice this application
 * invented and not a figure it may quietly move: HCSF decision D-HCSF-2021-7 of
 * 29 September 2021 made it binding from 1 January 2022, on what had been a
 * recommendation since December 2019. The ceiling is 35 % of net income, borrower's
 * insurance included, over a term of 25 years at most (27 where repayment is deferred),
 * and lenders hold a discretionary margin of about 20 % of their quarterly production.
 * The HCSF reviews it, so it has changed in nature once already and can change in value.
 *
 * Two screens read it. The borrowing-capacity simulator opens its ratio field on it, and
 * the debt-ratio tile of the insights grid uses it as the length of its bar and as the
 * line between "below" and "above". Neither states it any more: the tile's caption
 * interpolates this figure, and the simulator's caption interpolates *the reader's own
 * field*, which is the distinction that made this a defect rather than a duplication --
 * a reader who typed 33 read a note underneath that said 35.
 *
 * The course text is not a copy of this constant and is deliberately left alone: it
 * teaches the rule with its term limit, its derogation margin and how rental income
 * counts, which is a paragraph about a norm rather than an instance of a number.
 */
export const HCSF_MAX_DEBT_RATIO_PCT = 35;

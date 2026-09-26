/**
 * Figures this codebase does not decide, set by a regulator, a ministry or a statistical
 * institute. Each carries the text that set it and the day it took effect, so a reader
 * checking whether it is still true knows where to look.
 *
 * A figure with one reader lives next to that reader instead (`SMIC_NET_MONTHLY` in the
 * insights service). What puts one here is having more than one.
 */

/**
 * The maximum share of net income a household's loan instalments should take, in percent.
 *
 * Set by France's Haut Conseil de stabilité financière: decision D-HCSF-2021-7 of
 * 29 September 2021, binding from 1 January 2022. The ceiling is 35 % of net income,
 * borrower's insurance included, over a term of 25 years at most (27 where repayment is
 * deferred), with a discretionary margin of about 20 % of a lender's quarterly
 * production. The HCSF reviews it.
 *
 * Read by the borrowing-capacity simulator and by the debt-ratio tile. Neither states the
 * figure: the tile's caption interpolates this constant, the simulator's interpolates the
 * reader's own field, so a reader who typed 33 does not read a note saying 35.
 *
 * The course text teaches the rule with its term limit and its derogation margin, which
 * is a paragraph about a norm rather than an instance of this number.
 */
export const HCSF_MAX_DEBT_RATIO_PCT = 35;

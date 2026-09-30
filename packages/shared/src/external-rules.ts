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

/**
 * The ceiling on what one holder may PAY INTO a PEA, in euros.
 *
 * Set by article L221-30 of the code monétaire et financier. The figure is the one the
 * loi de finances pour 2014 (n° 2013-1278 of 29 December 2013, article 13) raised it to,
 * in force since 1 January 2014, and unchanged since. It is per plan and per holder: two
 * spouses hold two ceilings.
 *
 * What the ceiling counts is the payments, never the value: gains and reinvested
 * dividends consume none of it, and a withdrawal gives none of it back. The wording of
 * that distinction, and why this application can only know the payments by being told
 * them, is with the table that reads this number (`CONTRIBUTION_CAP_EUR` in `domain.ts`).
 */
export const PEA_CONTRIBUTION_CAP_EUR = 150_000;

/**
 * The ceiling on payments into a PEA-PME-ETI, in euros.
 *
 * Article L221-32-1 of the same code, at the figure the loi PACTE (n° 2019-486 of
 * 22 May 2019, article 92) set, in force since 24 May 2019. The two ceilings are not
 * added: a holder of both plans may pay 225 000 EUR across them, so a PEA filled to
 * 150 000 leaves 75 000 for the PEA-PME.
 *
 * Here although no account in this build is a PEA-PME: the screen that draws the PEA's
 * ceiling says in one sentence that the PEA-PME's is another figure, and one source keeps
 * that sentence and the table from quoting two different numbers.
 */
export const PEA_PME_CONTRIBUTION_CAP_EUR = 225_000;

/**
 * The ceilings on what may be PAID INTO each regulated savings product, in euros, keyed by
 * the value `Account.savingsProduct` stores.
 *
 * Read by `savingsCapEur` in `domain.ts`, which is the only door to this table, and by the
 * advice engine through it.
 *
 * Every one of them caps the payments and nothing else. Interest credited on 31 December
 * is not a payment: it is added on top, it carries the balance past the ceiling, and it
 * earns interest itself in the years after. A holder whose passbook is full may pay in no
 * more, and their passbook has not stopped earning. Several of the texts below say so in
 * as many words (article R315-29 for the PEL caps the payments "hors intérêts
 * capitalisés"), which is why no screen may read a balance as a total paid in: the balance
 * is the payments plus every year of interest since the account was opened, and this
 * application holds neither figure apart.
 *
 * One entry per product, each with the text that set it and the day it took effect. They
 * move: the LEP's went from 7 700 to 10 000 EUR in 2023, the Livret A's from 19 125 to
 * 22 950 in 2013. Whoever checks in two years needs to know which article to open.
 */
export const SAVINGS_CONTRIBUTION_CAP_EUR: Record<string, number> = {
  /**
   * Livret A, for a natural person: article R221-2 of the code monétaire et financier, at
   * the figure décret n° 2012-1445 of 24 December 2012 raised it to, in force since
   * 1 January 2013. An association holds a higher one (76 500 EUR), which this table does
   * not carry because nothing here tells an association's passbook from a person's.
   */
  livret_a: 22_950,
  /**
   * Livret de développement durable et solidaire: article R221-6 of the same code, at the
   * figure décret n° 2012-1056 of 18 September 2012 doubled it to, in force since
   * 1 October 2012.
   */
  ldds: 12_000,
  /**
   * Livret d'épargne populaire: article R221-49, at the figure décret n° 2023-750 of
   * 9 August 2023 raised it to from 7 700 EUR, in force since 1 October 2023. Holding one
   * is means-tested every year, which is a fact about the holder and not about the
   * ceiling.
   */
  lep: 10_000,
  /** Livret jeune: article R221-77 of the same code. Unchanged since the franc. */
  livret_jeune: 1_600,
  /**
   * Plan d'épargne logement: article R315-29 of the code de la construction et de
   * l'habitation, which caps the payments "hors intérêts capitalisés" in those words.
   * Unchanged since the franc.
   */
  pel: 61_200,
  /**
   * Compte épargne logement: article R315-10 of the same code, on the same terms.
   * Unchanged since the franc.
   */
  cel: 15_300,
};

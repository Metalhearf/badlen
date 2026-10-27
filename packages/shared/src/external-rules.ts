/**
 * Figures this codebase does not decide, set by a regulator, a ministry or a statistical
 * institute. Each carries the text that set it and the day it took effect, so a reader
 * checking whether it is still true knows where to look.
 */

/**
 * The maximum share of net income a household's loan instalments should take, in percent.
 *
 * Set by France's Haut Conseil de stabilité financière: decision D-HCSF-2021-7 of
 * 29 September 2021, binding from 1 January 2022. The ceiling is 35 % of net income,
 * borrower's insurance included, over a term of 25 years at most (27 where repayment is
 * deferred), with a discretionary margin of about 20 % of a lender's quarterly
 * production. The HCSF reviews it.
 */
export const HCSF_MAX_DEBT_RATIO_PCT = 35;

/**
 * The ceiling on what one holder may PAY INTO a PEA, in euros.
 *
 * Set by article L221-30 of the code monétaire et financier, at the figure the loi de
 * finances pour 2014 (n° 2013-1278 of 29 December 2013, article 13) raised it to, in force
 * since 1 January 2014. It is per plan and per holder: two spouses hold two ceilings.
 *
 * What the ceiling counts is the payments, never the value: gains and reinvested dividends
 * consume none of it, and a withdrawal gives none of it back.
 */
export const PEA_CONTRIBUTION_CAP_EUR = 150_000;

/**
 * The ceiling on payments into a PEA-PME-ETI, in euros.
 *
 * Article L221-32-1 of the same code, at the figure the loi PACTE (n° 2019-486 of
 * 22 May 2019, article 92) set, in force since 24 May 2019. The two ceilings are not
 * added: a holder of both plans may pay 225 000 EUR across them, so a PEA filled to
 * 150 000 leaves 75 000 for the PEA-PME.
 */
export const PEA_PME_CONTRIBUTION_CAP_EUR = 225_000;

/**
 * The ceilings on what may be PAID INTO each regulated savings product, in euros, keyed by
 * the value `Account.savingsProduct` stores. Read through `savingsCapEur` in `domain.ts`.
 *
 * Every one of them caps the payments and nothing else. Interest credited on 31 December
 * is not a payment: it is added on top, it carries the balance past the ceiling, and it
 * earns interest itself in the years after (article R315-29 for the PEL caps the payments
 * "hors intérêts capitalisés"). So no screen may read a balance as a total paid in, and
 * this application holds neither figure apart.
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
   * 9 August 2023 raised it to from 7 700 EUR, in force since 1 October 2023.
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

/**
 * The legal retirement age, in years, for a reader born in or after `fromBirthYear`.
 *
 * Article L161-17-2 of the code de la sécurité sociale as loi n° 2023-270 of 14 April 2023
 * set it: 64 for the generations born from 1968 on. The LFSS 2026 suspends the rise for
 * pensions starting from 1 September 2026, which moves the generations born 1961 to 1968
 * and leaves 64 for those born from 1969 (service-public.gouv.fr, A18825, read on
 * 26 October 2026). Only that row is stated: the generations in transition get no figure
 * proposed rather than one the next budget law may already have changed.
 */
export const LEGAL_RETIREMENT_AGE: { fromBirthYear: number; age: number }[] = [
  { fromBirthYear: 1969, age: 64 },
];

/** The legal retirement age for a birth year, or null where this table states none. */
export function legalRetirementAge(birthYear: number): number | null {
  const row = LEGAL_RETIREMENT_AGE.filter((r) => birthYear >= r.fromBirthYear).at(-1);
  return row?.age ?? null;
}

/**
 * The age at which a pension is paid at the full rate whatever the quarters counted:
 * 67 for the generations born from 1955 on, article L351-8 of the code de la sécurité
 * sociale (service-public.gouv.fr, F32128).
 */
export const FULL_RATE_AGE = 67;

/**
 * Years a donation's allowance takes to come back whole: 100 000 EUR per parent and per
 * child, renewed every fifteen years. Article 779 of the code général des impôts
 * (service-public.gouv.fr, F14203).
 */
export const DONATION_ALLOWANCE_RENEWAL_YEARS = 15;

/**
 * Years of holding after which the gain on selling a property other than the main home
 * owes no income tax (22) and no social levies (30). Articles 150 VC of the code général
 * des impôts and L136-7 of the code de la sécurité sociale (service-public.gouv.fr, F10864).
 */
export const PROPERTY_GAIN_EXEMPT_YEARS = { incomeTax: 22, socialLevies: 30 } as const;

/** The age of legal majority, article 414 of the code civil. */
export const MAJORITY_AGE = 18;

/**
 * The yearly allowance on the gains an assurance-vie pays out once it is eight years old,
 * in euros: 4 600 for a single person, 9 200 for a couple taxed together. Article 125-0 A
 * of the code général des impôts.
 */
export const LIFE_INSURANCE_ALLOWANCE_EUR = { single: 4_600, couple: 9_200 } as const;

/**
 * The premiums under which the gains of a contract past eight years keep the 7.5 % rate,
 * in euros, counted across every contract the holder has. Same article, for premiums paid
 * since 27 September 2017 (loi de finances pour 2018, n° 2017-1837 of 30 December 2017).
 */
export const LIFE_INSURANCE_REDUCED_RATE_PREMIUMS_EUR = 150_000;

/**
 * What each beneficiary receives free of duty from premiums paid before the insured turned
 * 70, in euros. Article 990 I of the code général des impôts.
 */
export const LIFE_INSURANCE_DEATH_ALLOWANCE_EUR = 152_500;

/**
 * The net property wealth above which the impôt sur la fortune immobilière is due, in
 * euros. Article 964 of the code général des impôts, since 1 January 2018.
 */
export const IFI_THRESHOLD_EUR = 1_300_000;

/** Investor-profile types + derived computations, shared by the Settings Profile
 * tab and the Dashboard summary so the numbers stay identical. */

export interface Situation {
  birthDate?: string;
  pro?: string;
  owner?: boolean;
  dependents?: number;
  salary?: number;
  fixedExpenses?: number;
  taxRate?: number;
  /**
   * Months of expenses to hold, when the reader would rather say than be told. Unset
   * means the figure is derived below from profession, ownership, dependents and age.
   * Bounded 1 to 24 by the DTO: zero would read as "no emergency fund is fine", and
   * two years of expenses is past any advice this app gives.
   */
  targetMonthsOverride?: number;
}

export interface ProfileData {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  cash: number;
  monthlyExpenses: number;
  monthsCovered: number | null;
  loanMonthly: number;
  situation: Situation | null;
}

// Stored `situation.pro` values, not identifiers: they live in the database.
export const PRO_OPTIONS = [
  'cdi',
  'cdd',
  'interim',
  'independant',
  'sans_emploi',
  'retraite',
  'autre',
];

// Baseline emergency-fund target (months) by employment stability.
const TARGET_BASE: Record<string, number> = {
  cdi: 4,
  cdd: 6,
  interim: 6,
  independant: 8,
  sans_emploi: 9,
  retraite: 5,
  autre: 5,
};

export function riskBand(score: number): { key: string; color: string } {
  if (score < 25) return { key: 'cautious', color: 'var(--c-cash)' };
  if (score < 50) return { key: 'balanced', color: 'var(--positive)' };
  if (score < 75) return { key: 'dynamic', color: 'var(--c-bonds)' };
  return { key: 'aggressive', color: 'var(--negative)' };
}

export function ageFrom(birthDate?: string): number | null {
  if (!birthDate) return null;
  const b = new Date(birthDate);
  if (Number.isNaN(b.getTime())) return null;
  const now = new Date();
  let a = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) a--;
  return a;
}

export type EmergencyFundStatus = 'low' | 'ok' | 'good';
export const STATUS_COLOR: Record<EmergencyFundStatus, string> = {
  good: 'var(--positive)',
  ok: 'var(--c-cash)',
  low: 'var(--negative)',
};

export interface DerivedProfile {
  age: number | null;
  targetMonths: number;
  /** True when `targetMonths` is the reader's own figure rather than the derived one. */
  targetIsCustom: boolean;
  monthlyNeed: number;
  covered: number | null;
  emergencyFundStatus: EmergencyFundStatus | null;
  debtRatio: number | null;
  complete: boolean;
}

/** Just enough of `t` to build the sentence below, so this file stays out of i18n. */
type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * Why the target came out at this many months, in one sentence.
 *
 * Listing profession, ownership, dependents and age only explains the figure while
 * the figure is derived from them: once the reader has set it themselves those
 * factors no longer produce it, so it says whose number it is and where to change
 * it instead of reciting reasons that became false.
 *
 * It lives here rather than in the tile that first needed it because the Profile
 * tab names the same figure under the field that overrides it, and two copies of
 * this list would drift apart the first time the formula above gained a factor.
 * Keys come from the `profile` namespace.
 */
export function targetWhy(
  t: Translate,
  sit: Situation,
  d: Pick<DerivedProfile, 'age' | 'targetIsCustom'>,
): string {
  if (d.targetIsCustom) return t('emergencyFund.whyCustom');
  const reasons = [t(`situation.pro.${sit.pro ?? 'autre'}`)];
  if (sit.owner) reasons.push(t('emergencyFund.whyOwner'));
  if ((sit.dependents ?? 0) > 0)
    reasons.push(t('emergencyFund.whyDependents', { count: sit.dependents }));
  if (d.age !== null && d.age >= 55) reasons.push(t('emergencyFund.whyAge'));
  return t('emergencyFund.whyIntro') + reasons.join(', ');
}

export function deriveProfile(data: ProfileData, sit: Situation): DerivedProfile {
  const age = ageFrom(sit.birthDate);

  let target = TARGET_BASE[sit.pro ?? 'autre'] ?? 5;
  if (sit.owner) target += 1;
  target += Math.min(sit.dependents ?? 0, 3) * 0.5;
  if (age !== null && age >= 55) target += 1;
  // A stated figure replaces the derived one outright rather than nudging it: the
  // point of saying "six months" is to get six months. Everything downstream — the
  // status bands, the covered ratio, the advice — reads `targetMonths` and so follows
  // without knowing which of the two it is. `targetIsCustom` exists only so the tile
  // can stop explaining the number by factors that no longer produce it.
  const override = sit.targetMonthsOverride;
  const targetIsCustom = typeof override === 'number' && override > 0;
  const targetMonths = targetIsCustom ? Math.round(override) : Math.round(target);

  const fixed = sit.fixedExpenses ?? 0;
  const monthlyNeed = fixed > 0 ? fixed + data.loanMonthly : data.monthlyExpenses;
  const covered =
    fixed > 0 ? (monthlyNeed > 0 ? data.cash / monthlyNeed : null) : data.monthsCovered;
  const emergencyFundStatus: EmergencyFundStatus | null =
    covered === null
      ? null
      : covered >= targetMonths
        ? 'good'
        : covered >= targetMonths * 0.6
          ? 'ok'
          : 'low';

  const salary = sit.salary ?? 0;
  const debtRatio = salary > 0 && data.loanMonthly > 0 ? (data.loanMonthly / salary) * 100 : null;

  const complete = Boolean(sit.birthDate && sit.salary && sit.fixedExpenses);

  return {
    age,
    targetMonths,
    targetIsCustom,
    monthlyNeed,
    covered,
    emergencyFundStatus,
    debtRatio,
    complete,
  };
}

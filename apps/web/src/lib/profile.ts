/** Investor-profile types + derived computations, shared by the Settings Profile
 * tab and the Dashboard summary so the numbers stay identical. */
import type { EmergencyFundStatus } from '@badlen/shared';

export interface Situation {
  birthDate?: string;
  pro?: string;
  owner?: boolean;
  dependents?: number;
  salary?: number;
  fixedExpenses?: number;
  taxRate?: number;
  retirementAge?: number;
  /**
   * Months of expenses to hold, as the reader states it: the safety cushion's
   * `monthsCovered`, not a questionnaire answer. Unset: derived below.
   */
  targetMonthsOverride?: number;
}

/** What `GET /profile` answers; months of cover live only in `cushionCoverage` (lib/goals). */
export interface ProfileData {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  monthlyExpenses: number;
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

/**
 * Baseline emergency-fund target (months) by employment stability. Three on a permanent
 * contract is the course's floor of being covered; each line is a chosen value.
 */
const TARGET_BASE: Record<string, number> = {
  cdi: 3,
  cdd: 6,
  interim: 6,
  independant: 7,
  sans_emploi: 8,
  retraite: 4,
  autre: 4,
};

/**
 * The age from which the target gains a month, a chosen figure read by `deriveProfile`
 * and explained by `targetWhy` and `emergencyFund.whyAge`.
 */
export const AGE_BUMP_FROM = 55;

/**
 * Which band a score falls in, coloured on the asset-class ramp in `RISK_WEIGHT` order, so
 * the band's colour is the holding's that puts a reader in it. Not `--positive` and
 * `--negative`: no band is good or bad, so a ramp, not a traffic light.
 */
export function riskBand(score: number): { key: string; color: string } {
  if (score < 25) return { key: 'cautious', color: 'var(--c-cash)' };
  if (score < 50) return { key: 'balanced', color: 'var(--c-bonds)' };
  if (score < 75) return { key: 'dynamic', color: 'var(--c-equities)' };
  return { key: 'aggressive', color: 'var(--c-crypto)' };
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

/**
 * The three standings of an emergency fund, as ink tokens: `InsightsGrid` writes the word
 * in this colour, and a chart hue does not hold text.
 */
export const STATUS_COLOR: Record<EmergencyFundStatus, string> = {
  good: 'var(--positive)',
  ok: 'var(--gold)',
  low: 'var(--negative)',
};

export interface DerivedProfile {
  age: number | null;
  /** The situation's own figure, shown by the cushion form beside the field overriding it. */
  derivedMonths: number;
  targetMonths: number;
  /** True when `targetMonths` is the reader's own figure rather than the derived one. */
  targetIsCustom: boolean;
  /**
   * What a month costs, for the cushion form to open on: stated fixed expenses plus loan
   * payments, else what was really spent.
   */
  monthlyNeed: number;
  debtRatio: number | null;
  complete: boolean;
}

/** Just enough of `t` to build the sentence below, so this file stays out of i18n. */
type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * Why the target came out at this many months, in one sentence: the factors while it is
 * derived, whose figure it is once the reader set it. Shared by the tile and the cushion
 * form; a caller labelling the derived figure passes `targetIsCustom: false`.
 */
export function targetWhy(
  t: Translate,
  sit: Situation,
  d: Pick<DerivedProfile, 'age' | 'targetIsCustom'>,
): string {
  if (d.targetIsCustom) return t('emergencyFund.whyCustom');
  // A status nobody stated is named as missing, never quoted back as 'autre'.
  const reasons = [sit.pro ? t(`situation.pro.${sit.pro}`) : t('emergencyFund.whyNoPro')];
  if (sit.owner) reasons.push(t('emergencyFund.whyOwner'));
  if ((sit.dependents ?? 0) > 0)
    reasons.push(t('emergencyFund.whyDependents', { count: sit.dependents }));
  if (d.age !== null && d.age >= AGE_BUMP_FROM)
    reasons.push(t('emergencyFund.whyAge', { age: AGE_BUMP_FROM }));
  return t('emergencyFund.whyIntro') + reasons.join(', ');
}

export function deriveProfile(data: ProfileData, sit: Situation): DerivedProfile {
  const age = ageFrom(sit.birthDate);

  // Unknown or unstated lands on 'autre', not a literal second copy of it.
  let target = TARGET_BASE[sit.pro ?? 'autre'] ?? TARGET_BASE.autre!;
  if (sit.owner) target += 1;
  target += Math.min(sit.dependents ?? 0, 3) * 0.5;
  if (age !== null && age >= AGE_BUMP_FROM) target += 1;
  // A stated figure replaces the derived one outright; everything downstream reads
  // `targetMonths`.
  const override = sit.targetMonthsOverride;
  const targetIsCustom = typeof override === 'number' && override > 0;
  const derivedMonths = Math.round(target);
  const targetMonths = targetIsCustom ? Math.round(override) : derivedMonths;

  const fixed = sit.fixedExpenses ?? 0;
  const monthlyNeed = fixed > 0 ? fixed + data.loanMonthly : data.monthlyExpenses;

  const salary = sit.salary ?? 0;
  const debtRatio = salary > 0 && data.loanMonthly > 0 ? (data.loanMonthly / salary) * 100 : null;

  const complete = Boolean(sit.birthDate && sit.salary && sit.fixedExpenses);

  return {
    age,
    derivedMonths,
    targetMonths,
    targetIsCustom,
    monthlyNeed,
    debtRatio,
    complete,
  };
}

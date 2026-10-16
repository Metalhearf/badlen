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
  /**
   * Months of expenses to hold, when the reader would rather say than be told. Unset means
   * the figure is derived below from profession, ownership, dependents and age.
   *
   * Not part of the questionnaire the Profile tab saves: it is the safety cushion's
   * `monthsCovered`, so the reader has one field for it and the two screens that show a
   * target read the same number.
   */
  targetMonthsOverride?: number;
}

/**
 * What `GET /profile` answers. It carries no months of cover and no liquid total to divide
 * into one: that figure has a single home, `cushionCoverage` in lib/goals, or two screens
 * end up stating two different figures.
 */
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
 * contract is the floor, the point the course calls covered rather than exposed; the
 * adjustments below only move a reader up from there. Every line is a chosen value, so
 * shifting the scale as a whole is never the right way to move one of them.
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
 * The age from which the target gains a month, and the age `targetWhy` names for it. A
 * chosen figure, not an external rule.
 *
 * A constant rather than a literal because two places read it for opposite purposes,
 * `deriveProfile` produces the month, `targetWhy` explains it, so a threshold moved in
 * one and not the other leaves the tile crediting an age that adds nothing.
 * `emergencyFund.whyAge` interpolates the same figure for the reader.
 */
export const AGE_BUMP_FROM = 55;

/**
 * Which band a score falls in, and the colour that says so.
 *
 * The four colours are the asset-class ramp, in the order `RISK_WEIGHT` ranks those
 * classes, so the colour of a band is the colour of the holding that puts a reader in it
 * and the legend under this tile agrees with the band above it.
 *
 * Not `--positive` and `--negative` for two of them: that paints one band as good and
 * another as bad, which is a verdict this product does not have, the right band is the
 * one matching the reader's horizon and the fall they can sit through. Colour is the last
 * part of a tile a reader reads as an opinion and the first they take one from, so a
 * measure gets a ramp and not a traffic light.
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
 * The three standings of an emergency fund, as tokens. `InsightsGrid` writes the
 * standing's word in this colour, so all three have to be ink: a chart hue is not tuned to
 * hold text, and `--gold` is the token this app keeps for the middle of a three-band
 * verdict.
 */
export const STATUS_COLOR: Record<EmergencyFundStatus, string> = {
  good: 'var(--positive)',
  ok: 'var(--gold)',
  low: 'var(--negative)',
};

export interface DerivedProfile {
  age: number | null;
  /**
   * What the situation alone comes to, before the reader's own figure replaces it. Exposed
   * because the cushion form shows it beside the field that overrides it, so that a second
   * copy of the scale never has to exist to answer "what would you have suggested?".
   */
  derivedMonths: number;
  targetMonths: number;
  /** True when `targetMonths` is the reader's own figure rather than the derived one. */
  targetIsCustom: boolean;
  /**
   * What a month of living costs, for the cushion form to open on. A target and not a
   * measurement: the reader's stated fixed expenses plus their loan payments, falling back
   * to what they really spent.
   */
  monthlyNeed: number;
  debtRatio: number | null;
  complete: boolean;
}

/** Just enough of `t` to build the sentence below, so this file stays out of i18n. */
type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * Why the target came out at this many months, in one sentence.
 *
 * Listing profession, ownership, dependents and age only explains the figure while the
 * figure is derived from them, so once the reader has set it themselves it says whose
 * number it is and where to change it instead of reciting reasons that became false.
 *
 * Here rather than in the tile that first needed it, because the cushion form names the
 * same figure beside the field that overrides it. Keys come from the `profile` namespace.
 *
 * A caller labelling the derived figure itself passes `targetIsCustom: false`: the factors
 * are exactly what produced the number it is labelling.
 */
export function targetWhy(
  t: Translate,
  sit: Situation,
  d: Pick<DerivedProfile, 'age' | 'targetIsCustom'>,
): string {
  if (d.targetIsCustom) return t('emergencyFund.whyCustom');
  // A status nobody stated is named as missing and never as 'autre': quoting a situation
  // back at a reader who never gave one is the whole defect this guard exists for.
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

  // An unrecognised profession, and a reader who stated none, land on 'autre' rather than
  // on a number written here: a literal would be a second copy of that baseline, and the
  // two would move apart the first time the scale is shifted. `targetWhy` says which of
  // the two it was, so the figure is never explained by a status nobody gave.
  let target = TARGET_BASE[sit.pro ?? 'autre'] ?? TARGET_BASE.autre!;
  if (sit.owner) target += 1;
  target += Math.min(sit.dependents ?? 0, 3) * 0.5;
  if (age !== null && age >= AGE_BUMP_FROM) target += 1;
  // A stated figure replaces the derived one outright rather than nudging it: the
  // point of saying "six months" is to get six months. Everything downstream (the
  // status bands, the covered ratio, the advice) reads `targetMonths` and so follows
  // without knowing which of the two it is. `targetIsCustom` exists only so the tile
  // can stop explaining the number by factors that no longer produce it.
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

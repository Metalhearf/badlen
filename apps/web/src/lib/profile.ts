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
   *
   * Not part of the questionnaire the Profile tab saves: it is the safety cushion's
   * `monthsCovered`, which /objectifs states and `GET /profile` reads off that row. So
   * the reader has one field for it, on the page where the cushion lives, and the two
   * screens that show a target read the same number.
   */
  targetMonthsOverride?: number;
}

/**
 * What `GET /profile` answers.
 *
 * It carries no months of cover, and no liquid total to divide into one. That figure has
 * a single home, `cushionCoverage` in lib/goals, which reads the account the reader
 * linked to their cushion. An endpoint answering it as well, from every liquid account
 * instead, is how the Synthèse tile and /objectifs come to state two different figures.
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
 * Baseline emergency-fund target (months) by employment stability.
 *
 * Three months on a permanent contract is the floor: three is the point the course calls
 * covered rather than exposed, which is where the steadiest situation should begin. The
 * adjustments below move a reader up from here; nothing moves them under three.
 *
 * A fixed-term contract and an assignment sit at six, which is the figure French
 * financial advice states for them. Every line here is a chosen value, so shifting the
 * scale as a whole is never the right way to move one of them.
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
 * The age from which the target gains a month, and the age `targetWhy` names for it.
 *
 * A chosen figure, not an external rule: it stands for the point where finding
 * comparable work again takes visibly longer, so a reserve has to last longer too. What
 * makes it a constant rather than a literal is that two places read it, and they read it
 * for opposite purposes -- `deriveProfile` produces the month, `targetWhy` explains it --
 * so a threshold moved in one and not the other leaves the tile crediting an age that no
 * longer adds anything. That is the exact failure `targetWhy`'s own docblock says the
 * list of reasons was moved here to avoid; the threshold had stayed behind in two copies.
 *
 * `emergencyFund.whyAge` names the same figure to the reader and is interpolated from
 * here, so the sentence cannot be left behind either.
 */
export const AGE_BUMP_FROM = 55;

/**
 * Which band a score falls in, and the colour that says so.
 *
 * The four colours are the asset-class ramp, in the order `RISK_WEIGHT` on the API side
 * ranks those classes: cash at weight 0, bonds at 0.25, equities at 0.85, crypto at 1.
 * So the colour of a band is the colour of the holding that puts a reader in it, and
 * the legend under this tile, which paints the same classes from `ASSET_CLASS_COLOR`,
 * agrees with the band above it rather than running on a second scale.
 *
 * Not `--positive` and `--negative` for two of them: that paints Équilibré as good and
 * Offensif as bad, which is a verdict this product does not have. The right band is the
 * one matching the reader's horizon and the fall they can sit through, which is what
 * `risk.info` says in full. It would also contradict the tile's own words, which call
 * the figure an exposure computed from an allocation, and `settings:about.disclaimer`,
 * which says nothing here is investment advice. Colour is the last part of a tile a
 * reader reads as an opinion and the first they take one from, so a measure gets a ramp
 * and not a traffic light.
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

export type EmergencyFundStatus = 'low' | 'ok' | 'good';
/**
 * The three standings of an emergency fund, as tokens.
 *
 * `InsightsGrid` writes the standing's word in this colour, so all three have to be ink.
 * The middle one cannot be a chart hue such as `--c-cash`, which no palette tunes to hold
 * text; `--gold` is the token this app keeps for the middle of a three-band verdict, and
 * it clears 4.5:1 on the twenty-four palettes.
 */
export const STATUS_COLOR: Record<EmergencyFundStatus, string> = {
  good: 'var(--positive)',
  ok: 'var(--gold)',
  low: 'var(--negative)',
};

/**
 * Where a cushion stands against its target.
 *
 * A function of the two figures and nothing else, so it can be applied to the months the
 * cushion really covers. Computing it inside `deriveProfile` instead, from a liquid total
 * the reader never designated, makes the verdict about money the cushion does not hold.
 */
export function emergencyFundStatus(covered: number, targetMonths: number): EmergencyFundStatus {
  if (covered >= targetMonths) return 'good';
  return covered >= targetMonths * 0.6 ? 'ok' : 'low';
}

export interface DerivedProfile {
  age: number | null;
  /**
   * What the situation alone comes to, before the reader's own figure replaces it.
   *
   * Exposed rather than kept local because the cushion form shows it beside the field
   * that overrides it, as an estimate the reader is free to ignore: it is the same
   * arithmetic `targetMonths` already runs, named so that a second copy of the scale
   * never has to exist to answer "what would you have suggested?".
   */
  derivedMonths: number;
  targetMonths: number;
  /** True when `targetMonths` is the reader's own figure rather than the derived one. */
  targetIsCustom: boolean;
  /**
   * What a month of living costs, for the cushion form to open on.
   *
   * A target and not a measurement: it is the reader's stated fixed expenses plus their
   * loan payments, falling back to what they really spent. Nothing divides money by it
   * any more, because the months of cover are the cushion's own two figures.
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
 * Listing profession, ownership, dependents and age only explains the figure while
 * the figure is derived from them: once the reader has set it themselves those
 * factors no longer produce it, so it says whose number it is and where to change
 * it instead of reciting reasons that became false.
 *
 * It lives here rather than in the tile that first needed it because the cushion form
 * names the same figure beside the field that overrides it, and two copies of this list
 * would drift apart the first time the formula above gained a factor. Keys come from
 * the `profile` namespace.
 *
 * A caller labelling the derived figure itself, rather than whichever figure won, passes
 * `targetIsCustom: false`: the factors are exactly what produced the number it is
 * labelling, so they explain it whether or not the reader has stated one of their own.
 * That is what the cushion form does, and it is why the tile still goes quiet.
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
  if (d.age !== null && d.age >= AGE_BUMP_FROM)
    reasons.push(t('emergencyFund.whyAge', { age: AGE_BUMP_FROM }));
  return t('emergencyFund.whyIntro') + reasons.join(', ');
}

export function deriveProfile(data: ProfileData, sit: Situation): DerivedProfile {
  const age = ageFrom(sit.birthDate);

  // An unrecognised profession lands on 'autre' rather than on a number written here: a
  // literal would be a second copy of that baseline, and the two would move apart the
  // first time the scale is shifted.
  let target = TARGET_BASE[sit.pro ?? 'autre'] ?? TARGET_BASE.autre!;
  if (sit.owner) target += 1;
  target += Math.min(sit.dependents ?? 0, 3) * 0.5;
  if (age !== null && age >= AGE_BUMP_FROM) target += 1;
  // A stated figure replaces the derived one outright rather than nudging it: the
  // point of saying "six months" is to get six months. Everything downstream — the
  // status bands, the covered ratio, the advice — reads `targetMonths` and so follows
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

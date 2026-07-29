/** Investor-profile types + derived computations, shared by the Reglages Profil
 * tab and the Synthese summary so the numbers stay identical. */

export interface Situation {
  birthDate?: string;
  pro?: string;
  owner?: boolean;
  dependents?: number;
  salary?: number;
  fixedExpenses?: number;
  taxRate?: number;
}

export interface ProfileData {
  risk: { score: number; byClass: { assetClass: string; pct: number }[] };
  cash: number;
  monthlyExpenses: number;
  monthsCovered: number | null;
  loanMonthly: number;
  situation: Situation | null;
}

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
  if (score < 25) return { key: 'prudent', color: 'var(--c-cash)' };
  if (score < 50) return { key: 'equilibre', color: 'var(--positive)' };
  if (score < 75) return { key: 'dynamique', color: 'var(--c-bonds)' };
  return { key: 'offensif', color: 'var(--negative)' };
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

export type MatelasStatus = 'low' | 'ok' | 'good';
export const STATUS_COLOR: Record<MatelasStatus, string> = {
  good: 'var(--positive)',
  ok: 'var(--c-cash)',
  low: 'var(--negative)',
};

export interface DerivedProfile {
  age: number | null;
  targetMonths: number;
  monthlyNeed: number;
  covered: number | null;
  matelasStatus: MatelasStatus | null;
  debtRatio: number | null;
  complete: boolean;
}

export function deriveProfile(data: ProfileData, sit: Situation): DerivedProfile {
  const age = ageFrom(sit.birthDate);

  let target = TARGET_BASE[sit.pro ?? 'autre'] ?? 5;
  if (sit.owner) target += 1;
  target += Math.min(sit.dependents ?? 0, 3) * 0.5;
  if (age !== null && age >= 55) target += 1;
  const targetMonths = Math.round(target);

  const fixed = sit.fixedExpenses ?? 0;
  const monthlyNeed = fixed > 0 ? fixed + data.loanMonthly : data.monthlyExpenses;
  const covered =
    fixed > 0 ? (monthlyNeed > 0 ? data.cash / monthlyNeed : null) : data.monthsCovered;
  const matelasStatus: MatelasStatus | null =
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

  return { age, targetMonths, monthlyNeed, covered, matelasStatus, debtRatio, complete };
}

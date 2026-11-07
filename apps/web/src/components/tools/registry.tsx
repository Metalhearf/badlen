import { type ComponentType, type ReactNode } from 'react';
import { retryingLazy } from '../../lib/preloadRecovery';
import {
  IconDice,
  IconPercent,
  IconBarChart,
  IconLandmark,
  IconCalculator,
  IconPayslip,
  IconScale,
  IconTimer,
  IconTrendDown,
  IconTrophy,
  IconHome,
} from '../icons';

// Lazy: this list is in the eager graph for its metadata, and the calculators carry recharts.
const CompoundInterest = retryingLazy(() =>
  import('./CompoundInterest').then((m) => ({ default: m.CompoundInterest })),
);
const WealthSim = retryingLazy(() => import('./WealthSim').then((m) => ({ default: m.WealthSim })));
const MortgageLoan = retryingLazy(() =>
  import('./MortgageLoan').then((m) => ({ default: m.MortgageLoan })),
);
const BorrowingCapacity = retryingLazy(() =>
  import('./BorrowingCapacity').then((m) => ({ default: m.BorrowingCapacity })),
);
const BudgetSankey = retryingLazy(() =>
  import('./BudgetSankey').then((m) => ({ default: m.BudgetSankey })),
);
const RuleOf72 = retryingLazy(() => import('./RuleOf72').then((m) => ({ default: m.RuleOf72 })));
const Inflation = retryingLazy(() => import('./Inflation').then((m) => ({ default: m.Inflation })));
const SavingsGoal = retryingLazy(() =>
  import('./SavingsGoal').then((m) => ({ default: m.SavingsGoal })),
);
const MonteCarlo = retryingLazy(() =>
  import('./MonteCarlo').then((m) => ({ default: m.MonteCarlo })),
);
const NetSalary = retryingLazy(() => import('./NetSalary').then((m) => ({ default: m.NetSalary })));
const SalaryInflation = retryingLazy(() =>
  import('./SalaryInflation').then((m) => ({ default: m.SalaryInflation })),
);

/** The question a reader arrives with, not what the calculators share in code. */
export type ToolFamily = 'grow' | 'income' | 'borrow';

/**
 * The rail's headings, in order. A label must fit one line of the 175px rail column.
 * `registry.test.ts` holds every family to a tool and `TOOLS` to this order.
 */
export const TOOL_FAMILIES: { key: ToolFamily; labelKey: string }[] = [
  { key: 'grow', labelKey: 'registry.family.grow' },
  { key: 'income', labelKey: 'registry.family.income' },
  { key: 'borrow', labelKey: 'registry.family.borrow' },
];

export interface ToolDef {
  slug: string;
  labelKey: string;
  titleKey: string;
  descKey: string;
  /** Which of `TOOL_FAMILIES` the rail files this calculator under. */
  family: ToolFamily;
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  /** Suspends on first call: render it inside a `Suspense` boundary. */
  render: () => ReactNode;
}

/** Published addresses that now point at another calculator. */
export const TOOL_ALIASES: Record<string, string> = {
  'pret-immobilier': 'mensualite-pret',
};

// Slugs are the user-visible /outils/:slug URL: they stay French on purpose,
// bookmarked and linked from the course. Do not "fix" one to match its component.
export const TOOLS: ToolDef[] = [
  // By everyday usefulness within a family; the very first is where bare /outils lands.
  {
    slug: 'simulateur-patrimoine',
    labelKey: 'registry.sim.label',
    titleKey: 'registry.sim.title',
    descKey: 'registry.sim.desc',
    family: 'grow',
    icon: IconBarChart,
    render: () => <WealthSim />,
  },
  {
    slug: 'interets-composes',
    labelKey: 'registry.compound.label',
    titleKey: 'registry.compound.title',
    descKey: 'registry.compound.desc',
    family: 'grow',
    icon: IconPercent,
    render: () => <CompoundInterest />,
  },
  {
    slug: 'objectif-epargne',
    labelKey: 'registry.savings.label',
    titleKey: 'registry.savings.title',
    descKey: 'registry.savings.desc',
    family: 'grow',
    icon: IconTrophy,
    render: () => <SavingsGoal />,
  },
  {
    slug: 'monte-carlo',
    labelKey: 'registry.monteCarlo.label',
    titleKey: 'registry.monteCarlo.title',
    descKey: 'registry.monteCarlo.desc',
    family: 'grow',
    icon: IconDice,
    render: () => <MonteCarlo />,
  },
  {
    slug: 'regle-72',
    labelKey: 'registry.rule72.label',
    titleKey: 'registry.rule72.title',
    descKey: 'registry.rule72.desc',
    family: 'grow',
    icon: IconTimer,
    render: () => <RuleOf72 />,
  },
  {
    slug: 'budget-mensuel',
    labelKey: 'registry.budget.label',
    titleKey: 'registry.budget.title',
    descKey: 'registry.budget.desc',
    family: 'income',
    icon: IconCalculator,
    render: () => <BudgetSankey />,
  },
  {
    slug: 'salaire-brut-net',
    labelKey: 'registry.netSalary.label',
    titleKey: 'registry.netSalary.title',
    descKey: 'registry.netSalary.desc',
    family: 'income',
    icon: IconPayslip,
    render: () => <NetSalary />,
  },
  {
    slug: 'salaire-et-inflation',
    labelKey: 'registry.salaryInflation.label',
    titleKey: 'registry.salaryInflation.title',
    descKey: 'registry.salaryInflation.desc',
    family: 'income',
    icon: IconScale,
    render: () => <SalaryInflation />,
  },
  {
    slug: 'erosion-monetaire',
    labelKey: 'registry.inflation.label',
    titleKey: 'registry.inflation.title',
    descKey: 'registry.inflation.desc',
    family: 'income',
    icon: IconTrendDown,
    render: () => <Inflation />,
  },
  {
    slug: 'mensualite-pret',
    labelKey: 'registry.mortgage.label',
    titleKey: 'registry.mortgage.title',
    descKey: 'registry.mortgage.desc',
    family: 'borrow',
    icon: IconLandmark,
    render: () => <MortgageLoan />,
  },
  {
    slug: 'capacite-emprunt',
    labelKey: 'registry.borrowing.label',
    titleKey: 'registry.borrowing.title',
    descKey: 'registry.borrowing.desc',
    family: 'borrow',
    icon: IconHome,
    render: () => <BorrowingCapacity />,
  },
];

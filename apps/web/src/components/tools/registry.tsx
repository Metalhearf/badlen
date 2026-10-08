import { lazy, type ComponentType, type ReactNode } from 'react';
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
} from '../icons';

// The simulators are loaded on demand, not with the registry. This list is
// imported for its metadata alone by `App` (the /outils redirect needs the first
// slug) and by the Learn bridges (slug, label and icon of a linked tool), both of
// which are in the eagerly loaded graph. A static import here would therefore put
// every calculator, and with them recharts, in the first payload of every page,
// the sign-in screen included. `lazy` keeps the metadata eager and defers the
// component to the moment `Tools` actually renders it.
const CompoundInterest = lazy(() =>
  import('./CompoundInterest').then((m) => ({ default: m.CompoundInterest })),
);
const WealthSim = lazy(() => import('./WealthSim').then((m) => ({ default: m.WealthSim })));
const PropertyFinance = lazy(() =>
  import('./PropertyFinance').then((m) => ({ default: m.PropertyFinance })),
);
const BudgetSankey = lazy(() =>
  import('./BudgetSankey').then((m) => ({ default: m.BudgetSankey })),
);
const RuleOf72 = lazy(() => import('./RuleOf72').then((m) => ({ default: m.RuleOf72 })));
const Inflation = lazy(() => import('./Inflation').then((m) => ({ default: m.Inflation })));
const SavingsGoal = lazy(() => import('./SavingsGoal').then((m) => ({ default: m.SavingsGoal })));
const MonteCarlo = lazy(() => import('./MonteCarlo').then((m) => ({ default: m.MonteCarlo })));
const NetSalary = lazy(() => import('./NetSalary').then((m) => ({ default: m.NetSalary })));
const SalaryInflation = lazy(() =>
  import('./SalaryInflation').then((m) => ({ default: m.SalaryInflation })),
);

export interface ToolDef {
  slug: string;
  labelKey: string;
  titleKey: string;
  descKey: string;
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  /** Suspends on first call: render it inside a `Suspense` boundary. */
  render: () => ReactNode;
}

// Slugs are the user-visible /outils/:slug URL: they stay French on purpose,
// bookmarked and linked from the course. Do not "fix" one to match its component.
export const TOOLS: ToolDef[] = [
  // Ordered by everyday usefulness: the long-horizon and goal calculators first,
  // the rule-of-thumb (rule of 72) last.
  {
    slug: 'simulateur-patrimoine',
    labelKey: 'registry.sim.label',
    titleKey: 'registry.sim.title',
    descKey: 'registry.sim.desc',
    icon: IconBarChart,
    render: () => <WealthSim />,
  },
  {
    slug: 'interets-composes',
    labelKey: 'registry.compound.label',
    titleKey: 'registry.compound.title',
    descKey: 'registry.compound.desc',
    icon: IconPercent,
    render: () => <CompoundInterest />,
  },
  {
    slug: 'objectif-epargne',
    labelKey: 'registry.savings.label',
    titleKey: 'registry.savings.title',
    descKey: 'registry.savings.desc',
    icon: IconTrophy,
    render: () => <SavingsGoal />,
  },
  // Straight after the two that project a capital forward, because it is what they
  // leave out: they compound one average, this one draws thousands of markets around it.
  {
    slug: 'monte-carlo',
    labelKey: 'registry.monteCarlo.label',
    titleKey: 'registry.monteCarlo.title',
    descKey: 'registry.monteCarlo.desc',
    icon: IconDice,
    render: () => <MonteCarlo />,
  },
  {
    slug: 'pret-immobilier',
    labelKey: 'registry.mortgage.label',
    titleKey: 'registry.mortgage.title',
    descKey: 'registry.mortgage.desc',
    icon: IconLandmark,
    render: () => <PropertyFinance />,
  },
  {
    slug: 'budget-mensuel',
    labelKey: 'registry.budget.label',
    titleKey: 'registry.budget.title',
    descKey: 'registry.budget.desc',
    icon: IconCalculator,
    render: () => <BudgetSankey />,
  },
  // The two salary tools, after the budget and before monetary erosion: both are about
  // the income a budget starts from rather than about a capital. Gross to net first,
  // because it answers what the salary is before the other asks what it still buys.
  {
    slug: 'salaire-brut-net',
    labelKey: 'registry.netSalary.label',
    titleKey: 'registry.netSalary.title',
    descKey: 'registry.netSalary.desc',
    icon: IconPayslip,
    render: () => <NetSalary />,
  },
  {
    slug: 'salaire-et-inflation',
    labelKey: 'registry.salaryInflation.label',
    titleKey: 'registry.salaryInflation.title',
    descKey: 'registry.salaryInflation.desc',
    icon: IconScale,
    render: () => <SalaryInflation />,
  },
  {
    slug: 'erosion-monetaire',
    labelKey: 'registry.inflation.label',
    titleKey: 'registry.inflation.title',
    descKey: 'registry.inflation.desc',
    icon: IconTrendDown,
    render: () => <Inflation />,
  },
  {
    slug: 'regle-72',
    labelKey: 'registry.rule72.label',
    titleKey: 'registry.rule72.title',
    descKey: 'registry.rule72.desc',
    icon: IconTimer,
    render: () => <RuleOf72 />,
  },
];

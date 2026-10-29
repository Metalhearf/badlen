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

// The simulators are loaded on demand, not with the registry. This list is
// imported for its metadata alone by `App` (the /outils redirect needs the first
// slug) and by the Learn bridges (slug, label and icon of a linked tool), both of
// which are in the eagerly loaded graph. A static import here would therefore put
// every calculator, and with them recharts, in the first payload of every page,
// the sign-in screen included. `lazy` keeps the metadata eager and defers the
// component to the moment `Tools` actually renders it.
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

/**
 * The three questions a reader arrives with, which is what the rail groups by.
 *
 * Not what the calculators share in code: `Monte-Carlo` and `Patrimoine futur` run the
 * same projection and sit together, but `Érosion monétaire` and `Salaire et inflation`
 * share no line of arithmetic and belong side by side all the same, because both answer
 * "what does my money still buy". The families are read off the question, never off the
 * module graph.
 */
export type ToolFamily = 'grow' | 'income' | 'borrow';

/**
 * The families in the order the rail draws them, each with the key that names it.
 *
 * Declared here rather than derived from `TOOLS`, so the order of the headings is a
 * decision in one place and not a side effect of where a calculator was inserted.
 * `registry.test.ts` holds the two together: every family named here carries at least
 * one tool, and `TOOLS` is sorted by this order.
 *
 * A family's name is a label and has one line to say itself in. The rail is `sm:w-52`
 * from `sm` up and no wider at any window (`RAIL_LAYOUTS` in `ui.tsx`), so the heading
 * has 175px of text column at every width the app is drawn at - about 23 characters of
 * the uppercase it is set in. Longer than that and the name wraps onto a second line,
 * which is why these read as three short labels and not as three sentences.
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

/**
 * Addresses that used to be a calculator and now point at one.
 *
 * `/outils/pret-immobilier` was one entry holding both halves of the property question
 * behind a mode chip, and the chip is gone: each half is its own calculator, its own
 * address and its own line in the rail. The old address stays answerable because it is
 * published - bookmarked, and written into the documentation site - and because the
 * fallback it would otherwise take lands on the first calculator of the hub, which is
 * the wealth simulator and has nothing to do with a loan.
 *
 * It redirects to the instalment, which is the half the old page opened on.
 */
export const TOOL_ALIASES: Record<string, string> = {
  'pret-immobilier': 'mensualite-pret',
};

// Slugs are the user-visible /outils/:slug URL: they stay French on purpose,
// bookmarked and linked from the course. Do not "fix" one to match its component.
export const TOOLS: ToolDef[] = [
  // Within a family, the order is the one the rail had when it was a flat list: by
  // everyday usefulness, the long-horizon and goal calculators first, the rule of
  // thumb last. Across families, `TOOL_FAMILIES` above decides.
  //
  // The first entry of the first family is where /outils lands a reader who typed the
  // bare address (`App.tsx`), so it stays the one a newcomer should meet first.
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
  // Straight after the two that project a capital forward, because it is what they
  // leave out: they compound one average, this one draws thousands of markets around it.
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
  // Gross to net before salary against inflation, because it answers what the salary is
  // before the other asks what it still buys; monetary erosion closes the family, asking
  // the same question of any sum rather than of a salary.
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
  // The two halves of the property question, which were one entry and a mode chip until
  // the chip hid the second half from the rail: a reader scanning the list of
  // calculators could not see that borrowing capacity was among them. The instalment
  // first, because it is the half the old entry opened on.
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

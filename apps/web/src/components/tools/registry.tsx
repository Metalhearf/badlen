import type { ComponentType, ReactNode } from 'react';
import { CompoundInterest } from './CompoundInterest';
import { PatrimoineSim } from './PatrimoineSim';
import { MortgageLoan } from './MortgageLoan';
import { BorrowingCapacity } from './BorrowingCapacity';
import { BudgetSankey } from './BudgetSankey';
import { RuleOf72 } from './RuleOf72';
import { Inflation } from './Inflation';
import { SavingsGoal } from './SavingsGoal';
import {
  IconPercent,
  IconLineChart,
  IconHome,
  IconWallet,
  IconCalculator,
  IconTimer,
  IconTrendDown,
  IconTarget,
} from '../icons';

export interface ToolDef {
  slug: string;
  /**
   * Plain French label kept so the sidebar (AppLayout) can render tool names
   * without a hook. The Outils page translates `labelKey`/`titleKey`/`descKey`.
   */
  label: string;
  labelKey: string;
  titleKey: string;
  descKey: string;
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
  render: () => ReactNode;
}

export const TOOLS: ToolDef[] = [
  {
    slug: 'interets-composes',
    label: 'Intérêts composés',
    labelKey: 'registry.compound.label',
    titleKey: 'registry.compound.title',
    descKey: 'registry.compound.desc',
    icon: IconPercent,
    render: () => <CompoundInterest />,
  },
  {
    slug: 'simulateur-patrimoine',
    label: 'Simulateur de patrimoine',
    labelKey: 'registry.sim.label',
    titleKey: 'registry.sim.title',
    descKey: 'registry.sim.desc',
    icon: IconLineChart,
    render: () => <PatrimoineSim />,
  },
  {
    slug: 'pret-immobilier',
    label: 'Prêt immobilier',
    labelKey: 'registry.mortgage.label',
    titleKey: 'registry.mortgage.title',
    descKey: 'registry.mortgage.desc',
    icon: IconHome,
    render: () => <MortgageLoan />,
  },
  {
    slug: 'capacite-emprunt',
    label: "Capacité d'emprunt",
    labelKey: 'registry.capacity.label',
    titleKey: 'registry.capacity.title',
    descKey: 'registry.capacity.desc',
    icon: IconWallet,
    render: () => <BorrowingCapacity />,
  },
  {
    slug: 'budget-mensuel',
    label: 'Budget mensuel',
    labelKey: 'registry.budget.label',
    titleKey: 'registry.budget.title',
    descKey: 'registry.budget.desc',
    icon: IconCalculator,
    render: () => <BudgetSankey />,
  },
  {
    slug: 'regle-72',
    label: 'Règle des 72',
    labelKey: 'registry.rule72.label',
    titleKey: 'registry.rule72.title',
    descKey: 'registry.rule72.desc',
    icon: IconTimer,
    render: () => <RuleOf72 />,
  },
  {
    slug: 'erosion-monetaire',
    label: 'Érosion monétaire',
    labelKey: 'registry.inflation.label',
    titleKey: 'registry.inflation.title',
    descKey: 'registry.inflation.desc',
    icon: IconTrendDown,
    render: () => <Inflation />,
  },
  {
    slug: 'objectif-epargne',
    label: "Objectif d'épargne",
    labelKey: 'registry.savings.label',
    titleKey: 'registry.savings.title',
    descKey: 'registry.savings.desc',
    icon: IconTarget,
    render: () => <SavingsGoal />,
  },
];

import type { ComponentType, ReactNode } from 'react';
import { CompoundInterest } from './CompoundInterest';
import { WealthSim } from './WealthSim';
import { PropertyFinance } from './PropertyFinance';
import { BudgetSankey } from './BudgetSankey';
import { RuleOf72 } from './RuleOf72';
import { Inflation } from './Inflation';
import { SavingsGoal } from './SavingsGoal';
import {
  IconPercent,
  IconBarChart,
  IconLandmark,
  IconCalculator,
  IconTimer,
  IconTrendDown,
  IconTrophy,
} from '../icons';

export interface ToolDef {
  slug: string;
  labelKey: string;
  titleKey: string;
  descKey: string;
  icon: ComponentType<{ width?: number; height?: number; className?: string }>;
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

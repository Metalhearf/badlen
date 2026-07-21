import type { ReactNode } from 'react';
import { CompoundInterest } from './CompoundInterest';
import { PatrimoineSim } from './PatrimoineSim';
import { MortgageLoan } from './MortgageLoan';
import { BudgetSankey } from './BudgetSankey';
import { RuleOf72 } from './RuleOf72';
import { Inflation } from './Inflation';
import { SavingsGoal } from './SavingsGoal';

export interface ToolDef {
  slug: string;
  label: string;
  title: string;
  desc: string;
  render: () => ReactNode;
}

export const TOOLS: ToolDef[] = [
  {
    slug: 'interets-composes',
    label: 'Intérêts composés',
    title: "Calculatrice d'intérêts composés",
    desc: 'Calculez simplement les intérêts composés que vous pouvez générer grâce à vos investissements.',
    render: () => <CompoundInterest />,
  },
  {
    slug: 'simulateur-patrimoine',
    label: 'Simulateur de patrimoine',
    title: 'Simulateur de patrimoine',
    desc: 'Voyez combien de revenu passif mensuel vous pouvez générer en fonction de votre patrimoine et de vos investissements.',
    render: () => <PatrimoineSim />,
  },
  {
    slug: 'pret-immobilier',
    label: 'Prêt immobilier',
    title: 'Calculateur de prêt immobilier',
    desc: 'Estimez vos mensualités et le coût total de votre crédit immobilier, assurance comprise.',
    render: () => <MortgageLoan />,
  },
  {
    slug: 'budget-mensuel',
    label: 'Budget mensuel',
    title: 'Calculateur de budget mensuel',
    desc: 'Renseignez vos revenus, investissements et dépenses pour visualiser votre budget et votre taux d’épargne.',
    render: () => <BudgetSankey />,
  },
  {
    slug: 'regle-72',
    label: 'Règle des 72',
    title: 'Règle des 72',
    desc: 'Estimez le temps nécessaire pour doubler votre capital à un taux donné.',
    render: () => <RuleOf72 />,
  },
  {
    slug: 'erosion-monetaire',
    label: 'Érosion monétaire',
    title: 'Érosion monétaire',
    desc: "Voyez ce que l'inflation retire à votre pouvoir d'achat au fil des années.",
    render: () => <Inflation />,
  },
  {
    slug: 'objectif-epargne',
    label: "Objectif d'épargne",
    title: "Objectif d'épargne",
    desc: "Trouvez l'épargne mensuelle nécessaire pour atteindre un objectif de capital.",
    render: () => <SavingsGoal />,
  },
];

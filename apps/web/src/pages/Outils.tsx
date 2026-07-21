import { useState } from 'react';
import { Chip } from '../components/ui';
import { CompoundInterest } from '../components/tools/CompoundInterest';
import { PatrimoineSim } from '../components/tools/PatrimoineSim';
import { MortgageLoan } from '../components/tools/MortgageLoan';
import { BudgetSankey } from '../components/tools/BudgetSankey';

const TOOLS = [
  {
    key: 'interets',
    tab: 'Intérêts composés',
    title: "Calculatrice d'intérêts composés",
    desc: 'Calculez simplement les intérêts composés que vous pouvez générer grâce à vos investissements.',
    render: () => <CompoundInterest />,
  },
  {
    key: 'patrimoine',
    tab: 'Simulateur de patrimoine',
    title: 'Simulateur de patrimoine',
    desc: 'Voyez combien de revenu passif mensuel vous pouvez générer en fonction de votre patrimoine et de vos investissements.',
    render: () => <PatrimoineSim />,
  },
  {
    key: 'pret',
    tab: 'Prêt immobilier',
    title: 'Calculateur de prêt immobilier',
    desc: 'Estimez vos mensualités et le coût total de votre crédit immobilier, assurance comprise.',
    render: () => <MortgageLoan />,
  },
  {
    key: 'budget',
    tab: 'Budget mensuel',
    title: 'Calculateur de budget mensuel',
    desc: 'Renseignez vos revenus, investissements et dépenses pour visualiser votre budget et votre taux d’épargne.',
    render: () => <BudgetSankey />,
  },
] as const;

export function Outils() {
  const [active, setActive] = useState<(typeof TOOLS)[number]['key']>('interets');
  const tool = TOOLS.find((t) => t.key === active)!;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="font-display text-3xl tracking-tight">Outils</h2>
        <p className="mt-1 text-sm text-ink-soft">Calculateurs financiers pour vos projections.</p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-full border border-line bg-surface p-1 self-start">
        {TOOLS.map((t) => (
          <Chip key={t.key} active={t.key === active} onClick={() => setActive(t.key)}>
            {t.tab}
          </Chip>
        ))}
      </div>

      <div>
        <h3 className="text-center font-display text-2xl tracking-tight">{tool.title}</h3>
        <p className="mx-auto mt-2 mb-6 max-w-xl text-center text-sm text-ink-soft">{tool.desc}</p>
        {tool.render()}
      </div>
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { usePersistentState } from '../../lib/usePersistentState';
import { Chip } from '../ui';
import { MortgageLoan } from './MortgageLoan';
import { BorrowingCapacity } from './BorrowingCapacity';

// Two sides of the same question: "what does a loan cost" (amortization) and
// "how much can I borrow" (capacity from income). A mode toggle switches between
// them so they live under one simulator entry.
export function PropertyFinance() {
  const { t } = useTranslation('tools');
  const [mode, setMode] = usePersistentState<'payment' | 'capacity'>(
    'badlen:outils:immo:mode',
    'payment',
  );
  return (
    <div className="flex flex-col gap-5">
      <div className="flex gap-1 self-start rounded-[var(--radius-sm)] border border-line bg-surface p-0.5">
        <Chip active={mode === 'payment'} onClick={() => setMode('payment')}>
          {t('property.modePayment')}
        </Chip>
        <Chip active={mode === 'capacity'} onClick={() => setMode('capacity')}>
          {t('property.modeCapacity')}
        </Chip>
      </div>
      {mode === 'payment' ? <MortgageLoan /> : <BorrowingCapacity />}
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { AccountsManager } from '../components/AccountsManager';

// The accounts screen, at /comptes. It used to be the first tab of a /patrimoine
// hub whose only content was that tab bar; the sidebar carries the choice now, so
// the page keeps the heading and drops the bar.
export function Accounts() {
  const { t } = useTranslation('wealth');
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl tracking-tight">{t('accounts.title')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('accounts.subtitle')}</p>
      </div>
      <AccountsManager />
    </div>
  );
}

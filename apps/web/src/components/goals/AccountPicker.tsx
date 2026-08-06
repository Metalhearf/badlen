import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { isCushionEligibleAccount, isGoalEligibleAccount } from '@badlen/shared';
import type { AccountRow } from '../../lib/accounts';
import type { Goal } from '../../lib/goals';
import { formatEur } from '../../lib/format';
import { MoneyText } from '../../lib/privacy';

/**
 * One account picker, two filters, because the difference between the cushion and a
 * goal is which accounts qualify and nothing else.
 *
 * The cushion takes only what meets both of its requirements, no risk to the capital
 * and money available immediately, and the list says so above itself rather than
 * silently offering a shorter list. A goal takes everything but a loan, a loan being a
 * debt whose balance subtracts.
 *
 * The other half of what this component exists for is the rule: an account funds one
 * goal at a time. An account already claimed elsewhere is shown, named with the goal
 * holding it, and ticking it moves it here. Hiding it would leave a reader hunting for
 * an account they can see on /comptes, and letting it be ticked in silence would move
 * their cushion's funding without a word.
 */
export function AccountPicker({
  filter,
  accounts,
  selected,
  onChange,
  otherGoals,
}: {
  filter: 'cushion' | 'project';
  accounts: AccountRow[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Every other goal of the reader, so a claimed account can be named. */
  otherGoals: Goal[];
}) {
  const { t } = useTranslation('goals');
  const eligible = filter === 'cushion' ? isCushionEligibleAccount : isGoalEligibleAccount;
  const offered = accounts.filter((a) => !a.archived && eligible(a.type));

  const holder = new Map<string, Goal>();
  for (const goal of otherGoals) {
    for (const id of goal.accountIds) holder.set(id, goal);
  }

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  if (offered.length === 0) {
    return (
      <p className="text-xs text-ink-faint">
        {t(filter === 'cushion' ? 'cushion.form.accountsNone' : 'goal.form.accountsNone')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {offered.map((a) => {
        const taken = holder.get(a.id);
        const checked = selected.includes(a.id);
        const label = a.institution
          ? t('picker.value', {
              name: a.name,
              institution: a.institution,
              amount: formatEur(a.valueEur),
            })
          : t('picker.valueNoInstitution', { name: a.name, amount: formatEur(a.valueEur) });
        return (
          <label
            key={a.id}
            className={clsx(
              'flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-sm)] border px-3 py-2 text-sm transition-colors',
              checked
                ? 'border-brand bg-brand-soft text-ink'
                : 'border-line text-ink-soft hover:border-line-strong hover:bg-surface-2',
            )}
          >
            <input
              type="checkbox"
              className="mt-0.5 accent-[var(--brand)]"
              checked={checked}
              onChange={() => toggle(a.id)}
            />
            <span className="min-w-0 flex-1">
              {/* Only the euro figure is masked in privacy mode: the account still has
                  to be recognisable, so `MoneyText` covers the amount inside the
                  sentence rather than the sentence. */}
              <span className="block break-words">
                <MoneyText>{label}</MoneyText>
              </span>
              {taken && !checked && (
                <span className="mt-0.5 block text-xs text-ink-faint">
                  {taken.kind === 'cushion'
                    ? t('rule.takenByCushion')
                    : t('rule.takenBy', { name: taken.name })}
                  {' · '}
                  <span className="text-brand">{t('rule.moveHere')}</span>
                </span>
              )}
            </span>
          </label>
        );
      })}
      <p className="mt-1 text-xs text-ink-faint">{t('rule.long')}</p>
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { isCushionEligibleAccount, isGoalEligibleAccount } from '@badlen/shared';
import type { AccountRow } from '../../lib/accounts';
import type { Goal } from '../../lib/goals';
import { formatEur } from '../../lib/format';
import { MoneyText, usePrivacyFormat } from '../../lib/privacy';
import { Select } from '../ui';

/**
 * One account picker, two filters and two modes, because the difference between the
 * cushion and a goal is which accounts qualify and how many of them may be named.
 *
 * The cushion takes only what meets both of its requirements, no risk to the capital
 * and money available immediately, and the list says so above itself rather than
 * silently offering a shorter list. A goal takes everything but a loan, a loan being a
 * debt whose balance subtracts.
 *
 * `mode` is the other half. A goal is funded by as many accounts as the reader names,
 * so it gets the ticked list. The cushion is funded by exactly one, so it gets a
 * dropdown: splitting a safety cushion across four accounts buys nothing, and a list of
 * boxes grows a dialog by one row per account where a closed dropdown costs one line
 * whatever the reader holds.
 *
 * The other half of what this component exists for is the rule: an account funds one
 * goal at a time. An account already claimed elsewhere is shown, named with the goal
 * holding it, and choosing it moves it here. Hiding it would leave a reader hunting for
 * an account they can see on /patrimoine, and letting it be taken in silence would move
 * their cushion's funding without a word.
 */
export function AccountPicker({
  filter,
  mode,
  accounts,
  selected,
  onChange,
  otherGoals,
}: {
  filter: 'cushion' | 'project';
  /** How many accounts may be named: one for the cushion, as many as wanted for a goal. */
  mode: 'single' | 'multiple';
  accounts: AccountRow[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Every other goal of the reader, so a claimed account can be named. */
  otherGoals: Goal[];
}) {
  const { t } = useTranslation('goals');
  const privacy = usePrivacyFormat();
  const eligible = filter === 'cushion' ? isCushionEligibleAccount : isGoalEligibleAccount;
  const offered = accounts.filter((a) => !a.archived && eligible(a.type));

  const holder = new Map<string, Goal>();
  for (const goal of otherGoals) {
    for (const id of goal.accountIds) holder.set(id, goal);
  }

  const describe = (a: AccountRow, amount: string) => {
    const said = { name: a.name, amount };
    return a.institution
      ? t('picker.value', { ...said, institution: a.institution })
      : t('picker.valueNoInstitution', said);
  };

  if (offered.length === 0) {
    return (
      <p className="text-xs text-ink-faint">
        {t(filter === 'cushion' ? 'cushion.form.accountsNone' : 'goal.form.accountsNone')}
      </p>
    );
  }

  if (mode === 'single') {
    // A dropdown draws its own options, so the euro figures inside them are strings
    // rather than nodes: `MoneyText` cannot reach in there, and `usePrivacyFormat`
    // masks the same amounts the same way before they are ever composed into a label.
    const current = selected[0] ?? '';
    // Only a project can be holding an account here: the page hands the cushion its
    // other goals, never itself, so a claimed account is always named by a goal.
    const claimedBy = (id: string) => {
      const claimed = holder.get(id);
      return claimed && claimed.kind !== 'cushion' ? claimed : undefined;
    };
    const taken = current ? claimedBy(current) : undefined;
    const options = [
      { value: '', label: t('picker.none') },
      ...offered.map((a) => {
        const label = describe(a, privacy.amount(formatEur(a.valueEur)));
        const claimed = claimedBy(a.id);
        return {
          value: a.id,
          label: claimed ? t('picker.takenSuffix', { account: label, name: claimed.name }) : label,
        };
      }),
    ];
    return (
      <>
        <Select
          fullWidth
          ariaLabel={t('cushion.form.accounts')}
          value={current}
          onChange={(id) => onChange(id ? [id] : [])}
          options={options}
        />
        {/* The rule, and what it is about to do. Short here rather than the full
            sentence the ticked list carries: the reader asked for a dialog that does
            not grow, and the consequence only needs spelling out once an account that
            belongs to something else is actually the one chosen. */}
        <p className="mt-1.5 text-xs text-ink-faint">
          {taken ? t('rule.movedFrom', { name: taken.name }) : t('rule.short')}
        </p>
      </>
    );
  }

  const toggle = (id: string) => {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {offered.map((a) => {
        const taken = holder.get(a.id);
        const checked = selected.includes(a.id);
        const label = describe(a, formatEur(a.valueEur));
        return (
          <label
            key={a.id}
            className={clsx(
              // The row is the target, not the box: the checkbox is 13px and the label
              // activates it from anywhere on itself. `py-2` around one line of text is
              // 38px, so the floor is asked of the row a finger actually lands on.
              'flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-sm)] border px-3 py-2 text-sm transition-colors pointer-coarse:min-h-11',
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

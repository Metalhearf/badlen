import type { TFunction } from 'i18next';
import type { AccountRow } from '../../lib/accounts';

/**
 * The accounts funding a goal, named and nothing more.
 *
 * Without their values on purpose: the line above already writes what they hold
 * together, and on the cushion, which the API holds to one account, the two figures were
 * the same number twice. The split between several accounts is in the goal's own form,
 * beside the boxes that decide it.
 */
export function accountNames(t: TFunction<'goals'>, accounts: AccountRow[]): string {
  return accounts
    .map((a) =>
      a.institution ? t('picker.named', { name: a.name, institution: a.institution }) : a.name,
    )
    .join(' · ');
}

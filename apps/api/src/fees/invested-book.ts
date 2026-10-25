import { ACCOUNT_TYPES, accountCategoryOf } from '@badlen/shared';
import { INVESTED_KINDS } from './projection';

/**
 * The one scope every sentence about what a portfolio has paid is stated over, so
 * `/frais` and `/conseils` cannot write two totals. Both halves are needed: the category
 * keeps a wallet out, the kind keeps a coin bought inside a securities account out.
 */
export function isInvestedAccount(type: string): boolean {
  return accountCategoryOf({ type }) === 'investissement';
}

/** One held line, by the account it sits on and by what it is. */
export function isInvestedLine(line: { accountType: string; kind: string }): boolean {
  return isInvestedAccount(line.accountType) && INVESTED_KINDS.includes(line.kind);
}

/** The same answer as a list, for a `where` that has to name the types. */
export const INVESTED_ACCOUNT_TYPES = ACCOUNT_TYPES.filter(isInvestedAccount);

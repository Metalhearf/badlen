import { ACCOUNT_TYPES, accountCategoryOf } from '@badlen/shared';
import { INVESTED_KINDS } from './projection';

/**
 * The one scope every sentence about what a portfolio has paid is stated over.
 *
 * `/frais` and `/conseils` write the same sentence, and they wrote two totals for weeks
 * because each had its own idea of what "le portefeuille investi" is: the fees page
 * counted every line's fees and divided them by the securities alone, so a wallet's
 * brokerage sat above a base its coins were absent from. The two answers here are what
 * both read now, and the performance screen already means the same thing by it.
 *
 * Both halves are needed, and each one alone leaves the same gap: the category keeps a
 * wallet out, the kind keeps a coin bought inside a securities account out, and a figure
 * counted above a base is right only when the two sides accept the same lines.
 */
export function isInvestedAccount(type: string): boolean {
  return accountCategoryOf({ type }) === 'investissement';
}

/** One held line, by the account it sits on and by what it is. */
export function isInvestedLine(line: { accountType: string; kind: string }): boolean {
  return isInvestedAccount(line.accountType) && INVESTED_KINDS.includes(line.kind);
}

/**
 * The same answer as a list, for a `where` that has to name the types rather than ask.
 * Derived and not written out, so a fourth securities type joins it with its category.
 */
export const INVESTED_ACCOUNT_TYPES = ACCOUNT_TYPES.filter(isInvestedAccount);

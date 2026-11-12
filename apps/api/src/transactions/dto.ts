import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import {
  SORT_ORDERS,
  TRANSACTION_DIRECTIONS,
  TRANSACTION_LABEL_MAX_LENGTH,
  TRANSACTION_SORTS,
  TRANSACTION_NOTE_MAX_LENGTH,
  TRANSACTION_SEARCH_MAX_LENGTH,
  TRANSACTION_TYPES,
  TRANSACTIONS_MAX_PAGE_SIZE,
  type SortOrder,
  type TransactionDirection,
  type TransactionSort,
  type TransactionType,
} from '@badlen/shared';
import { AMOUNT, DecimalString, POSITIVE_AMOUNT } from '../common/decimal-input';
import { says, saysLimit } from '../common/dto-message';
import { RealDay, StatableDay } from '../common/day-input';

/**
 * What filing one operation by hand would be worth on the rest of the account.
 *
 * The label travels rather than the operation's id, because the offer is read before
 * anything is saved: on a row being created there is no id yet, and on a row being
 * edited the label in the form may not be the label in the database.
 */
export class RuleSuggestionQueryDto {
  @IsString(says('transaction.labelNotText'))
  @MinLength(1, saysLimit('transaction.labelTooShort'))
  @MaxLength(TRANSACTION_LABEL_MAX_LENGTH, saysLimit('transaction.labelTooLong'))
  label!: string;

  /** The pattern as the reader has edited it, when they have. */
  @IsOptional()
  @IsString(says('rule.patternNotText'))
  @MaxLength(200, saysLimit('rule.patternTooLong'))
  pattern?: string;

  /** The operation being filed, kept out of the count of the others. */
  @IsOptional()
  @IsString(says('transaction.idNotText'))
  excludeId?: string;
}

/**
 * What `GET /transactions` accepts: where to read from, how much of it, and which
 * operations count as a match.
 *
 * `limit` is declared here rather than left to a default nobody could see, and it is
 * bounded: the answer stays a page. `after` is the row the caller already reached, so the
 * next page resumes behind it.
 *
 * `q` is the search, and it belongs on this route rather than in the caller for one
 * reason: the caller only ever holds a page. A browser filtering the 200 rows it has read
 * would answer "no such payment" about an operation sitting at row 3000, which is a worse
 * lie than a truncated list, because a search promises to have looked everywhere. Asked
 * here, it is applied to the same `where` the count runs on, so `total` says how many
 * operations match and paging walks the matches.
 */
export class ListTransactionsQueryDto {
  @IsOptional()
  @IsString(says('transaction.accountIdNotText'))
  accountId?: string;

  /**
   * Free text, matched against the bank's label and against the reader's own note.
   * Trimmed by the service, then folded to no case and no accents the same way the two
   * columns were when they were stored, so `cafe` finds `Café`. Blank, or a term that folds
   * away to nothing, means no search at all.
   */
  @IsOptional()
  @IsString(says('transaction.searchNotText'))
  @MaxLength(TRANSACTION_SEARCH_MAX_LENGTH, saysLimit('transaction.searchTooLong'))
  q?: string;

  /**
   * A category, and everything filed under it. Naming a parent brings back its
   * sub-categories too; see `TransactionsService.categoryFamily` for why that is the only
   * sane reading of a two-level taxonomy, and `transactions.filters.categoryHint` for
   * where the screen says so out loud.
   */
  @IsOptional()
  @IsString(says('transaction.categoryIdNotText'))
  categoryId?: string;

  /**
   * The operations nothing files, which is what a reader asks for in order to file them.
   * Its own flag rather than a sentinel value of `categoryId`, because "no category" is
   * not a category and an id-shaped hole would have to be spelled somewhere.
   */
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean(says('transaction.uncategorizedNotBoolean'))
  uncategorized?: boolean;

  /**
   * The spending the dashboard ring counts, in the slices it names: comma-separated
   * top-level category ids, `none` for the uncategorized one. See `TransactionsService.spent`.
   */
  @IsOptional()
  @IsString(says('transaction.categoryIdNotText'))
  spending?: string;

  /** Both ends of the period, inclusive, and either one alone is a half-open window. */
  @IsOptional()
  @RealDay('period.fromFormat')
  from?: string;

  @IsOptional()
  @RealDay('period.toFormat')
  to?: string;

  /** Money in or money out, read off the sign of the amount. */
  @IsOptional()
  @IsIn(TRANSACTION_DIRECTIONS, saysLimit('transaction.directionUnknown'))
  direction?: TransactionDirection;

  /** Newest first when absent; see `TransactionsService.page` for the ties. */
  @IsOptional()
  @IsIn(TRANSACTION_SORTS, saysLimit('transaction.sortUnknown'))
  sort?: TransactionSort;

  @IsOptional()
  @IsIn(SORT_ORDERS, saysLimit('transaction.orderUnknown'))
  order?: SortOrder;

  // Arrives as a string on the URL, so the conversion is declared rather than left to
  // implicit coercion, which the global pipe does not enable.
  @IsOptional()
  @Type(() => Number)
  @IsInt(says('transaction.limitNotInteger'))
  @Min(1, saysLimit('transaction.limitTooSmall'))
  @Max(TRANSACTIONS_MAX_PAGE_SIZE, saysLimit('transaction.limitTooLarge'))
  limit?: number;

  @IsOptional()
  @IsString(says('transaction.afterNotText'))
  after?: string;
}

/**
 * Amounts travel as decimal strings and land in a Decimal(38,2) column untouched, and
 * `@DecimalString` refuses a JSON number: a signed amount read through a float is a cent
 * waiting to be lost, and this is the surface a person types into. The shapes are the
 * ones every other write surface uses, `AMOUNT` being the signed one and
 * `POSITIVE_AMOUNT` the one fees and taxes carry, since they are amounts withheld.
 */

/** A transaction entered by hand, on one of the caller's own accounts. */
export class CreateTransactionDto {
  @IsString(says('transaction.accountIdNotText'))
  accountId!: string;

  @StatableDay('transaction.dateFormat')
  date!: string;

  @DecimalString(AMOUNT)
  amount!: string;

  @IsString(says('transaction.labelNotText'))
  @MinLength(1, saysLimit('transaction.labelTooShort'))
  @MaxLength(TRANSACTION_LABEL_MAX_LENGTH, saysLimit('transaction.labelTooLong'))
  label!: string;

  @IsOptional()
  @IsString(says('transaction.currencyNotText'))
  @MaxLength(3, saysLimit('transaction.currencyTooLong'))
  currency?: string;

  @IsOptional()
  @IsIn(TRANSACTION_TYPES, saysLimit('transaction.typeUnknown'))
  type?: TransactionType | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  fee?: string | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  tax?: string | null;

  @IsOptional()
  @IsString(says('transaction.categoryIdNotText'))
  categoryId?: string | null;

  @IsOptional()
  @IsString(says('transaction.noteNotText'))
  @MaxLength(TRANSACTION_NOTE_MAX_LENGTH, saysLimit('transaction.noteTooLong'))
  note?: string | null;
}

/**
 * Eight of an operation's columns, imported or not, and every one of them optional: an
 * absent key leaves the column alone. A null clears the five columns the schema lets
 * stand empty (`type`, `fee`, `tax`, `categoryId`, `note`); it is refused on `date`,
 * `amount` and `label`, which are NOT NULL and without which the row is not an operation.
 *
 * Four columns a caller can otherwise write are absent from this class, and absent here
 * means refused, not ignored: the pipe runs with `forbidNonWhitelisted`, so a body
 * naming one of them comes back a 400 saying the property should not exist. Three of the
 * four are deliberate and their reasons live at TransactionsService.update: `dedupHash`,
 * `source` and `accountId`. The fourth, `currency`, is a gap rather than a rule.
 * CreateTransactionDto takes it, so a row can be born in a currency that no edit can
 * then correct; nothing anywhere states that as intended.
 */
export class PatchTransactionDto {
  // `@ValidateIf` rather than `@IsOptional` on the three columns that cannot be emptied,
  // because `@IsOptional` skips every rule on a null as well as on an absent key. That
  // let `{"date": null}` reach `new Date(null)` in the service, which is 1970-01-01, so
  // the operation moved silently to the epoch and every month it was counted in changed;
  // `{"amount": null}` and `{"label": null}` reached the NOT NULL column itself and came
  // back a 500. Running the rule whenever the key is present makes all three the 400 a
  // body that names a column and hands it nothing always was.
  @ValidateIf((o: PatchTransactionDto) => o.date !== undefined)
  @StatableDay('transaction.dateFormat')
  date?: string;

  @ValidateIf((o: PatchTransactionDto) => o.amount !== undefined)
  @DecimalString(AMOUNT)
  amount?: string;

  @ValidateIf((o: PatchTransactionDto) => o.label !== undefined)
  @IsString(says('transaction.labelNotText'))
  @MinLength(1, saysLimit('transaction.labelTooShort'))
  @MaxLength(TRANSACTION_LABEL_MAX_LENGTH, saysLimit('transaction.labelTooLong'))
  label?: string;

  @IsOptional()
  @IsIn(TRANSACTION_TYPES, saysLimit('transaction.typeUnknown'))
  type?: TransactionType | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  fee?: string | null;

  @IsOptional()
  @DecimalString(POSITIVE_AMOUNT)
  tax?: string | null;

  @IsOptional()
  @IsString(says('transaction.categoryIdNotText'))
  categoryId?: string | null;

  // The one field on this form nothing but a person can fill. It takes a null, which is
  // how a reader deletes a note they wrote; the service also reads blank text as null, so
  // clearing the box and sending null land on the same column value.
  @IsOptional()
  @IsString(says('transaction.noteNotText'))
  @MaxLength(TRANSACTION_NOTE_MAX_LENGTH, saysLimit('transaction.noteTooLong'))
  note?: string | null;
}

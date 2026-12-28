import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, or, type Condition, type ModelAccessor } from '@prisma/orm-postgres/orm-client';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
import {
  DEFAULT_LOCALE,
  foldForSearch,
  transactionSearchText,
  TRANSACTIONS_MAX_PAGE_SIZE,
  TRANSACTIONS_PAGE_SIZE,
  type Locale,
  type SortOrder,
  type TransactionDirection,
  type TransactionSort,
} from '@badlen/shared';
import { containing, toBig } from '../prisma/columns';
import type { Contract } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import { matchCategory, normalizeLabel, type CategoryTarget } from './auto-categorize';
import { defaultName, seedKeyOf } from '../categories/default-taxonomy';
import { adoptSeedKeys, foldName } from '../categories/seed-keys';
import { suggestMerchantPattern } from './merchant-pattern';
import { msg, msgWith } from '../common/errors';
import { refuseArchived } from '../common/writable-account';
import type { CreateTransactionDto, PatchTransactionDto } from './dto';
import { ymd } from '../common/date-utc';
import { countedTransactions } from './counted-transactions';

/**
 * Operations one auto-categorization pass reads. Each row is matched against every rule and
 * keyword on the one event loop the household shares; past this, a pass takes the newest
 * rows and the rest wait for the next one (a run files them, so the next pass reaches the
 * older rows).
 */
export const AUTO_CATEGORIZE_MAX_ROWS = 20_000;

export interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

interface AutoCategorizeScope {
  overwrite?: boolean;
  pattern?: string;
  ids?: string[];
  locale?: Locale;
}

/** One operation the pass would file, as the review window lists it. */
export interface CategoryProposal extends TransactionRow {
  /** The proposed category; null when it does not exist yet and accepting creates it. */
  categoryId: string | null;
  categoryName: string;
  /** What recognised it: one of the reader's rules (its pattern) or the built-in keywords (the words matched). */
  matchedBy: 'rule' | 'keyword';
  match: string;
  /** What a refile takes the operation out of; null for an uncategorized one. */
  fromCategoryName: string | null;
  /** The operation as the preview read it; applying leaves a row that no longer matches it. */
  stamp: string;
}

/** A proposal the reader kept, with the category they picked instead, if they did. */
export interface ProposalChoice {
  id: string;
  stamp: string;
  categoryId?: string;
}

/**
 * What the proposal was computed from. The category is in it only for a refile, where the
 * row is already filed and a change of category since the preview must make it stale; an
 * uncategorized row has none, so its stamp is the one it always had.
 */
function stampOf(
  t: {
    label: string;
    amount: { toString(): string };
    date: Date;
    accountId: string;
  },
  filedUnder?: string | null,
) {
  const parts = [t.label, t.amount.toString(), t.date.toISOString(), t.accountId];
  return createHash('sha256')
    .update(JSON.stringify(filedUnder === undefined ? parts : [...parts, filedUnder]))
    .digest('base64url');
}

/** The rule a hand-filed operation suggests, and what accepting it would do. */
export interface RuleSuggestionResult {
  /** The merchant read out of the label, already folded as it will be stored, or null. */
  pattern: string | null;
  /**
   * Uncategorized operations this pattern would file, the one being edited excluded,
   * counted with the predicate `autoCategorize` matches on.
   */
  otherUncategorized: number;
  /** The rule that already carries this pattern, so no second one is offered. */
  existingRule: {
    id: string;
    pattern: string;
    categoryId: string;
    categoryName: string;
    parentName: string | null;
  } | null;
}

/**
 * The `dedupHash` of a transaction entered by hand: a fresh random value, not a content
 * hash. Two coffees at 5 euros on the same day with the same label are a legitimate pair,
 * which `dedupKey` and the unique index `(accountId, dedupHash)` would refuse.
 *
 * The price: a hand-entered row is never deduplicated, so importing the statement
 * carrying the same movement creates a second row. The `manual:` prefix tells the two
 * kinds of value apart on sight.
 */
function manualDedupKey(): string {
  return `manual:${randomUUID()}`;
}

/** One operation as the list, the creation and the edit all return it. */
export interface TransactionRow {
  id: string;
  date: string;
  amount: string;
  currency: string;
  label: string;
  type: string | null;
  fee: string | null;
  tax: string | null;
  accountId: string;
  accountName: string;
  categoryId: string | null;
  categoryName: string | null;
  /** The reader's own annotation, or null when they wrote none. Never an empty string. */
  note: string | null;
}

/** One slice of the list, and the size of the set it was cut from. */
export interface TransactionPage {
  rows: TransactionRow[];
  /**
   * Every operation the filter matches, cursor or not: a slice alone cannot tell a reader
   * whether it is the whole table or its first 200 rows.
   */
  total: number;
}

/** What one page asks for. Everything is optional; the defaults are the whole first page. */
export interface TransactionPageQuery {
  accountId?: string;
  /** Free text over the bank's label and the reader's own note. */
  q?: string;
  /** A category and everything filed under it; see `categoryFamilyIds`. */
  categoryId?: string;
  /** The operations nothing files. Never together with `categoryId`. */
  uncategorized?: boolean;
  /** The dashboard ring's slices, comma-separated; see `spent`. */
  spending?: string;
  /** Both ends inclusive; either one alone is a half-open window. */
  from?: string;
  to?: string;
  /** `in` for credits, `out` for debits, read off the sign of the amount. */
  direction?: TransactionDirection;
  /** `date` when absent. */
  sort?: TransactionSort;
  /** `desc` when absent: newest first, or biggest first. */
  order?: SortOrder;
  limit?: number;
  /** The row the caller already reached: a keyset, so rows written meanwhile shift nothing. */
  after?: string;
}

/** One ordering key of the list, and which way it runs. */
type OrderKey = [field: keyof CursorRow, order: SortOrder];

/** An operation's columns and relations, as a `where` or an `orderBy` callback sees them. */
type TransactionFields = ModelAccessor<Contract, 'Transaction', 'public'>;

/** A condition on an operation, applied with `.where(...)`. */
export type TransactionFilter = (t: TransactionFields) => Condition<Contract>;

/**
 * Newest first, and total: `date` ties within a day and `createdAt` across a `createMany`,
 * so without `id` paging could show one line twice and never show another.
 */
const NEWEST: OrderKey[] = [
  ['date', 'desc'],
  ['createdAt', 'desc'],
  ['id', 'desc'],
];
const OLDEST: OrderKey[] = NEWEST.map(([field]) => [field, 'asc']);

const orderBy = (keys: OrderKey[]) =>
  keys.map(
    ([field, order]) =>
      (t: TransactionFields) =>
        order === 'desc' ? t[field].desc() : t[field].asc(),
  );

const LIST_ORDER = orderBy(NEWEST);

/** One ordering key of `t` against the same key of the cursor's row. */
function compare(
  t: TransactionFields,
  field: keyof CursorRow,
  op: 'eq' | 'lt' | 'gt',
  at: CursorRow,
): Condition<Contract> {
  switch (field) {
    case 'id':
      return t.id[op](at.id);
    case 'date':
      return t.date[op](at.date);
    case 'createdAt':
      return t.createdAt[op](at.createdAt);
    case 'amount':
      return t.amount[op](at.amount);
  }
}

/**
 * A persisted operation as `toRow` reads it. Structural, so an amount only has to print
 * itself and is never coerced through Number.
 */
interface PersistedRow {
  id: string;
  date: Date;
  amount: { toString(): string };
  currency: string;
  label: string;
  type: string | null;
  fee: { toString(): string } | null;
  tax: { toString(): string } | null;
  categoryId: string | null;
  category: { id: string; name: string } | null;
  /** Typed as an included to-one relation; never null, an operation cannot outlive its account. */
  account: { id: string; name: string } | null;
  note: string | null;
}

/** The ordering keys of the row a cursor names. */
interface CursorRow {
  id: string;
  date: Date;
  createdAt: Date;
  amount: BigNumber;
}

/** How many rows one page reads: the request held between one and the ceiling. */
function pageSize(limit?: number): number {
  if (!limit || !Number.isFinite(limit)) return TRANSACTIONS_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(limit), 1), TRANSACTIONS_MAX_PAGE_SIZE);
}

/**
 * Strictly behind `at` in `keys`, spelled as one alternative per key: the keys may run in
 * opposite directions (`bySize`), which a tuple comparison and `.cursor(...)` cannot say.
 */
function behind(keys: OrderKey[], at: CursorRow): TransactionFilter {
  return (t) =>
    or(
      ...keys.map(([field, order], i) =>
        and(
          ...keys.slice(0, i).map(([f]) => compare(t, f, 'eq', at)),
          compare(t, field, order === 'desc' ? 'lt' : 'gt', at),
        ),
      ),
    );
}

/** Every condition at once; the first is always the owner's. */
function allOf(first: TransactionFilter, ...rest: TransactionFilter[]): TransactionFilter {
  return (t) => and(first(t), ...rest.map((f) => f(t)));
}

/**
 * What a free-text search matches on, or nothing when the caller typed nothing: the
 * `searchText` column, folded by `transactionSearchText`, and the term through the same
 * fold. A term that folds to nothing is dropped, since `LIKE '%%'` matches every row;
 * trimmed after the fold, which turns a separator into a space. The fold lowercases both
 * sides, so `like` is enough; `containing` keeps a typed `%` or `_` literal.
 */
export function searchTerm(q: string | undefined): TransactionFilter | null {
  const term = foldForSearch(q ?? '').trim();
  if (term === '') return null;
  return (t) => t.searchText.like(containing(term));
}

/**
 * The period, as a half-open range: `lt` the morning after rather than `lte` the day,
 * so an operation stamped at noon on the last day is kept.
 */
export function period(from?: string, to?: string): TransactionFilter[] {
  const window: TransactionFilter[] = [];
  if (from) {
    const start = new Date(`${from}T00:00:00.000Z`);
    window.push((t) => t.date.gte(start));
  }
  if (to) {
    const end = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000);
    window.push((t) => t.date.lt(end));
  }
  return window;
}

/**
 * Money in or money out, read off the sign of the amount: most imported rows carry no
 * `type`. An amount of exactly zero is under neither.
 */
export function sign(direction?: TransactionDirection): TransactionFilter | null {
  if (!direction) return null;
  const zero = toBig(0);
  return direction === 'in' ? (t) => t.amount.gt(zero) : (t) => t.amount.lt(zero);
}

/**
 * A category and its sub-categories, as ids: an operation is filed under the leaf, so
 * the parent alone would hide what the filter was opened to show
 * (`transactions.filters.categoryHint`). One level; the schema allows no third. A foreign
 * id is refused rather than matching nothing.
 */
export async function categoryFamilyIds(
  db: Db,
  userId: string,
  categoryId: string,
): Promise<string[]> {
  const category = await db.orm.public.Category.where({ id: categoryId, userId })
    .select('id')
    .first();
  if (!category) throw new BadRequestException(msg('category.invalid'));
  const children = await db.orm.public.Category.where({ userId, parentId: category.id })
    .select('id')
    .all();
  return [category.id, ...children.map((c) => c.id)];
}

/** A note as the column holds it: the text without its edges, or null when there is none. */
function trimmedNote(note: string | null | undefined): string | null {
  const text = note?.trim() ?? '';
  return text === '' ? null : text;
}

function toRow(t: PersistedRow): TransactionRow {
  return {
    id: t.id,
    date: ymd(t.date),
    amount: t.amount.toString(),
    currency: t.currency,
    label: t.label,
    type: t.type,
    fee: t.fee?.toString() ?? null,
    tax: t.tax?.toString() ?? null,
    accountId: t.account!.id,
    accountName: t.account!.name,
    categoryId: t.categoryId,
    categoryName: t.category?.name ?? null,
    note: t.note,
  };
}

@Injectable()
export class TransactionsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Operations with the joins `toRow` reads. Every method that returns a row reads through it. */
  private operations() {
    return this.db.orm.public.Transaction.include('category', (c) =>
      c.select('id', 'name'),
    ).include('account', (a) => a.select('id', 'name'));
  }

  /** The reader's rules in the order they apply: highest priority, then oldest. */
  private rules(userId: string) {
    return this.db.orm.public.CategoryRule.where({ userId })
      .orderBy([(r) => r.priority.desc(), (r) => r.createdAt.asc()])
      .include('category', (c) => c.select('name').include('parent', (p) => p.select('name')));
  }

  /**
   * One page of the list, with the size of the whole set. Search and filters are clauses of
   * the same `where` the count runs on, so they narrow the set rather than the slice.
   */
  async page(userId: string, query: TransactionPageQuery = {}): Promise<TransactionPage> {
    const where = await this.filter(userId, query);
    const cursor = query.after ? await this.cursor(userId, query.after) : null;
    const take = pageSize(query.limit);
    const order = query.order ?? 'desc';
    const keys = order === 'desc' ? NEWEST : OLDEST;
    const [rows, total] = await Promise.all([
      query.sort === 'amount'
        ? this.bySize(where, cursor, take, order)
        : this.operations()
            .where(where)
            .with((q) => cursor !== null && q.where(behind(keys, cursor)))
            .orderBy(orderBy(keys))
            .limit(take)
            .all(),
      // Counted on every page, so an import landing mid-read shows on the next click.
      this.db.orm.public.Transaction.where(where).aggregate((a) => ({ n: a.count() })),
    ]);
    return { rows: rows.map((t) => toRow(t)), total: total.n };
  }

  /**
   * One page by the size of the movement, the sign left aside: a reader asking for the
   * biggest first means -1 180 rent before a -4,80 baguette, which a signed order puts last.
   * At equal size a debit comes before a credit, then the newest first.
   *
   * The ORM orders by columns, not by `abs(amount)` short of raw SQL in both the order and
   * the keyset, so debits and credits are each read in their own signed order, which is the
   * size order within one sign, and merged here. Each side reads a whole page at most, so a
   * page costs two bounded reads.
   */
  private async bySize(
    where: TransactionFilter,
    cursor: CursorRow | null,
    take: number,
    order: SortOrder,
  ) {
    const flip = (o: SortOrder): SortOrder => (o === 'asc' ? 'desc' : 'asc');
    const zero = toBig(0);
    const [debits, credits] = await Promise.all(
      ([-1, 1] as const).map((sign) => {
        // Bigger first means the most negative debit first: the signed order runs backwards.
        const keys: OrderKey[] = [['amount', sign < 0 ? flip(order) : order], ...NEWEST];
        const side: TransactionFilter[] = [
          sign < 0 ? (t) => t.amount.lt(zero) : (t) => t.amount.gte(zero),
        ];
        if (cursor) {
          const cursorSign = cursor.amount.isNegative() ? -1 : 1;
          if (cursorSign === sign) side.push(behind(keys, cursor));
          else {
            // The cursor's size, on this side of zero. Credits of that same size are still
            // to come after a debit cursor; debits of that size were already served.
            const at = cursor.amount.abs().times(sign);
            const desc = keys[0]![1] === 'desc';
            const past = sign > 0 ? (desc ? 'lte' : 'gte') : desc ? 'lt' : 'gt';
            side.push((t) => t.amount[past](at));
          }
        }
        return this.operations()
          .where(allOf(where, ...side))
          .orderBy(orderBy(keys))
          .limit(take)
          .all();
      }),
    );
    const merged: typeof debits = [];
    let d = 0;
    let c = 0;
    while (merged.length < take && (d < debits.length || c < credits.length)) {
      const debit = debits[d];
      const credit = credits[c];
      const cmp = debit && credit ? debit.amount.abs().comparedTo(credit.amount)! : 0;
      if (!credit || (debit && (order === 'desc' ? cmp >= 0 : cmp <= 0))) merged.push(debits[d++]!);
      else merged.push(credits[c++]!);
    }
    return merged;
  }

  /**
   * Which operations one request counts as its own, filters ANDed. One place, so the
   * slice and the total are cut from the same set.
   */
  private async filter(userId: string, query: TransactionPageQuery): Promise<TransactionFilter> {
    if (query.uncategorized && query.categoryId) {
      throw new BadRequestException(msg('transaction.categoryFilterConflict'));
    }
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException(msg('period.reversed'));
    }
    const clauses: TransactionFilter[] = [];
    const { accountId } = query;
    if (accountId) clauses.push((t) => t.accountId.eq(accountId));
    const term = searchTerm(query.q);
    if (term) clauses.push(term);
    if (query.uncategorized) clauses.push((t) => t.categoryId.isNull());
    else if (query.categoryId) {
      const family = await categoryFamilyIds(this.db, userId, query.categoryId);
      clauses.push((t) => t.categoryId.in(family));
    }
    clauses.push(...period(query.from, query.to));
    const way = sign(query.direction);
    if (way) clauses.push(way);
    if (query.spending !== undefined) {
      const ids = await this.spent(userId, query.spending, query.from, query.to);
      clauses.push((t) => t.id.in(ids));
    }
    return allOf((t) => t.account.some({ userId }), ...clauses);
  }

  /**
   * The operations the spending ring sums into the given slices over the period, so a slice
   * opened here adds up to the figure it showed: the same `countedTransactions` read, grouped
   * on the same top-level category, internal transfers and savings moves left out.
   */
  private async spent(
    userId: string,
    slices: string,
    from?: string,
    to?: string,
  ): Promise<string[]> {
    const keys = new Set(slices.split(','));
    const rows = await countedTransactions(this.db, userId, {
      ...(from ? { from: new Date(`${from}T00:00:00.000Z`) } : {}),
      ...(to ? { to: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_399_999) } : {}),
      outflowsOnly: true,
    });
    return rows.filter((r) => keys.has(r.top?.id ?? 'none')).map((r) => r.id);
  }

  /**
   * Where the caller stopped, read off the row they name. An unknown id is refused: an
   * empty answer would make a client append the first page twice. A row deleted between
   * two pages lands here too, and the browser refetches from the start.
   */
  private async cursor(userId: string, id: string): Promise<CursorRow> {
    const row = await this.db.orm.public.Transaction.where({ id })
      .where((t) => t.account.some({ userId }))
      .select('id', 'date', 'createdAt', 'amount')
      .first();
    if (!row) throw new NotFoundException(msg('transaction.notFound'));
    return row;
  }

  async list(
    userId: string,
    accountId?: string,
    limit = TRANSACTIONS_PAGE_SIZE,
  ): Promise<TransactionRow[]> {
    const txs = await this.operations()
      .where((t) => t.account.some({ userId }))
      .with((q) => accountId && q.where({ accountId }))
      .orderBy(LIST_ORDER)
      .limit(pageSize(limit))
      .all();
    return txs.map((t) => toRow(t));
  }

  /**
   * An operation entered by hand, on one of the caller's own accounts. `source` is
   * 'manual' for ever, and `dedupHash` hashes nothing (see `manualDedupKey`).
   */
  async create(userId: string, input: CreateTransactionDto): Promise<TransactionRow> {
    const account = await this.db.orm.public.Account.where({ id: input.accountId, userId })
      .select('id', 'currency', 'archivedAt')
      .first();
    if (!account) throw new NotFoundException(msg('account.notFound'));
    refuseArchived(account);
    const currency = input.currency?.trim().toUpperCase() ?? account.currency;
    if (currency !== account.currency) {
      throw new BadRequestException(msgWith('transaction.currencyNotConverted', currency));
    }
    await this.assertOwnedCategory(userId, input.categoryId ?? null);

    const note = trimmedNote(input.note);
    const created = await this.operations().create({
      accountId: account.id,
      date: new Date(input.date),
      // Decimal columns take the decimal string as it was typed; no Number() on the way.
      amount: toBig(input.amount),
      currency,
      label: input.label,
      type: input.type ?? null,
      fee: toBig(input.fee ?? null),
      tax: toBig(input.tax ?? null),
      categoryId: input.categoryId ?? null,
      note,
      searchText: transactionSearchText(input.label, note),
      source: 'manual',
      dedupHash: manualDedupKey(),
    });
    return toRow(created);
  }

  /**
   * Edit an operation through the columns PatchTransactionDto carries. An absent key
   * leaves its column alone; null clears the columns allowed to stand empty.
   *
   * Out of reach: `dedupHash`, never recomputed, or the next import of the same
   * statement would write the row again (past the first edit it only identifies the row);
   * `source`, provenance; `accountId`, because the unique index, the dedup lookups and the
   * gravestones are keyed on `(accountId, dedupHash)`. `currency` cannot change either,
   * which is a gap, not a rule.
   */
  async update(userId: string, id: string, patch: PatchTransactionDto): Promise<TransactionRow> {
    // `searchText` folds both texts and an edit usually names one, so the other comes back
    // with the row.
    const tx = await this.db.orm.public.Transaction.where({ id })
      .where((t) => t.account.some({ userId }))
      .select('id', 'label', 'note')
      .include('account', (a) => a.select('archivedAt'))
      .first();
    if (!tx) throw new NotFoundException(msg('transaction.notFound'));
    refuseArchived(tx.account!);
    if (patch.categoryId !== undefined) {
      await this.assertOwnedCategory(userId, patch.categoryId);
    }

    // Blank in, null out: an empty string would read as a note to every `!== null`.
    const note = patch.note !== undefined ? trimmedNote(patch.note) : tx.note;
    const updated = await this.operations()
      .where({ id })
      .updateFirst({
        ...(patch.date !== undefined && { date: new Date(patch.date) }),
        ...(patch.amount !== undefined && { amount: toBig(patch.amount) }),
        ...(patch.label !== undefined && { label: patch.label }),
        ...(patch.type !== undefined && { type: patch.type }),
        ...(patch.fee !== undefined && { fee: toBig(patch.fee) }),
        ...(patch.tax !== undefined && { tax: toBig(patch.tax) }),
        ...(patch.note !== undefined && { note }),
        ...((patch.label !== undefined || patch.note !== undefined) && {
          searchText: transactionSearchText(patch.label ?? tx.label, note),
        }),
        ...(patch.categoryId !== undefined && { categoryId: patch.categoryId || null }),
      });
    if (!updated) throw new NotFoundException(msg('transaction.notFound'));
    return toRow(updated);
  }

  /**
   * Delete an operation for real, and leave a gravestone: without it the next import of
   * the same statement writes the line straight back. Manual rows too; their fingerprint
   * can never match an import. Not a soft delete: every reader would need the filter.
   */
  async remove(userId: string, id: string): Promise<{ ok: true }> {
    const row = await this.db.orm.public.Transaction.where({ id })
      .where((t) => t.account.some({ userId }))
      .select('id', 'accountId', 'dedupHash')
      .include('account', (a) => a.select('archivedAt'))
      .first();
    if (!row) throw new NotFoundException(msg('transaction.notFound'));
    refuseArchived(row.account!);

    // One database transaction, so a deletion can never land without its gravestone.
    await this.db.transaction(async (tx) => {
      const deleted = await tx.orm.public.Transaction.where({ id: row.id }).deleteAndCount();
      if (deleted === 0) throw new NotFoundException(msg('transaction.notFound'));
      await tx.orm.public.DeletedTransaction.upsert({
        create: { accountId: row.accountId, dedupHash: row.dedupHash },
        update: { deletedAt: new Date() },
        conflictOn: ['accountId', 'dedupHash'],
      });
    });
    return { ok: true };
  }

  /** Rejects a category id belonging to somebody else, or to nobody. Null is fine. */
  private async assertOwnedCategory(userId: string, categoryId: string | null): Promise<void> {
    if (!categoryId) return;
    const cat = await this.db.orm.public.Category.where({ id: categoryId, userId }).first();
    if (!cat) throw new BadRequestException(msg('category.invalid'));
  }

  /**
   * What filing this operation by hand could be worth on the rest of the account: the
   * suggested pattern, how many other uncategorized operations it would file, and an
   * existing rule for it. Writes nothing.
   *
   * `pattern` overrides the derived one as the reader edits it. `excludeId` is the row
   * being filed, still uncategorized in the database while the form is open.
   */
  async ruleSuggestion(
    userId: string,
    opts: { label: string; pattern?: string; excludeId?: string },
  ): Promise<RuleSuggestionResult> {
    const pattern = (opts.pattern ?? suggestMerchantPattern(opts.label) ?? '').trim();
    if (!pattern) return { pattern: null, otherUncategorized: 0, existingRule: null };

    const needle = normalizeLabel(pattern);
    const { excludeId } = opts;
    const [uncategorized, rules] = await Promise.all([
      this.db.orm.public.Transaction.where({ categoryId: null })
        .where((t) => t.account.some({ userId }))
        .with((q) => excludeId && q.where((t) => t.id.neq(excludeId)))
        .select('label')
        .limit(AUTO_CATEGORIZE_MAX_ROWS)
        .all(),
      this.rules(userId).select('id', 'pattern', 'categoryId').all(),
    ]);

    // Not a database substring match: PostgreSQL folds no accents, so `LIKE` would count other
    // rows than the ones the application would file.
    const otherUncategorized = uncategorized.filter((t) =>
      normalizeLabel(t.label).includes(needle),
    ).length;

    const clash = rules.find((r) => normalizeLabel(r.pattern) === needle);
    return {
      pattern,
      otherUncategorized,
      existingRule: clash
        ? {
            id: clash.id,
            pattern: clash.pattern,
            categoryId: clash.categoryId,
            categoryName: clash.category!.name,
            parentName: clash.category!.parent?.name ?? null,
          }
        : null,
    };
  }

  /**
   * Categorization in two layers. The reader's CategoryRule rows are matched FIRST
   * (substring of the normalized label, highest priority then oldest); the rest fall back
   * to the generic keyword ruleset (auto-categorize.ts), whose categories are resolved or
   * created. Only uncategorized operations unless `overwrite`.
   *
   * Only the generic layer is held to the sign invariant: a personal rule is an explicit
   * instruction the app must not silently overrule.
   *
   * `pattern` and `ids` narrow the scan and change nothing else, so the edit dialog, the
   * Categories button and the import all file through this one path.
   */
  async autoCategorize(
    userId: string,
    opts: AutoCategorizeScope = {},
  ): Promise<AutoCategorizeResult> {
    const { scanned, proposals } = await this.proposeCategories(userId, opts, true);
    return { scanned, ...(await this.fileUnder(proposals)) };
  }

  /**
   * What `autoCategorize` would file, read without writing anything, for the reader to review.
   *
   * With `refileRule`, the other pass a new rule needs: the operations that rule matches
   * which are already filed under another category, which `autoCategorize` never touches.
   * Where a rule with a higher priority claims one of them, it is not the new rule's to move.
   */
  async previewAutoCategorize(
    userId: string,
    locale?: Locale,
    refileRule?: string,
  ): Promise<CategoryProposal[]> {
    const rule = refileRule
      ? await this.db.orm.public.CategoryRule.where({ id: refileRule, userId })
          .select('pattern', 'categoryId')
          .first()
      : null;
    if (refileRule && !rule) throw new NotFoundException(msg('rule.notFound'));
    const { proposals } = await this.proposeCategories(
      userId,
      rule ? { locale, overwrite: true, pattern: rule.pattern } : { locale },
      false,
    );
    return proposals
      .filter(
        (p) =>
          !rule ||
          (p.matchedBy === 'rule' &&
            p.categoryId === rule.categoryId &&
            p.tx.categoryId !== null &&
            p.tx.categoryId !== rule.categoryId),
      )
      .map(({ tx, categoryId, categoryName, matchedBy, match }) => ({
        ...toRow(tx),
        categoryId,
        categoryName,
        matchedBy,
        match,
        fromCategoryName: rule ? (tx.category?.name ?? null) : null,
        stamp: rule ? stampOf(tx, tx.categoryId) : stampOf(tx),
      }));
  }

  /**
   * Files the reviewed proposals: under the category the reader picked, or the one the
   * pass proposes when they kept it. An operation categorized, edited or deleted since the
   * preview is left alone and counted in `stale`, as is a category that is not theirs.
   *
   * A `refile` applies to operations already filed: the stamp then carries their category,
   * every choice names the category to move to, and none is filed by a rule's say-so alone.
   */
  async applyAutoCategorize(
    userId: string,
    choices: ProposalChoice[],
    locale?: Locale,
    refile = false,
  ): Promise<{ categorized: number; stale: number }> {
    const picked = choices.flatMap((c) => (c.categoryId ? [c.categoryId] : []));
    const ids = choices.map((c) => c.id);
    const [txs, categories] = await Promise.all([
      this.db.orm.public.Transaction.where((t) =>
        and(t.id.in(ids), t.account.some({ userId, archivedAt: null })),
      )
        .with((q) =>
          refile ? q.where((t) => t.categoryId.isNotNull()) : q.where({ categoryId: null }),
        )
        .select('id', 'label', 'amount', 'date', 'accountId', 'categoryId')
        .all(),
      this.db.orm.public.Category.where({ userId })
        .where((c) => c.id.in(picked))
        .select('id')
        .all(),
    ]);
    const stamps = new Map(txs.map((t) => [t.id, refile ? stampOf(t, t.categoryId) : stampOf(t)]));
    const ours = new Set(categories.map((c) => c.id));
    const fresh = choices.filter((c) => stamps.get(c.id) === c.stamp);
    const kept = refile ? [] : fresh.filter((c) => !c.categoryId).map((c) => c.id);
    const proposed = kept.length
      ? (await this.proposeCategories(userId, { ids: kept, locale }, true)).proposals
      : [];
    const corrected = fresh.flatMap((c) =>
      c.categoryId && ours.has(c.categoryId)
        ? [{ tx: { id: c.id }, categoryId: c.categoryId, categoryName: '' }]
        : [],
    );
    // Uncategorized only again, so a row filed between the read above and this write keeps its category.
    const { categorized } = await this.fileUnder([...proposed, ...corrected], !refile);
    return { categorized, stale: choices.length - categorized };
  }

  /**
   * The category each scanned operation would be filed under, and what recognised it.
   * Without `create` nothing is written: a category the tree lacks comes back with a null id.
   */
  private async proposeCategories(userId: string, opts: AutoCategorizeScope, create: boolean) {
    const scope = normalizeLabel(opts.pattern?.trim() ?? '');
    const { overwrite, ids } = opts;
    const [candidates, rules] = await Promise.all([
      this.operations()
        .where((t) => t.account.some({ userId, archivedAt: null }))
        .with((q) => !overwrite && q.where({ categoryId: null }))
        .with((q) => ids !== undefined && q.where((t) => t.id.in(ids)))
        .orderBy(LIST_ORDER)
        .limit(AUTO_CATEGORIZE_MAX_ROWS)
        .all(),
      this.rules(userId).select('pattern', 'categoryId').all(),
    ]);

    // In the application, not the `where`: PostgreSQL folds no accents.
    const txs = scope
      ? candidates.filter((t) => normalizeLabel(t.label).includes(scope))
      : candidates;

    // Named by path, parent included, like the generic branch.
    const personalRules = rules
      .map((r) => ({
        categoryId: r.categoryId,
        pattern: r.pattern,
        name: r.category!.parent
          ? `${r.category!.parent.name} > ${r.category!.name}`
          : r.category!.name,
        needle: normalizeLabel(r.pattern),
      }))
      .filter((r) => r.needle.length > 0);

    // Personal matches carry a categoryId; generic ones a seed key resolved afterwards.
    const matches: {
      tx: (typeof txs)[number];
      rule?: (typeof personalRules)[number];
      key?: string;
      match: string;
    }[] = [];
    const targetByKey = new Map<string, CategoryTarget>();
    let sinceYield = 0;
    for (const tx of txs) {
      // Lets the other readers' requests through between slices of a long pass.
      if (++sinceYield === 1000) {
        sinceYield = 0;
        await new Promise((resolve) => setImmediate(resolve));
      }
      const normalized = normalizeLabel(tx.label);
      const rule = personalRules.find((r) => normalized.includes(r.needle));
      if (rule) {
        matches.push({ tx, rule, match: rule.pattern });
        continue;
      }
      // The ruleset refuses money out under an income category (matchCategory); only the
      // sign is read, so `toNumber` is safe.
      const target = matchCategory(tx.label, tx.amount.toNumber());
      if (!target) continue;
      // Keyed by the path's seed key: two parents can carry a child of the same name.
      const key = seedKeyOf(target.parent, target.child);
      targetByKey.set(key, target);
      matches.push({ tx, key, match: target.match });
    }

    const resolved =
      targetByKey.size > 0
        ? await this.resolveCategoryIds(
            userId,
            [...targetByKey.entries()],
            opts.locale ?? DEFAULT_LOCALE,
            create,
          )
        : new Map<string, { id: string | null; label: string }>();

    const proposals = matches.flatMap(({ tx, rule, key, match }) => {
      const category = rule ? { id: rule.categoryId, label: rule.name } : resolved.get(key!);
      if (!category) return [];
      return [
        {
          tx,
          categoryId: category.id,
          categoryName: category.label,
          matchedBy: rule ? ('rule' as const) : ('keyword' as const),
          match,
        },
      ];
    });
    return { scanned: txs.length, proposals };
  }

  /** One write per category; `byCategory` under the name the category carries now. */
  private async fileUnder(
    proposals: { tx: { id: string }; categoryId: string | null; categoryName: string }[],
    uncategorizedOnly = false,
  ) {
    const groups = new Map<string, { name: string; ids: string[] }>();
    for (const p of proposals) {
      if (!p.categoryId) continue;
      const group = groups.get(p.categoryId);
      if (group) group.ids.push(p.tx.id);
      else groups.set(p.categoryId, { name: p.categoryName, ids: [p.tx.id] });
    }
    const byCategory: Record<string, number> = {};
    let categorized = 0;
    for (const [categoryId, { name, ids }] of groups) {
      const count = await this.db.orm.public.Transaction.where((t) => t.id.in(ids))
        .with((q) => uncategorizedOnly && q.where({ categoryId: null }))
        .updateAndCount({ categoryId });
      // Two keys can land on one category name, hence the sum.
      byCategory[name] = (byCategory[name] ?? 0) + count;
      categorized += count;
    }
    return { categorized, byCategory };
  }

  /**
   * Resolves the categories a rule names, by seed key: the id to file under and the name
   * to report. Recognition is all in `adoptSeedKeys` above, renamed rows included.
   *
   * A name is asked afterwards only to avoid writing one a sibling already holds
   * (`foldName`, the create route's rule). Where another family's row holds it, the target
   * is not resolved and the operations stay uncategorized: an incompleteness the reader
   * sees, rather than money filed where they would never look.
   *
   * A child the key does not find is created under its parent on every run, so a child
   * the reader deleted comes back on the next import. Never a third level: when the key
   * answers with a row that is itself a child, the operation is filed on it.
   */
  private async resolveCategoryIds(
    userId: string,
    targets: [string, CategoryTarget][],
    locale: Locale,
    create: boolean,
  ): Promise<Map<string, { id: string | null; label: string }>> {
    const rows = await adoptSeedKeys(this.db, userId, { write: create });
    const byKey = new Map(rows.filter((r) => r.seedKey).map((r) => [r.seedKey!, r]));

    const resolved = new Map<string, { id: string | null; label: string }>();
    /** Parents answered in this run; `undefined` is a refusal that holds for the run. */
    const parents = new Map<
      string,
      { id: string | null; label: string; root: boolean } | undefined
    >();

    /** The row already carrying a name in that place, as the create route would ask. */
    const nameHeldBy = (parentId: string | null, name: string) => {
      const wanted = foldName(name);
      return rows.find((r) => r.parentId === parentId && foldName(r.name) === wanted);
    };
    const nameById = new Map(rows.map((r) => [r.id, r.name]));
    const labelOf = (row: { name: string; parentId: string | null }) => {
      const parentName = row.parentId ? nameById.get(row.parentId) : undefined;
      return parentName ? `${parentName} > ${row.name}` : row.name;
    };

    const parentOf = async (key: string) => {
      if (parents.has(key)) return parents.get(key);
      const keyed = byKey.get(key);
      // The name is asked only of an unidentified root; a root carrying another family's
      // key is not this branch's, and `undefined` leaves the operations uncategorized.
      const named = keyed ? undefined : nameHeldBy(null, defaultName(locale, key));
      const row = keyed ?? named;
      const answer =
        named && named.seedKey !== null
          ? undefined
          : row
            ? { id: row.id, label: labelOf(row), root: row.parentId === null }
            : !create
              ? { id: null, label: defaultName(locale, key), root: true }
              : await this.db.orm.public.Category.select('id', 'name')
                  // Created with the key, so this happens once and no rename undoes it.
                  .create({ userId, name: defaultName(locale, key), parentId: null, seedKey: key })
                  .then((c) => ({ id: c.id, label: c.name, root: true }));
      parents.set(key, answer);
      return answer;
    };

    for (const [pathKey, target] of targets) {
      // By its key wherever it now sits: a reader who moved `Énergie` meant it.
      const childKey = target.child ? seedKeyOf(target.parent, target.child) : undefined;
      const child = childKey ? byKey.get(childKey) : undefined;
      if (child) {
        resolved.set(pathKey, { id: child.id, label: labelOf(child) });
        continue;
      }
      const top = await parentOf(target.parent);
      if (!top) continue;
      if (!childKey || !top.root) {
        resolved.set(pathKey, { id: top.id, label: top.label });
        continue;
      }
      const name = defaultName(locale, target.parent, target.child);
      // A parent not created yet has no children to ask.
      const held = top.id === null ? undefined : nameHeldBy(top.id, name);
      // Only a key of ANOTHER family disqualifies the row. A child of this family is the
      // ordinary case, a row the reader renamed; at the root the two tests coincide.
      if (held?.seedKey && held.seedKey.split('/')[0] !== target.parent) continue;
      if (held) {
        resolved.set(pathKey, { id: held.id, label: `${top.label} > ${held.name}` });
        continue;
      }
      if (!create || top.id === null) {
        resolved.set(pathKey, { id: null, label: `${top.label} > ${name}` });
        continue;
      }
      const created = await this.db.orm.public.Category.select(
        'id',
        'name',
        'parentId',
        'seedKey',
      ).create({ userId, name, parentId: top.id, seedKey: childKey });
      byKey.set(childKey, created);
      nameById.set(created.id, created.name);
      resolved.set(pathKey, { id: created.id, label: `${top.label} > ${created.name}` });
    }
    return resolved;
  }
}

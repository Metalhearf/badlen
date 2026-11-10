import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { matchCategory, normalizeLabel, type CategoryTarget } from './auto-categorize';
import { defaultName, seedKeyOf } from '../categories/default-taxonomy';
import { adoptSeedKeys, foldName } from '../categories/seed-keys';
import { suggestMerchantPattern } from './merchant-pattern';
import { msg, msgWith } from '../common/errors';
import { refuseArchived } from '../common/writable-account';
import type { CreateTransactionDto, PatchTransactionDto } from './dto';
import { ymd } from '../common/date-utc';
import { countedTransactions } from './counted-transactions';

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
  /** The operation as the preview read it; applying leaves a row that no longer matches it. */
  stamp: string;
}

/** A proposal the reader kept, with the category they picked instead, if they did. */
export interface ProposalChoice {
  id: string;
  stamp: string;
  categoryId?: string;
}

/** What the proposal was computed from; the category is not in it because only an uncategorized row is applied. */
function stampOf(t: {
  label: string;
  amount: { toString(): string };
  date: Date;
  accountId: string;
}) {
  return createHash('sha256')
    .update(JSON.stringify([t.label, t.amount.toString(), t.date.toISOString(), t.accountId]))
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
  /** A category and everything filed under it; see `categoryFamily`. */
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

const orderBy = (keys: OrderKey[]): Prisma.TransactionOrderByWithRelationInput[] =>
  keys.map(([field, order]) => ({ [field]: order }));

const LIST_ORDER = orderBy(NEWEST);

/** The joins `toRow` reads. Every method that returns a row asks for exactly these. */
const ROW_INCLUDE = {
  category: { select: { id: true, name: true } },
  account: { select: { id: true, name: true } },
} as const;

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
  account: { id: string; name: string };
  note: string | null;
}

/** The ordering keys of the row a cursor names. */
interface CursorRow {
  id: string;
  date: Date;
  createdAt: Date;
  amount: Prisma.Decimal;
}

/** How many rows one page reads: the request held between one and the ceiling. */
function pageSize(limit?: number): number {
  if (!limit || !Number.isFinite(limit)) return TRANSACTIONS_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(limit), 1), TRANSACTIONS_MAX_PAGE_SIZE);
}

/**
 * Strictly behind `at` in `keys`, spelled as one alternative per key: Prisma has no tuple
 * comparison.
 */
function behind(keys: OrderKey[], at: CursorRow): Prisma.TransactionWhereInput {
  return {
    OR: keys.map(([field, order], i) => ({
      ...Object.fromEntries(keys.slice(0, i).map(([f]) => [f, at[f]])),
      [field]: { [order === 'desc' ? 'lt' : 'gt']: at[field] },
    })),
  };
}

/**
 * What a free-text search matches on, or nothing when the caller typed nothing: the
 * `searchText` column, folded by `transactionSearchText`, and the term through the same
 * fold. A term that folds to nothing is dropped, since `contains ''` matches every row;
 * trimmed after the fold, which turns a separator into a space.
 */
function searchTerm(q: string | undefined): Prisma.TransactionWhereInput | null {
  const term = foldForSearch(q ?? '').trim();
  if (term === '') return null;
  return { searchText: { contains: term } };
}

/**
 * The period, as a half-open range: `lt` the morning after rather than `lte` the day,
 * so an operation stamped at noon on the last day is kept.
 */
function period(from?: string, to?: string): Prisma.TransactionWhereInput | null {
  if (!from && !to) return null;
  const date: Prisma.DateTimeFilter = {};
  if (from) date.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) date.lt = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000);
  return { date };
}

/**
 * Money in or money out, read off the sign of the amount: most imported rows carry no
 * `type`. An amount of exactly zero is under neither.
 */
function sign(direction?: TransactionDirection): Prisma.TransactionWhereInput | null {
  if (!direction) return null;
  return { amount: direction === 'in' ? { gt: 0 } : { lt: 0 } };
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
    accountId: t.account.id,
    accountName: t.account.name,
    categoryId: t.categoryId,
    categoryName: t.category?.name ?? null,
    note: t.note,
  };
}

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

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
        : this.prisma.transaction.findMany({
            where: cursor ? { AND: [where, behind(keys, cursor)] } : where,
            orderBy: orderBy(keys),
            take,
            include: ROW_INCLUDE,
          }),
      // Counted on every page, so an import landing mid-read shows on the next click.
      this.prisma.transaction.count({ where }),
    ]);
    return { rows: rows.map((t) => toRow(t)), total };
  }

  /**
   * One page by the size of the movement, the sign left aside: a reader asking for the
   * biggest first means -1 180 rent before a -4,80 baguette, which a signed order puts last.
   * At equal size a debit comes before a credit, then the newest first.
   *
   * Prisma cannot order by `abs(amount)`, so debits and credits are each read in their own
   * signed order, which is the size order within one sign, and merged here. Each side reads
   * a whole page at most, so a page costs two bounded reads.
   */
  private async bySize(
    where: Prisma.TransactionWhereInput,
    cursor: CursorRow | null,
    take: number,
    order: SortOrder,
  ) {
    const flip = (o: SortOrder): SortOrder => (o === 'asc' ? 'desc' : 'asc');
    const [debits, credits] = await Promise.all(
      ([-1, 1] as const).map((sign) => {
        // Bigger first means the most negative debit first: the signed order runs backwards.
        const keys: OrderKey[] = [['amount', sign < 0 ? flip(order) : order], ...NEWEST];
        const and: Prisma.TransactionWhereInput[] = [
          where,
          { amount: sign < 0 ? { lt: 0 } : { gte: 0 } },
        ];
        if (cursor) {
          const cursorSign = cursor.amount.isNegative() ? -1 : 1;
          if (cursorSign === sign) and.push(behind(keys, cursor));
          else {
            // The cursor's size, on this side of zero. Credits of that same size are still
            // to come after a debit cursor; debits of that size were already served.
            const at = cursor.amount.abs().times(sign);
            const desc = keys[0]![1] === 'desc';
            const past = sign > 0 ? (desc ? 'lte' : 'gte') : desc ? 'lt' : 'gt';
            and.push({ amount: { [past]: at } });
          }
        }
        return this.prisma.transaction.findMany({
          where: { AND: and },
          orderBy: orderBy(keys),
          take,
          include: ROW_INCLUDE,
        });
      }),
    );
    const merged: typeof debits = [];
    let d = 0;
    let c = 0;
    while (merged.length < take && (d < debits.length || c < credits.length)) {
      const debit = debits[d];
      const credit = credits[c];
      const cmp = debit && credit ? debit.amount.abs().cmp(credit.amount) : 0;
      if (!credit || (debit && (order === 'desc' ? cmp >= 0 : cmp <= 0))) merged.push(debits[d++]!);
      else merged.push(credits[c++]!);
    }
    return merged;
  }

  /**
   * Which operations one request counts as its own, filters ANDed. One place, so the
   * slice and the total are cut from the same set.
   */
  private async filter(
    userId: string,
    query: TransactionPageQuery,
  ): Promise<Prisma.TransactionWhereInput> {
    if (query.uncategorized && query.categoryId) {
      throw new BadRequestException(msg('transaction.categoryFilterConflict'));
    }
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException(msg('period.reversed'));
    }
    const and: Prisma.TransactionWhereInput[] = [{ account: { userId } }];
    if (query.accountId) and.push({ accountId: query.accountId });
    const term = searchTerm(query.q);
    if (term) and.push(term);
    if (query.uncategorized) and.push({ categoryId: null });
    else if (query.categoryId) {
      and.push({ categoryId: { in: await this.categoryFamily(userId, query.categoryId) } });
    }
    const window = period(query.from, query.to);
    if (window) and.push(window);
    const way = sign(query.direction);
    if (way) and.push(way);
    if (query.spending !== undefined) {
      and.push({ id: { in: await this.spent(userId, query.spending, query.from, query.to) } });
    }
    return and.length === 1 ? and[0]! : { AND: and };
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
    const rows = await countedTransactions(this.prisma, userId, {
      ...(from ? { from: new Date(`${from}T00:00:00.000Z`) } : {}),
      ...(to ? { to: new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_399_999) } : {}),
      outflowsOnly: true,
    });
    return rows.filter((r) => keys.has(r.top?.id ?? 'none')).map((r) => r.id);
  }

  /**
   * A category and its sub-categories, as ids: an operation is filed under the leaf, so
   * the parent alone would hide what the filter was opened to show
   * (`transactions.filters.categoryHint`). One level; the schema allows no third. A foreign
   * id is refused rather than matching nothing.
   */
  private async categoryFamily(userId: string, categoryId: string): Promise<string[]> {
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, userId },
      select: { id: true },
    });
    if (!category) throw new BadRequestException(msg('category.invalid'));
    const children = await this.prisma.category.findMany({
      where: { userId, parentId: category.id },
      select: { id: true },
    });
    return [category.id, ...children.map((c) => c.id)];
  }

  /**
   * Where the caller stopped, read off the row they name. An unknown id is refused: an
   * empty answer would make a client append the first page twice. A row deleted between
   * two pages lands here too, and the browser refetches from the start.
   */
  private async cursor(userId: string, id: string): Promise<CursorRow> {
    const row = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: { id: true, date: true, createdAt: true, amount: true },
    });
    if (!row) throw new NotFoundException(msg('transaction.notFound'));
    return row;
  }

  async list(
    userId: string,
    accountId?: string,
    limit = TRANSACTIONS_PAGE_SIZE,
  ): Promise<TransactionRow[]> {
    const txs = await this.prisma.transaction.findMany({
      where: { account: { userId }, ...(accountId ? { accountId } : {}) },
      orderBy: LIST_ORDER,
      take: pageSize(limit),
      include: ROW_INCLUDE,
    });
    return txs.map((t) => toRow(t));
  }

  /**
   * An operation entered by hand, on one of the caller's own accounts. `source` is
   * 'manual' for ever, and `dedupHash` hashes nothing (see `manualDedupKey`).
   */
  async create(userId: string, input: CreateTransactionDto): Promise<TransactionRow> {
    const account = await this.prisma.account.findFirst({
      where: { id: input.accountId, userId },
      select: { id: true, currency: true, archivedAt: true },
    });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    refuseArchived(account);
    const currency = input.currency?.trim().toUpperCase() ?? account.currency;
    if (currency !== account.currency) {
      throw new BadRequestException(msgWith('transaction.currencyNotConverted', currency));
    }
    await this.assertOwnedCategory(userId, input.categoryId ?? null);

    const note = trimmedNote(input.note);
    const created = await this.prisma.transaction.create({
      data: {
        accountId: account.id,
        date: new Date(input.date),
        // Decimal columns take the decimal string as it was typed; no Number() on the way.
        amount: input.amount,
        currency,
        label: input.label,
        type: input.type ?? null,
        fee: input.fee ?? null,
        tax: input.tax ?? null,
        categoryId: input.categoryId ?? null,
        note,
        searchText: transactionSearchText(input.label, note),
        source: 'manual',
        dedupHash: manualDedupKey(),
      },
      include: ROW_INCLUDE,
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
    const tx = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: { id: true, label: true, note: true, account: { select: { archivedAt: true } } },
    });
    if (!tx) throw new NotFoundException(msg('transaction.notFound'));
    refuseArchived(tx.account);
    if (patch.categoryId !== undefined) {
      await this.assertOwnedCategory(userId, patch.categoryId);
    }

    const data: Prisma.TransactionUpdateInput = {};
    if (patch.date !== undefined) data.date = new Date(patch.date);
    if (patch.amount !== undefined) data.amount = patch.amount;
    if (patch.label !== undefined) data.label = patch.label;
    if (patch.type !== undefined) data.type = patch.type;
    if (patch.fee !== undefined) data.fee = patch.fee;
    if (patch.tax !== undefined) data.tax = patch.tax;
    // Blank in, null out: an empty string would read as a note to every `!== null`.
    const note = patch.note !== undefined ? trimmedNote(patch.note) : tx.note;
    if (patch.note !== undefined) data.note = note;
    if (patch.label !== undefined || patch.note !== undefined) {
      data.searchText = transactionSearchText(patch.label ?? tx.label, note);
    }
    if (patch.categoryId !== undefined) {
      data.category = patch.categoryId
        ? { connect: { id: patch.categoryId } }
        : { disconnect: true };
    }

    const updated = await this.prisma.transaction.update({
      where: { id },
      data,
      include: ROW_INCLUDE,
    });
    return toRow(updated);
  }

  /**
   * Delete an operation for real, and leave a gravestone: without it the next import of
   * the same statement writes the line straight back. Manual rows too; their fingerprint
   * can never match an import. Not a soft delete: every reader would need the filter.
   */
  async remove(userId: string, id: string): Promise<{ ok: true }> {
    const tx = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: {
        id: true,
        accountId: true,
        dedupHash: true,
        account: { select: { archivedAt: true } },
      },
    });
    if (!tx) throw new NotFoundException(msg('transaction.notFound'));
    refuseArchived(tx.account);

    // One database transaction, so a deletion can never land without its gravestone.
    await this.prisma.$transaction([
      this.prisma.transaction.delete({ where: { id: tx.id } }),
      this.prisma.deletedTransaction.upsert({
        where: { accountId_dedupHash: { accountId: tx.accountId, dedupHash: tx.dedupHash } },
        create: { accountId: tx.accountId, dedupHash: tx.dedupHash },
        update: { deletedAt: new Date() },
      }),
    ]);
    return { ok: true };
  }

  /** Rejects a category id belonging to somebody else, or to nobody. Null is fine. */
  private async assertOwnedCategory(userId: string, categoryId: string | null): Promise<void> {
    if (!categoryId) return;
    const cat = await this.prisma.category.findFirst({ where: { id: categoryId, userId } });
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
    const [uncategorized, rules] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          account: { userId },
          categoryId: null,
          ...(opts.excludeId ? { id: { not: opts.excludeId } } : {}),
        },
        select: { label: true },
      }),
      this.prisma.categoryRule.findMany({
        where: { userId },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          pattern: true,
          categoryId: true,
          category: { select: { name: true, parent: { select: { name: true } } } },
        },
      }),
    ]);

    // Not a database `contains`: PostgreSQL folds no accents, so `LIKE` would count other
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
            categoryName: clash.category.name,
            parentName: clash.category.parent?.name ?? null,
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
    return { scanned, ...(await this.fileUnder(proposals, {})) };
  }

  /** What `autoCategorize` would file, read without writing anything, for the reader to review. */
  async previewAutoCategorize(userId: string, locale?: Locale): Promise<CategoryProposal[]> {
    const { proposals } = await this.proposeCategories(userId, { locale }, false);
    return proposals.map(({ tx, categoryId, categoryName, matchedBy, match }) => ({
      ...toRow(tx),
      categoryId,
      categoryName,
      matchedBy,
      match,
      stamp: stampOf(tx),
    }));
  }

  /**
   * Files the reviewed proposals: under the category the reader picked, or the one the
   * pass proposes when they kept it. An operation categorized, edited or deleted since the
   * preview is left alone and counted in `stale`, as is a category that is not theirs.
   */
  async applyAutoCategorize(
    userId: string,
    choices: ProposalChoice[],
    locale?: Locale,
  ): Promise<{ categorized: number; stale: number }> {
    const picked = choices.flatMap((c) => (c.categoryId ? [c.categoryId] : []));
    const [txs, categories] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          id: { in: choices.map((c) => c.id) },
          account: { userId, archivedAt: null },
          categoryId: null,
        },
        select: { id: true, label: true, amount: true, date: true, accountId: true },
      }),
      this.prisma.category.findMany({
        where: { userId, id: { in: picked } },
        select: { id: true },
      }),
    ]);
    const stamps = new Map(txs.map((t) => [t.id, stampOf(t)]));
    const ours = new Set(categories.map((c) => c.id));
    const fresh = choices.filter((c) => stamps.get(c.id) === c.stamp);
    const kept = fresh.filter((c) => !c.categoryId).map((c) => c.id);
    const proposed = kept.length
      ? (await this.proposeCategories(userId, { ids: kept, locale }, true)).proposals
      : [];
    const corrected = fresh.flatMap((c) =>
      c.categoryId && ours.has(c.categoryId)
        ? [{ tx: { id: c.id }, categoryId: c.categoryId, categoryName: '' }]
        : [],
    );
    // `categoryId: null` again, so a row filed between the read above and this write keeps its category.
    const { categorized } = await this.fileUnder([...proposed, ...corrected], { categoryId: null });
    return { categorized, stale: choices.length - categorized };
  }

  /**
   * The category each scanned operation would be filed under, and what recognised it.
   * Without `create` nothing is written: a category the tree lacks comes back with a null id.
   */
  private async proposeCategories(userId: string, opts: AutoCategorizeScope, create: boolean) {
    const scope = normalizeLabel(opts.pattern?.trim() ?? '');
    const [candidates, rules] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          account: { userId, archivedAt: null },
          ...(opts.overwrite ? {} : { categoryId: null }),
          ...(opts.ids ? { id: { in: opts.ids } } : {}),
        },
        include: ROW_INCLUDE,
        orderBy: LIST_ORDER,
      }),
      this.prisma.categoryRule.findMany({
        where: { userId },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
        select: {
          pattern: true,
          categoryId: true,
          category: { select: { name: true, parent: { select: { name: true } } } },
        },
      }),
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
        name: r.category.parent
          ? `${r.category.parent.name} > ${r.category.name}`
          : r.category.name,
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
    for (const tx of txs) {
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
    where: Prisma.TransactionWhereInput,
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
      const res = await this.prisma.transaction.updateMany({
        where: { ...where, id: { in: ids } },
        data: { categoryId },
      });
      // Two keys can land on one category name, hence the sum.
      byCategory[name] = (byCategory[name] ?? 0) + res.count;
      categorized += res.count;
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
    const rows = await adoptSeedKeys(
      create
        ? this.prisma.category
        : { findMany: (args) => this.prisma.category.findMany(args), update: async () => {} },
      userId,
    );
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
              : await this.prisma.category
                  .create({
                    // Created with the key, so this happens once and no rename undoes it.
                    data: { userId, name: defaultName(locale, key), parentId: null, seedKey: key },
                    select: { id: true, name: true },
                  })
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
      const created = await this.prisma.category.create({
        data: { userId, name, parentId: top.id, seedKey: childKey },
        select: { id: true, name: true, parentId: true, seedKey: true },
      });
      byKey.set(childKey, created);
      nameById.set(created.id, created.name);
      resolved.set(pathKey, { id: created.id, label: `${top.label} > ${created.name}` });
    }
    return resolved;
  }
}

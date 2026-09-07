import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  foldForSearch,
  transactionSearchText,
  TRANSACTIONS_MAX_PAGE_SIZE,
  TRANSACTIONS_PAGE_SIZE,
  type TransactionDirection,
} from '@badlen/shared';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { matchCategory, normalizeLabel, type CategoryTarget } from './auto-categorize';
import { defaultName, seedKeyOf } from '../categories/default-taxonomy';
import { adoptSeedKeys, foldName } from '../categories/seed-keys';
import { suggestMerchantPattern } from './merchant-pattern';
import { msg } from '../common/errors';
import type { CreateTransactionDto, PatchTransactionDto } from './dto';

export interface AutoCategorizeResult {
  scanned: number;
  categorized: number;
  byCategory: Record<string, number>;
}

/** The rule a hand-filed operation suggests, and what accepting it would do. */
export interface RuleSuggestionResult {
  /**
   * The merchant read out of the label, or null when the label yields nothing usable.
   * Already folded the way the matcher folds, so it is offered as it will be stored.
   */
  pattern: string | null;
  /**
   * Uncategorized operations this pattern would file, the one being edited excluded.
   * Counted with the very predicate `autoCategorize` matches on, so the figure the
   * reader is shown is the number of rows that would actually move.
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
 * The `dedupHash` of a transaction entered by hand. It takes no argument, and that is the
 * whole design: this is NOT a content hash. It reads nothing off the row, it draws a
 * fresh random value, and two calls never agree.
 *
 * Why: `dedupKey` in @badlen/shared hashes date, amount and label, and the unique index
 * `(accountId, dedupHash)` on Transaction turns that into a refusal. Two coffees at 5
 * euros on the same day with the same label are a legitimate pair of operations to enter,
 * and a content hash makes the second one impossible to save. A value unique by
 * construction lets the pair through.
 *
 * The price, accepted knowingly: a hand-entered row is never deduplicated. Nothing can
 * match it, so importing the bank statement that carries the same real-world movement
 * will not recognise it and will create a second row for it. That is what allowing the
 * two coffees costs, and it was chosen over refusing them.
 *
 * Never read the result as a fingerprint: it says nothing about the row it names, and two
 * rows describing the same movement never share it. The `manual:` prefix is there so a
 * reader looking at the column can tell the two kinds of value apart on sight.
 *
 * The import answers the same question differently, and can: it sees a whole statement at
 * once, so it ranks identical lines within the batch (`batchDedupKeys`) and keeps a real
 * fingerprint. A single operation arrives alone, with no batch to be the second of, so
 * there is nothing here to rank against.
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
   * Every operation the filter matches, cursor or not. This is the number the page puts
   * beside its count, and the reason the route does not answer with a bare array: a slice
   * alone cannot tell a reader whether it is the whole table or the first 200 rows of it,
   * and a browser printing its length announces the slice as the table.
   */
  total: number;
}

/** What one page asks for. Everything is optional; the defaults are the whole first page. */
export interface TransactionPageQuery {
  accountId?: string;
  /**
   * Free text over the bank's label and the reader's own note. Both columns, because the
   * note is the one thing on the row a person wrote in order to find it again later, and a
   * search that read only the label would miss exactly what it was written for.
   */
  q?: string;
  /** A category and everything filed under it; see `categoryFamily`. */
  categoryId?: string;
  /** The operations nothing files. Never together with `categoryId`. */
  uncategorized?: boolean;
  /** Both ends inclusive; either one alone is a half-open window. */
  from?: string;
  to?: string;
  /** `in` for credits, `out` for debits, read off the sign of the amount. */
  direction?: TransactionDirection;
  limit?: number;
  /**
   * The row the caller already reached. The page resumes strictly behind it in the order
   * below, so it is a keyset and not an offset: rows written while a reader pages through
   * their history shift no window and duplicate no line.
   */
  after?: string;
}

/**
 * Newest first, and total. `id` last is what makes it total, and it is not decoration:
 * `date` alone ties on every operation of the same day and `createdAt` ties across a whole
 * `createMany`, which is how imported and seeded rows arrive. An order with ties leaves
 * Postgres free to return the tied rows in any order it likes, so paging through them
 * could show one line twice and never show another. The third key removes the ties.
 */
const LIST_ORDER: Prisma.TransactionOrderByWithRelationInput[] = [
  { date: 'desc' },
  { createdAt: 'desc' },
  { id: 'desc' },
];

/** The joins `toRow` reads. Every method that returns a row asks for exactly these. */
const ROW_INCLUDE = {
  category: { select: { id: true, name: true } },
  account: { select: { id: true, name: true } },
} as const;

/**
 * A persisted operation as `toRow` reads it. Structural rather than derived from the
 * Prisma types, so the amounts are only required to know how to print themselves: a
 * Decimal does, and so does the string a test hands over, and neither is ever coerced
 * through Number on the way out.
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

/** The three ordering keys of the row a cursor names. */
interface CursorRow {
  id: string;
  date: Date;
  createdAt: Date;
}

/**
 * How many rows one page really reads: what the caller asked for, held between one and the
 * ceiling. A caller asking for 5304 gets `TRANSACTIONS_MAX_PAGE_SIZE`, not 5304, and a
 * caller asking for nonsense gets one row rather than a query with a negative `take`.
 */
function pageSize(limit?: number): number {
  if (!limit || !Number.isFinite(limit)) return TRANSACTIONS_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(limit), 1), TRANSACTIONS_MAX_PAGE_SIZE);
}

/**
 * Strictly behind `at` in `LIST_ORDER`: an older day, or the same day earlier, or the same
 * instant with a smaller id. Written out as three alternatives because that is what a
 * lexicographic comparison on three descending keys is, and Prisma has no tuple
 * comparison to say it in one line.
 */
function behind(at: CursorRow): Prisma.TransactionWhereInput {
  return {
    OR: [
      { date: { lt: at.date } },
      { date: at.date, createdAt: { lt: at.createdAt } },
      { date: at.date, createdAt: at.createdAt, id: { lt: at.id } },
    ],
  };
}

/**
 * What a free-text search matches on, or nothing when the caller typed nothing.
 *
 * One column, `searchText`, which holds the bank's `label` and the reader's `note` folded
 * to no case and no accents (see `transactionSearchText` in @badlen/shared). Both texts,
 * because the note is not an extra: it exists so an operation can be found again months
 * later, and a search ignoring it would miss the one column written for being searched.
 *
 * The reader's term goes through the same function, which is the whole reason the fold
 * lives in the application and in one place: a stored form and a typed form folded by two
 * different pieces of code would disagree the day one of them changed, and here they
 * cannot. So `cafe`, `CAFE` and `café` all find `Café`.
 *
 * Why the fold is not the database's: `unaccent` would do it in SQL, and
 * `CREATE EXTENSION` needs superuser. A self-hosted Badlen on a managed Postgres, or on a
 * role that is not superuser, cannot install it, and a search that works here and silently
 * answers nothing there is worse than no accent folding at all.
 *
 * A term that folds away to nothing (a lone accent, a stray space) is dropped like a blank
 * one: `contains ''` matches every row, which is not what typing punctuation asks for.
 * Trimmed after the fold and not only before it, because the fold turns a separator into a
 * space: a lone `-` would otherwise arrive as `contains ' '` and return the whole table.
 */
function searchTerm(q: string | undefined): Prisma.TransactionWhereInput | null {
  const term = foldForSearch(q ?? '').trim();
  if (term === '') return null;
  return { searchText: { contains: term } };
}

/**
 * The period, as a half-open range on the `date` column.
 *
 * Both ends are inclusive days for the reader, and the upper one is written `lt` the
 * morning after rather than `lte` the day itself. Seeded and imported rows sit at midnight
 * so the two spellings agree today, but nothing in the schema says a `date` carries no
 * time, and an `lte` on the day would drop an operation stamped at noon on the last day of
 * the window the reader asked for.
 */
function period(from?: string, to?: string): Prisma.TransactionWhereInput | null {
  if (!from && !to) return null;
  const date: Prisma.DateTimeFilter = {};
  if (from) date.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) date.lt = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + 86_400_000);
  return { date };
}

/**
 * Money in or money out, read off the sign of the amount and nothing else.
 *
 * Not the `type` column: most imported rows carry none, so a filter reading it would hide
 * the majority of a statement behind an empty answer. An operation of exactly zero is
 * neither a credit nor a debit and appears under neither, which is the honest reading of
 * a sign that has none.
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
    date: t.date.toISOString().slice(0, 10),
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
   * One page of the list, with the size of the whole set alongside it.
   *
   * The limit stays: a reader with 5304 operations gets them a page at a time and not in
   * one answer. What the limit stopped being is silent, and that is the whole change.
   * `total` says how many there are, `after` asks for the next slice, and a caller that
   * passes neither gets exactly what this route has always returned, wrapped.
   *
   * A search narrows that set rather than the slice, and the difference is the point. The
   * term goes into the same `where` the count runs on, so `total` becomes how many
   * operations match, the pages walk the matches, and an operation at row 3000 is found by
   * the first page of a search. Filtering the rows already in hand would have been a few
   * lines in the browser and would have answered "nothing like that" about operations the
   * reader owns.
   *
   * Every filter is one more clause in that same `where`, so they combine rather than
   * replace each other and the count keeps meaning the same thing under all of them.
   */
  async page(userId: string, query: TransactionPageQuery = {}): Promise<TransactionPage> {
    const where = await this.filter(userId, query);
    const cursor = query.after ? await this.cursor(userId, query.after) : null;
    const [rows, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where: cursor ? { AND: [where, behind(cursor)] } : where,
        orderBy: LIST_ORDER,
        take: pageSize(query.limit),
        include: ROW_INCLUDE,
      }),
      // Counted on every page rather than once, so a reader whose import lands mid-read
      // sees the new figure on their next click instead of a stale one they cannot refresh.
      this.prisma.transaction.count({ where }),
    ]);
    return { rows: rows.map((t) => toRow(t)), total };
  }

  /**
   * Which operations one request counts as its own, filters included.
   *
   * One place rather than two, because the slice and the total have to be cut from the
   * same set: a `where` that reached `findMany` and not `count` would print a figure the
   * rows on screen contradict, which is the defect this route was repaired for one
   * paragraph up.
   *
   * The clauses are ANDed, so asking for a category and a period and a direction means all
   * three, and a reader can narrow without ever losing what they already asked for.
   */
  private async filter(
    userId: string,
    query: TransactionPageQuery,
  ): Promise<Prisma.TransactionWhereInput> {
    if (query.uncategorized && query.categoryId) {
      throw new BadRequestException(msg('transaction.categoryFilterConflict'));
    }
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException(msg('transaction.periodReversed'));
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
    return and.length === 1 ? and[0]! : { AND: and };
  }

  /**
   * A category and the sub-categories filed under it, as ids.
   *
   * A parent brings back its children, and that is a decision rather than a convenience.
   * The taxonomy has two levels: `Logement` exists so that `Eau`, `Énergie` and
   * `Assurance habitation` mean something, and an operation is filed under the leaf, never
   * under the parent as well. A parent filter that matched only rows carrying the parent's
   * own id would answer "three operations" to a reader whose housing costs are four
   * hundred lines under its children — a filter that hides exactly what it was opened to
   * show. The screen says so in as many words rather than leaving it to be discovered
   * (`transactions.filters.categoryHint`).
   *
   * One level of children and no recursion, because the schema allows no third
   * (`category.depthLimit`).
   *
   * An id belonging to somebody else, or to nobody, is refused rather than treated as a
   * filter matching nothing: the second answers "you own no such operation" to a question
   * that was never about the reader's operations.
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
   * Where the caller stopped, read off the row they name.
   *
   * The cursor travels as that row's id and the ordering keys are looked up here, so the
   * client never has to carry an opaque token or keep the three values in step with the
   * order this file chooses.
   *
   * An id nobody can find is a refusal and not an empty answer: ignoring it would return
   * the first page a second time, which a client appending pages turns into every row
   * shown twice. A row deleted between two pages lands here too, and the browser answers
   * it the way it answers any deletion, by refetching the list from the start.
   */
  private async cursor(userId: string, id: string): Promise<CursorRow> {
    const row = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: { id: true, date: true, createdAt: true },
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
   * An operation entered by hand, on one of the caller's own accounts.
   *
   * Two columns are set here and nowhere else:
   *
   * - `source` is 'manual', which is what the row will say forever: an edit never
   *   rewrites provenance.
   * - `dedupHash` comes from `manualDedupKey`, which hashes nothing. The unique index
   *   `(accountId, dedupHash)` would otherwise refuse a second identical line, and two
   *   coffees at 5 euros on the same day with the same label are a legitimate pair to
   *   enter. The accepted price is in that function's own comment: a hand-entered row is
   *   never deduplicated, so importing the statement that carries the same movement
   *   creates a second row for it.
   */
  async create(userId: string, input: CreateTransactionDto): Promise<TransactionRow> {
    const account = await this.prisma.account.findFirst({
      where: { id: input.accountId, userId },
      select: { id: true, currency: true },
    });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    await this.assertOwnedCategory(userId, input.categoryId ?? null);

    const note = trimmedNote(input.note);
    const created = await this.prisma.transaction.create({
      data: {
        accountId: account.id,
        date: new Date(input.date),
        // Decimal columns take the decimal string as it was typed; no Number() on the way.
        amount: input.amount,
        currency: input.currency ?? account.currency,
        label: input.label,
        type: input.type ?? null,
        fee: input.fee ?? null,
        tax: input.tax ?? null,
        categoryId: input.categoryId ?? null,
        note,
        // Folded here rather than at read time, so the operation is findable without
        // accents from the moment it is saved.
        searchText: transactionSearchText(input.label, note),
        source: 'manual',
        dedupHash: manualDedupKey(),
      },
      include: ROW_INCLUDE,
    });
    return toRow(created);
  }

  /**
   * Edit an operation, imported or not, through the seven columns PatchTransactionDto
   * carries. An absent key leaves its column alone; an explicit null clears the columns
   * that are allowed to stand empty. On `date`, `amount` and `label` a null never
   * arrives here: the form refuses it (see PatchTransactionDto), because those three are
   * NOT NULL and the two ways a null ends are a 500 from the column and, for `date`, a
   * silent move to the epoch.
   *
   * Four columns are missing from what this can reach. Three of them are rules, and this
   * is where those rules live; the fourth is not a rule and is named at the end.
   *
   * `dedupHash` is never recomputed. It was built from date, amount and label, so an
   * edit to any of the three would move it, and the next import of the same bank
   * statement would then fail to recognise the row it had created and would write it
   * again as a duplicate. Freezing it costs the field its meaning: past the first edit
   * the fingerprint no longer describes the row, it only identifies it, whatever its
   * name says. That trade was made deliberately, in favour of the re-import.
   *
   * `source` is never rewritten either. It records where the row came from, and an
   * imported line that a reader later corrected still came from that import.
   *
   * `accountId` is frozen for the same reason the fingerprint is, one level up: both the
   * unique index and every dedup lookup are the pair `(accountId, dedupHash)`, and the
   * gravestone a deletion leaves is keyed on that same pair. Move a row to another
   * account and the fingerprint it kept answers to nothing where it used to live, so the
   * next import of the statement it came from writes it a second time. The web form says
   * the same thing in its own words: moving an operation between accounts is a different
   * gesture, and it is not offered.
   *
   * `currency` is the fourth, and it is the one with no reason behind it. `create` takes
   * a currency and falls back to the account's, so a row can be born in one that this
   * method cannot change afterwards; the only correction available is to delete the row
   * and enter it again. That is a gap, not a rule: nothing here depends on the column
   * standing still, and it is written down so the next reader does not mistake the
   * silence for a decision.
   */
  async update(userId: string, id: string, patch: PatchTransactionDto): Promise<TransactionRow> {
    // The two searchable texts come back with the row, because `searchText` is folded from
    // both and an edit usually names only one of them: rebuilding it from the patch alone
    // would fold a note onto an empty label and lose the other half from the search.
    const tx = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: { id: true, label: true, note: true },
    });
    if (!tx) throw new NotFoundException(msg('transaction.notFound'));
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
    // Blank in, null out: a reader clearing the box means "no note", and there is one way
    // to store that. Otherwise the row would carry an empty string, which reads as a note
    // to every `!== null` in the codebase and prints as a blank line on screen.
    const note = patch.note !== undefined ? trimmedNote(patch.note) : tx.note;
    if (patch.note !== undefined) data.note = note;
    // Refolded whenever either searchable text moves, so a corrected label and a note
    // written a minute ago are both findable at once, without accents, on the next search.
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
   * Delete an operation, imported or not, for real, and leave a gravestone.
   *
   * The row goes; a DeletedTransaction carrying its account, its fingerprint and the
   * date takes its place. The import path is the only reader of that table, which is the
   * point: without it, the next import of the same statement would write the deleted
   * line straight back.
   *
   * Uniform, one code path, manual rows included. A manual fingerprint is unique by
   * construction so its gravestone can never match an import, which is harmless and
   * simpler than a special case here.
   *
   * A flag on Transaction was the other design and was rejected on a count: 30 call
   * sites across 12 services read transactions, each one would have needed to exclude
   * the flagged rows, and missing a single one leaves a deleted operation counting in a
   * money total with nothing to signal it.
   */
  async remove(userId: string, id: string): Promise<{ ok: true }> {
    const tx = await this.prisma.transaction.findFirst({
      where: { id, account: { userId } },
      select: { id: true, accountId: true, dedupHash: true },
    });
    if (!tx) throw new NotFoundException(msg('transaction.notFound'));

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
   * What filing this operation by hand could be worth on the rest of the account.
   *
   * Answers three things about one merchant: the pattern its label suggests, how many
   * other uncategorized operations that pattern would file, and whether the reader
   * already has a rule for it. Nothing is written; this is what the offer in the edit
   * dialog is built from, and the reader gets to see and change the pattern before any
   * of it becomes a rule.
   *
   * `pattern` overrides the derived one, which is how the count and the duplicate
   * check follow the field as the reader edits it. `excludeId` is the operation being
   * filed: it is still uncategorized in the database at this point, since the reader
   * has picked a category in the form and not yet saved, and counting it would make
   * the offer say "1 other" about the row on screen.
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

    // The same test `autoCategorize` runs, and deliberately not a database `contains`:
    // PostgreSQL folds no accents, so `LIKE` would count a different set of rows from
    // the one the application would go on to file.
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
   * Categorization in two layers. The user's personal CategoryRule rows (kept in
   * the DB, never shipped in code) are matched FIRST: a rule matches when the
   * normalized label contains the normalized pattern as a substring, and the
   * first matching rule (highest priority, then oldest) assigns its categoryId
   * directly. Labels left unmatched fall back to the generic keyword ruleset
   * (see auto-categorize.ts) whose category names are resolved (created if
   * needed). By default only touches uncategorized operations; `overwrite`
   * recategorizes everything. Groups by category and runs one updateMany per
   * batch.
   *
   * Only the second layer is held to the sign invariant, and the asymmetry is
   * deliberate: the generic ruleset guesses from a keyword nobody chose, while a
   * personal rule is a category the reader picked for a pattern they typed. Declining
   * to apply it would be the app overruling an explicit instruction, silently, with no
   * screen on which to say so.
   *
   * `pattern` narrows the scan to the operations that pattern matches, and nothing
   * else about the run changes: same rules, same order, same refusal to touch a row
   * that already has a category. It is what "file the three other RELAY lines as well"
   * asks for, and it asks for it through this one path rather than through a second
   * mechanism, so a merchant filed from the edit dialog and a merchant filed by the
   * Categories page button are filed by the same code.
   */
  async autoCategorize(
    userId: string,
    opts: { overwrite?: boolean; pattern?: string } = {},
  ): Promise<AutoCategorizeResult> {
    const scope = normalizeLabel(opts.pattern?.trim() ?? '');
    const [candidates, rules] = await Promise.all([
      this.prisma.transaction.findMany({
        where: {
          account: { userId },
          ...(opts.overwrite ? {} : { categoryId: null }),
        },
        select: { id: true, label: true, amount: true },
      }),
      this.prisma.categoryRule.findMany({
        where: { userId },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
        select: { pattern: true, categoryId: true },
      }),
    ]);

    // Narrowed in the application and not in the `where` above, for the reason the
    // count in `ruleSuggestion` is: PostgreSQL folds no accents, so a `contains` would
    // select a different set of rows from the one the matcher then reads.
    const txs = scope
      ? candidates.filter((t) => normalizeLabel(t.label).includes(scope))
      : candidates;

    // Precompute normalized patterns once, keeping priority order.
    const personalRules = rules
      .map((r) => ({ categoryId: r.categoryId, needle: normalizeLabel(r.pattern) }))
      .filter((r) => r.needle.length > 0);

    // Personal-rule matches carry a categoryId directly; generic matches carry the seed
    // key of a category, resolved (and created if needed) afterwards.
    const idsByCategoryId = new Map<string, string[]>();
    const idsByCategoryKey = new Map<string, string[]>();
    const targetByKey = new Map<string, CategoryTarget>();
    for (const tx of txs) {
      const normalized = normalizeLabel(tx.label);
      const rule = personalRules.find((r) => normalized.includes(r.needle));
      if (rule) {
        const list = idsByCategoryId.get(rule.categoryId);
        if (list) list.push(tx.id);
        else idsByCategoryId.set(rule.categoryId, [tx.id]);
        continue;
      }
      // The sign goes with the label: the generic ruleset refuses to file money out
      // under an income category, which the label alone cannot tell it (see
      // matchCategory). `toNumber` is safe here because only the sign is read.
      const target = matchCategory(tx.label, tx.amount.toNumber());
      if (!target) continue;
      // Keyed by the seed key of the path, since two parents can carry a child of the
      // same name. A key and not a label: what the reader reads is settled once the
      // categories are resolved, off the categories themselves.
      const key = seedKeyOf(target.parent, target.child);
      targetByKey.set(key, target);
      const list = idsByCategoryKey.get(key);
      if (list) list.push(tx.id);
      else idsByCategoryKey.set(key, [tx.id]);
    }

    const byCategory: Record<string, number> = {};
    let categorized = 0;

    // Generic ruleset: resolve keys to (existing or created) ids.
    if (idsByCategoryKey.size > 0) {
      const resolved = await this.resolveCategoryIds(userId, [...targetByKey.entries()]);
      for (const [key, ids] of idsByCategoryKey) {
        const category = resolved.get(key);
        if (!category) continue;
        const res = await this.prisma.transaction.updateMany({
          where: { id: { in: ids } },
          data: { categoryId: category.id },
        });
        // Counted under the name the categories actually carry, which is what the reader
        // is about to look at: a run that filed under a category they renamed says the
        // name they gave it. Two keys can land on one category, which is why this adds
        // up rather than assigns.
        byCategory[category.label] = (byCategory[category.label] ?? 0) + res.count;
        categorized += res.count;
      }
    }

    // Personal rules: look up names for reporting. Keyed by the same path the
    // generic branch reports, parent included, so a count under `Alimentation` says
    // which `Alimentation` it counted.
    if (idsByCategoryId.size > 0) {
      const cats = await this.prisma.category.findMany({
        where: { userId, id: { in: [...idsByCategoryId.keys()] } },
        select: { id: true, name: true, parent: { select: { name: true } } },
      });
      const nameById = new Map(
        cats.map((c) => [c.id, c.parent ? `${c.parent.name} > ${c.name}` : c.name]),
      );
      for (const [categoryId, ids] of idsByCategoryId) {
        const res = await this.prisma.transaction.updateMany({
          where: { id: { in: ids } },
          data: { categoryId },
        });
        const name = nameById.get(categoryId) ?? categoryId;
        byCategory[name] = (byCategory[name] ?? 0) + res.count;
        categorized += res.count;
      }
    }

    return { scanned: txs.length, categorized, byCategory };
  }

  /**
   * Resolves the categories a rule names, scoped to the user, and answers each one by
   * the seed key it was asked for: the id to file under, and the name to report it as.
   *
   * A rule names a key, never a label, and every recognition of an existing category
   * happens in `adoptSeedKeys` just above: by the time the lookups below run, every
   * category of this account that the tree can account for carries its key, including
   * the ones the reader renamed. The key is asked first and it is what decides.
   *
   * A name is asked afterwards, and only of a row that answers for no other family: at
   * the top a root nothing has identified, under it a child that is either unidentified
   * or already part of this same branch. That second question exists to stop this from
   * writing a name a sibling already holds, not to identify anything: a row that already
   * carries another family's key is not a candidate, whatever it is called. When the name
   * is held by such a row the target is simply not resolved, and the price is said rather
   * than hidden: while that row holds the name, the operations stay uncategorized on every
   * import. What the reader gets is an incompleteness they see on their screen and repair
   * in one gesture, instead of money filed where they would never look for it.
   *
   * What the refusal buys is not the same thing at the two storeys, and the difference is
   * written down here because it is not readable off the test:
   *
   * - At the root, the row's own key answers for it — `NON_EXPENSE_MATCH` reads a key off
   *   a row that hangs from nothing. Filing there takes those operations out of the donut,
   *   the budget and everything built on `isNonExpense` immediately, and hangs this
   *   branch's child off another family's parent for good.
   * - Under a parent, none of that happens today: the row answers through its parent,
   *   which is this family, so the euro stays a spend on every screen. The refusal is
   *   against the day the reader lifts that row back to the top level, which `patch`
   *   offers at any time — from then on its own key answers, and everything filed there
   *   leaves the spending figures with nothing on screen to say why.
   *
   * What that closes: renaming `Logement` to `Habitation` used to cut the link, and the
   * next run made a second `Logement` beside it and filled it. It also closes the other
   * half of the same defect, the one the create route already refused: the resolver used
   * to write `Logement` next to an existing `logement`, because it looked up by exact
   * name while `assertNameFree` compares folded. Nothing written here carries a name a
   * sibling already holds, and the comparison is `foldName`, the same one the create
   * route makes: `nameHeldBy` below is that route's rule, read rather than restated.
   *
   * A child the key does not find is created under its parent, on every run and under
   * every parent, which is what this did before the key existed and what it does again.
   * Nothing here asks whether the branch "already reached" this account: once a parent
   * carries part of the tree, that question can no longer tell a child the reader
   * deleted from a child that never existed here, so an account seeded from the ten
   * original flat names would file `Logement > Énergie` on the run that created it and
   * plain `Logement` on every run after. Two levels, always, is the only answer that
   * does not depend on when the reader imported what.
   *
   * The consequence is stated rather than hidden: a child the reader deleted comes back
   * on the next import. That is what the product did for months, it is not what this
   * change is about, and it is being answered separately.
   *
   * Two levels, never three. The lookup by key finds the category wherever it now sits,
   * and `patch` lets a top-level one move under another as long as it carries nothing,
   * so the row a key answers with can itself be a child. Hanging the rule's child off it
   * would write a third level, which `create` and `patch` both refuse and which nothing
   * downstream reads: the donut, the budget and the non-expense exclusion all look one
   * parent up and no further, so a third level is money that quietly stops being
   * counted. The operation is filed on that category itself instead.
   */
  private async resolveCategoryIds(
    userId: string,
    targets: [string, CategoryTarget][],
  ): Promise<Map<string, { id: string; label: string }>> {
    const rows = await adoptSeedKeys(this.prisma.category, userId);
    const byKey = new Map(rows.filter((r) => r.seedKey).map((r) => [r.seedKey!, r]));

    const resolved = new Map<string, { id: string; label: string }>();
    /**
     * The parents already answered in this run, found or created — and the ones that
     * came back with no answer at all, which is why `undefined` is a value here and not
     * a miss: a branch whose default name is held by another family's row is refused
     * once and stays refused for the rest of the run.
     */
    const parents = new Map<string, { id: string; label: string; root: boolean } | undefined>();

    /**
     * The row that already carries a name in that place, or nothing. The create route's
     * question, asked of the tree read above: a name it would refuse is one this must
     * not write either, and where it is taken the answer is the row that has it.
     */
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
      // The name is only ever asked of a root nothing has identified. A root already
      // carrying another family's key answers for that family, and this branch has no
      // claim on it: `undefined` here leaves the operations uncategorized.
      const named = keyed ? undefined : nameHeldBy(null, defaultName(key));
      const row = keyed ?? named;
      const answer =
        named && named.seedKey !== null
          ? undefined
          : row
            ? { id: row.id, label: labelOf(row), root: row.parentId === null }
            : await this.prisma.category
                .create({
                  // A key with no row and a free name is a branch this account does not
                  // have. It is created under the tree's own name, since there is no name
                  // of the reader's to keep, and with the key, so this happens once and no
                  // rename undoes it.
                  data: { userId, name: defaultName(key), parentId: null, seedKey: key },
                  select: { id: true, name: true },
                })
                .then((c) => ({ id: c.id, label: c.name, root: true }));
      parents.set(key, answer);
      return answer;
    };

    for (const [pathKey, target] of targets) {
      // The child first, and by its key wherever it now sits: a reader who moved
      // `Énergie` under a parent of their own moved it on purpose, and the electricity
      // bill belongs in the category they moved, not in a new one under the old parent.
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
      const name = defaultName(target.parent, target.child);
      const held = nameHeldBy(top.id, name);
      // Only a key of ANOTHER family disqualifies the row, and the difference with the
      // storey above is the whole point. Up there a name can only ever turn up another
      // family's key, since a root carrying this one would already have been found by
      // the key itself, so "any key at all" and "another family's key" are the same test.
      // Down here they are not: a child of this same family is the ordinary case — the
      // row the reader renamed, which is the gesture this whole change exists to respect
      // — and refusing it would leave the operations uncategorized on every import while
      // protecting nothing, since the row hangs under this parent and both halves of the
      // non-expense rule already answer for it through that parent. Lifting it back to
      // the root later changes nothing either: its key is this family's, so it goes on
      // answering the same. That is exactly what is not true of another family's key, and
      // it is the whole of what the refusal buys here — see the docblock above.
      //
      // The lesson, for the next rule that travels: a rule carried down one storey has to
      // be re-derived from its reason, not translated from its wording. What is
      // impossible above can be the ordinary case below.
      if (held?.seedKey && held.seedKey.split('/')[0] !== target.parent) continue;
      if (held) {
        resolved.set(pathKey, { id: held.id, label: `${top.label} > ${held.name}` });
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

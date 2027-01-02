import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { DB, type Db } from '../prisma/db';
import {
  countedTransactions,
  findInternalTransferIds,
  type CountedTransaction,
} from '../transactions/counted-transactions';
import {
  endOfUtcDay,
  firstOfMonthUtc,
  lastOfMonthUtc,
  monthKey,
  startOfUtcDay,
  subMonths,
  ymd,
} from '../common/date-utc';
import type {
  BudgetPeriod,
  BudgetQueryDto,
  BudgetResponse,
  BudgetWindow,
  RecurringRow,
  UpcomingRow,
} from './dto';
import { budgetFlow, computePeriod, isPaidBackSpending, savingsRateOf } from './budget-math';
import {
  LOOKBACK_MONTHS,
  detectRecurring,
  recurringSeries,
  type RecurringCharge,
} from './recurring';
import type { Locale } from '@badlen/shared';
import type { UserPreferences } from '../auth/auth.service';
import { msg } from '../common/errors';
import { toDecimal } from '../prisma/columns';

const DAY_MS = 86_400_000;
const UPCOMING_DAYS = 90;
const VARIABLE_DAYS = 90;

/** `months` after `d`, on the same day of the month or the month's last day. */
function addMonthsKeepDay(d: Date, months: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay)));
}

/** The checking accounts of a reader, and the scope one selection resolves to. */
interface CheckingScope {
  accounts: { id: string; name: string; institution: string | null }[];
  selected: string | null;
  scopedIds: string[];
}

@Injectable()
export class BudgetService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async build(
    userId: string,
    query: BudgetQueryDto,
    now: Date,
    locale: Locale = 'fr',
  ): Promise<BudgetResponse> {
    if (query.start && query.end && query.start > query.end) {
      throw new BadRequestException(msg('period.reversed'));
    }
    const window: BudgetWindow = query.window ?? '3m';
    const period = computePeriod(window, now, {
      start: query.start,
      end: query.end,
      monthAligned: query.monthAligned === 'true',
    });

    const {
      accounts: checking,
      selected,
      scopedIds,
    } = await this.checkingScope(userId, query.accountId);
    const txs = await this.counted(userId, scopedIds, period);

    const flow = budgetFlow(txs, period, now, locale);

    const user = await this.db.orm.public.User.where({ id: userId }).select('preferences').first();
    const dismissed = (user?.preferences as UserPreferences | null)?.dismissedRecurring ?? [];
    const recurring = await this.findRecurring(userId, scopedIds, period, now, new Set(dismissed));
    const { upcoming, dailyVariable } = await this.findUpcoming(scopedIds, now, new Set(dismissed));

    return {
      period: { start: ymd(period.start), end: ymd(period.end) },
      accounts: checking.map((a) => ({ id: a.id, name: a.name, institution: a.institution })),
      accountId: selected,
      ...flow,
      recurring,
      dismissedRecurring: dismissed,
      upcoming,
      dailyVariable,
    };
  }

  /**
   * What the recurring series of the scoped accounts say comes next, over `UPCOMING_DAYS`.
   *
   * Categories exclude nothing here: a standing order to a savings account is not spending,
   * but it does leave the checking account. A transfer between two scoped accounts leaves
   * nothing, so both of its legs go.
   */
  private async findUpcoming(
    scopedIds: string[],
    now: Date,
    dismissed: ReadonlySet<string>,
  ): Promise<{ upcoming: UpcomingRow[]; dailyVariable: string }> {
    if (scopedIds.length === 0) return { upcoming: [], dailyVariable: '0.00' };
    const today = startOfUtcDay(now);
    const from = subMonths(today, LOOKBACK_MONTHS);
    const rows = (
      await this.db.orm.public.Transaction.where((t) => t.accountId.in(scopedIds))
        .where((t) => t.date.gte(from))
        .select('id', 'accountId', 'date', 'amount', 'label')
        .all()
    ).map((r) => ({ ...r, amount: toDecimal(r.amount) }));
    // Paired on the scope alone, on purpose: a leg whose other half is outside it did leave.
    const internal = findInternalTransferIds(rows);
    const lines = rows.filter((r) => !internal.has(r.id));
    const charges = (sign: 1 | -1) =>
      lines
        .filter((l) => (sign > 0 ? l.amount.gt(0) : l.amount.lt(0)))
        .map((l) => ({ date: l.date, amount: l.amount.abs(), label: l.label }));
    const outflows = charges(-1);
    const side = (sign: 1 | -1, list: RecurringCharge[]) =>
      recurringSeries(list, endOfUtcDay(now), dismissed)
        .filter((s) => !s.row.dismissed)
        .map((s) => ({ ...s, sign }));
    const horizon = today.getTime() + UPCOMING_DAYS * DAY_MS;
    const out: UpcomingRow[] = [];
    const series = [...side(1, charges(1)), ...side(-1, outflows)];
    // What the series do not cover still leaves: the last 90 days of other outflows, per day.
    const covered = new Set(series.flatMap((s) => s.charges));
    const since = today.getTime() - VARIABLE_DAYS * DAY_MS;
    const variable = outflows
      .filter((c) => c.date.getTime() >= since && !covered.has(c))
      .reduce((sum, c) => sum.plus(c.amount), new Decimal(0))
      .div(VARIABLE_DAYS);
    for (const { row: r, charges: own, sign } of series) {
      const last = startOfUtcDay(new Date(Math.max(...own.map((c) => c.date.getTime()))));
      for (let k = 1; k < 400; k++) {
        const next =
          r.cycle === 0
            ? new Date(last.getTime() + 7 * k * DAY_MS)
            : addMonthsKeepDay(last, r.cycle * k);
        if (next.getTime() > horizon) break;
        // A charge already late by more than a week is not promised for tomorrow.
        if (next.getTime() < today.getTime() - 7 * DAY_MS) continue;
        const due = next.getTime() < today.getTime() ? today : next;
        out.push({
          date: ymd(due),
          label: r.label,
          amount: new Decimal(r.amount).mul(sign).toFixed(2),
          cycle: r.cycle,
        });
      }
    }
    out.sort((a, b) => a.date.localeCompare(b.date) || Number(a.amount) - Number(b.amount));
    return { upcoming: out, dailyVariable: variable.toFixed(2) };
  }

  /**
   * The recurring commitments on the scoped accounts, read over their own window.
   *
   * That window is `LOOKBACK_MONTHS` back from the end of the displayed period rather
   * than the displayed period itself, and it is the whole point of this method existing:
   * the web app opens `/budget` on the one-month chip, a month cannot show a
   * cadence, and reading recurrence off the chart's window is what made the card say
   * "no recurring expense detected" to an account holding eighteen months of them. What
   * the reader is looking at decides what the totals cover; it does not decide what a
   * subscription is.
   *
   * The end is clamped to today for the reason `averagingWindow` clamps it: a
   * month-aligned period runs to the end of the current month, and a charge cannot be
   * called stale for not having happened yet.
   *
   * The exclusions are the ones the totals use, applied again over this wider window: a
   * standing order between the reader's own accounts is not an expense here either,
   * whether it was caught by its category or by the pairing heuristic.
   */
  private async findRecurring(
    userId: string,
    scopedIds: string[],
    period: BudgetPeriod,
    now: Date,
    dismissed: ReadonlySet<string>,
  ): Promise<RecurringRow[]> {
    if (scopedIds.length === 0) return [];
    const today = endOfUtcDay(now);
    const end = period.end.getTime() < today.getTime() ? period.end : today;
    const lookback: BudgetPeriod = { start: startOfUtcDay(subMonths(end, LOOKBACK_MONTHS)), end };

    const rows = await this.counted(userId, scopedIds, lookback, { outflowsOnly: true });
    const charges: RecurringCharge[] = rows.map((tx) => ({
      date: tx.date,
      amount: tx.amount.abs(),
      label: tx.label,
    }));
    return detectRecurring(charges, end, dismissed);
  }

  /**
   * The checking accounts of a reader, and what one selection on the page resolves to.
   *
   * A specific `accountId` only counts if it is one of those accounts. Anything else
   * falls back to all of them rather than to none, whether it is absent because the page
   * is showing every account or stale or another reader's, so a parameter nobody can
   * make sense of never empties the page.
   */
  private async checkingScope(userId: string, accountId?: string): Promise<CheckingScope> {
    const accounts = await this.db.orm.public.Account.where({ userId, type: 'checking' })
      .orderBy((a) => a.name.asc())
      .select('id', 'name', 'institution')
      .all();
    const selected = accountId && accounts.some((a) => a.id === accountId) ? accountId : null;
    return { accounts, selected, scopedIds: selected ? [selected] : accounts.map((a) => a.id) };
  }

  /**
   * Which of this reader's operations count, on the scope the page has resolved and over
   * this period. One line, and deliberately so: the rule itself, both halves of it, lives
   * in `countedTransactions`, shared with every other reading that answers "what does
   * this reader spend". Three readings sit on it here: `build` (the cards, the two
   * breakdowns and the cash-flow diagram), `findRecurring` (the monthly commitments) and
   * `series` (the trend chart). A chart answering the question its own way is what makes
   * one month read 2 600 / 1 320 on the cards and 3 100 / 1 820 on the chart.
   */
  private counted(
    userId: string,
    scopedIds: string[],
    period: BudgetPeriod,
    opts: { outflowsOnly?: boolean } = {},
  ): Promise<CountedTransaction[]> {
    return countedTransactions(this.db, userId, {
      accountIds: scopedIds,
      from: period.start,
      to: period.end,
      ...opts,
    });
  }

  /**
   * Monthly cashflow trend over the last `months` months: income, expenses and savings
   * rate per month, on the same accounts and under the same exclusions as the cards
   * above it: both read `countedTransactions`, which is where that is decided.
   *
   * `accountId` is the page's account selector, and it is passed through for the reason
   * the exclusions are shared: the cards and the chart sit one under the other on the
   * same screen, so a chart that kept answering for every account while the cards
   * narrowed to one was contradicting them in the reader's field of view.
   *
   * The period runs to the end of the current month rather than being left open. That
   * drops nothing, since a point beyond the current month has no bucket to land in, and
   * a bounded period is what the transfer pairing needs to be asked over.
   */
  async series(
    userId: string,
    months = 24,
    now: Date = new Date(),
    accountId?: string,
  ): Promise<{ month: string; income: number; expenses: number; savingsRate: number }[]> {
    const { scopedIds } = await this.checkingScope(userId, accountId);
    if (scopedIds.length === 0) return [];
    const period: BudgetPeriod = {
      start: firstOfMonthUtc(subMonths(now, months - 1)),
      end: lastOfMonthUtc(now),
    };
    const txs = await this.counted(userId, scopedIds, period);
    const agg = new Map<string, { income: Decimal; expenses: Decimal; refunds: Decimal }>();
    for (let i = 0; i < months; i++) {
      agg.set(monthKey(firstOfMonthUtc(subMonths(now, months - 1 - i))), {
        income: new Decimal(0),
        expenses: new Decimal(0),
        refunds: new Decimal(0),
      });
    }
    for (const tx of txs) {
      const bucket = agg.get(monthKey(tx.date));
      if (!bucket) continue;
      if (tx.amount.gt(0)) {
        // Same rule as the cards: a refund of spending is not income.
        if (isPaidBackSpending(tx.leafSeedKey)) bucket.refunds = bucket.refunds.plus(tx.amount);
        else bucket.income = bucket.income.plus(tx.amount);
      } else bucket.expenses = bucket.expenses.plus(tx.amount.abs());
    }
    return [...agg.entries()].map(([month, bucket]) => {
      const expenses = Decimal.max(0, bucket.expenses.minus(bucket.refunds));
      return {
        month,
        income: Number(bucket.income.toFixed(2)),
        expenses: Number(expenses.toFixed(2)),
        savingsRate: savingsRateOf(bucket.income, expenses),
      };
    });
  }
}

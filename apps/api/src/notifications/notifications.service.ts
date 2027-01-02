import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { projectBalance, type Locale } from '@badlen/shared';
import { DB, type Db } from '../prisma/db';
import { MailService } from '../mail/mail.service';
import { BudgetService } from '../budget/budget.service';
import { ValuationService } from '../accounts/valuation.service';
import { BankSyncService } from '../bank-sync/bank-sync.service';
import { countedTransactions } from '../transactions/counted-transactions';
import { msg, msgWith } from '../common/errors';
import { storedLocale } from '../common/request-locale';
import { toJson } from '../common/json';
import { ymd } from '../common/date-utc';
import {
  TargetBlocked,
  Refused,
  Unreachable,
  deliver,
  parseTarget,
  type Outgoing,
} from './deliver';
import * as compose from './compose';
import type { Note } from './compose';
import {
  pruneSent,
  publicSettings,
  readNotifications,
  type Channel,
  type NotificationSettings,
  type StoredNotifications,
} from './settings';

const DAY = 86_400_000;
const BANK_WARNING_DAYS = 14;
// A first read of a bank brings its whole history at once; only this long ago counts as news.
const NEWS_DAYS = 7;
const MAX_BIG_PER_RUN = 5;
const MONTH_SUMMARY_UNTIL_DAY = 7;

interface Recipient {
  id: string;
  email: string;
  preferences: unknown;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
    private readonly budget: BudgetService,
    private readonly valuation: ValuationService,
    private readonly bankSync: BankSyncService,
  ) {}

  async get(userId: string): Promise<NotificationSettings> {
    const user = await this.recipient(userId);
    return publicSettings(readNotifications(user.preferences));
  }

  async save(userId: string, input: NotificationSettings): Promise<NotificationSettings> {
    const user = await this.recipient(userId, true);
    if (input.channel !== 'email' && (input.active || input.target.trim())) {
      this.target(input.channel, input.target);
    }
    const stored = readNotifications(user.preferences);
    const next: StoredNotifications = {
      ...input,
      target: input.target.trim(),
      // Turning it on starts the watch for large expenses from now, not from an old mark.
      since: stored.active && stored.since ? stored.since : new Date().toISOString(),
      sent: stored.sent,
    };
    await this.write(user, next);
    return publicSettings(next);
  }

  /** Sends one message through the channel as the screen shows it, saved or not. */
  async test(userId: string, channel: Channel, target: string): Promise<void> {
    const user = await this.recipient(userId, true);
    const locale = storedLocale(user);
    await this.send(user, channel, channel === 'email' ? '' : target, {
      event: 'test',
      title: msg('notifications.testTitle', locale),
      message: msg('notifications.testBody', locale),
    });
  }

  @Cron('0 7 * * *', { waitForCompletion: true })
  async morning(now: Date = new Date()): Promise<void> {
    const users = await this.db.orm.public.User.where({ isDemo: false })
      .select('id', 'email', 'preferences')
      .all();
    for (const user of users) {
      if (!readNotifications(user.preferences).active) continue;
      try {
        await this.runFor(user, now);
      } catch (err) {
        this.logger.warn(`notifications for one account failed: ${(err as Error).name}`);
      }
    }
  }

  async runFor(user: Recipient, now: Date): Promise<void> {
    const s = readNotifications(user.preferences);
    if (!s.active) return;
    const locale = storedLocale(user);
    const today = ymd(now);
    const { notes, resolved } = await this.collect(user.id, s, locale, now);
    const sent = { ...s.sent };
    for (const key of resolved) delete sent[key];
    const taken = new Set<string>();
    const wanted = notes.filter((n) => {
      if (!s.events[n.event] || sent[n.key] || taken.has(n.key)) return false;
      taken.add(n.key);
      return true;
    });
    let delivered = true;
    for (const note of wanted) {
      try {
        await this.send(user, s.channel, s.target, {
          event: note.event,
          title: note.title,
          message: note.body,
        });
      } catch (err) {
        this.logger.warn(`a notification was not delivered: ${(err as Error).name}`);
        delivered = false;
        break;
      }
      sent[note.key] = today;
    }
    // A failed run keeps the old mark, so a large expense it could not announce is offered again.
    await this.remember(user.id, delivered ? now.toISOString() : s.since, pruneSent(sent));
  }

  /** Every message the data justifies today, and the memory keys whose condition no longer holds. */
  private async collect(
    userId: string,
    s: StoredNotifications,
    locale: Locale,
    now: Date,
  ): Promise<{ notes: Note[]; resolved: string[] }> {
    const notes: Note[] = [];
    const resolved: string[] = [];
    const todayMs = Date.parse(ymd(now));

    if (s.events.bank || s.events.sync) {
      const { accounts } = await this.bankSync.status(userId);
      for (const a of accounts) {
        if (!a.linked) continue;
        const bank = a.bank?.name ?? '';
        if (a.validUntil) {
          const daysLeft = Math.round((Date.parse(a.validUntil.slice(0, 10)) - todayMs) / DAY);
          if (daysLeft <= BANK_WARNING_DAYS && daysLeft >= -3) {
            notes.push(
              compose.bankExpiry({ id: bank, bank, validUntil: a.validUntil, daysLeft }, locale),
            );
          }
        }
        if (a.failure) {
          notes.push(compose.readFailed({ bank, ...a.failure }, locale));
        }
      }
    }

    if (s.events.low || s.events.price) {
      const page = await this.budget.build(userId, { window: '1y' }, now, locale);
      if (s.events.low) {
        const start = await this.checkingBalance(userId);
        if (start !== null) {
          const { points } = projectBalance(
            page.upcoming,
            Number(page.dailyVariable),
            start,
            30,
            now,
          );
          const under = points.find((p) => p.balance < s.lowBalance);
          if (!under) resolved.push('low');
          else {
            notes.push(
              compose.lowBalance(
                { first: under.day, balance: under.balance, threshold: s.lowBalance },
                s.amounts,
                locale,
              ),
            );
          }
        }
      }
      for (const r of page.recurring) {
        const news = r.changedOn && todayMs - Date.parse(r.changedOn) <= NEWS_DAYS * DAY;
        if (r.previous && news && !r.dismissed) {
          notes.push(compose.priceChange({ ...r, previous: r.previous }, s.amounts, locale));
        }
      }
    }

    // Looked at once: with no earlier run there is no "new" yet, so the first run only sets the mark.
    if (s.events.big && s.since) {
      notes.push(...(await this.bigExpenses(userId, s, locale, now)));
    }

    if (s.events.month && now.getUTCDate() <= MONTH_SUMMARY_UNTIL_DAY) {
      const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
      const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
      if (!s.sent[`month:${ymd(first).slice(0, 7)}`]) {
        const page = await this.budget.build(
          userId,
          { window: 'custom', start: ymd(first), end: ymd(last) },
          now,
          locale,
        );
        notes.push(
          compose.monthSummary(
            {
              month: ymd(first).slice(0, 7),
              income: page.income,
              expenses: page.expenses,
              savingsRate: page.savingsRate,
            },
            s.amounts,
            locale,
          ),
        );
      }
    }
    return { notes, resolved };
  }

  private async checkingBalance(userId: string): Promise<number | null> {
    const { accounts } = await this.valuation.computeForUser(userId);
    const checking = accounts.filter((a) => a.type === 'checking' && !a.archived);
    if (checking.length === 0) return null;
    return checking.reduce((sum, a) => sum + Number(a.valueEur), 0);
  }

  private async bigExpenses(
    userId: string,
    s: StoredNotifications,
    locale: Locale,
    now: Date,
  ): Promise<Note[]> {
    const since = new Date(s.since!);
    const counted = await countedTransactions(this.db, userId, {
      from: new Date(now.getTime() - NEWS_DAYS * DAY),
      to: now,
      outflowsOnly: true,
    });
    const big = counted.filter((t) => t.amount.abs().gte(s.bigExpense));
    if (big.length === 0) return [];
    const fresh = await this.db.orm.public.Transaction.where((t) => t.id.in(big.map((t) => t.id)))
      .where((t) => t.createdAt.gt(since))
      .select('id')
      .all();
    const ids = new Set(fresh.map((t) => t.id));
    return big
      .filter((t) => ids.has(t.id))
      .slice(0, MAX_BIG_PER_RUN)
      .map((t) =>
        compose.bigExpense(
          { id: t.id, amount: t.amount.abs().toFixed(2), label: t.label },
          s.amounts,
          locale,
        ),
      );
  }

  private target(channel: Channel, raw: string): URL {
    try {
      const url = parseTarget(channel, raw);
      if (url) return url;
    } catch (err) {
      if (err instanceof TargetBlocked)
        throw new BadRequestException(msg('notifications.targetBlocked'));
      throw err;
    }
    throw new BadRequestException(
      raw.trim() ? msg('notifications.targetInvalid') : msg('notifications.targetMissing'),
    );
  }

  private async send(
    user: Recipient,
    channel: Channel,
    target: string,
    out: Outgoing,
  ): Promise<void> {
    if (channel === 'email') {
      const sent = await this.mail.send({ to: user.email, subject: out.title, text: out.message });
      if (!sent) throw new BadGatewayException(msg('notifications.noMail'));
      return;
    }
    const url = this.target(channel, target);
    try {
      await deliver(channel, url, out);
    } catch (err) {
      if (err instanceof TargetBlocked)
        throw new BadRequestException(msg('notifications.targetBlocked'));
      if (err instanceof Refused) {
        throw new BadGatewayException(msgWith('notifications.refused', String(err.status)));
      }
      if (err instanceof Unreachable)
        throw new BadGatewayException(msg('notifications.unreachable'));
      throw err;
    }
  }

  private async recipient(userId: string, writing = false): Promise<Recipient> {
    const user = await this.db.orm.public.User.where({ id: userId })
      .select('id', 'email', 'preferences', 'isDemo')
      .first();
    if (!user) throw new ForbiddenException();
    if (writing && user.isDemo) throw new ForbiddenException(msg('notifications.demo'));
    return user;
  }

  /** Writes only the job's memory onto the settings as they stand now, so a save made during the run survives. */
  private async remember(
    userId: string,
    since: string | undefined,
    sent: Record<string, string>,
  ): Promise<void> {
    const fresh = await this.db.orm.public.User.where({ id: userId }).select('preferences').first();
    const current = (fresh?.preferences as Record<string, unknown> | null) ?? {};
    const settings = readNotifications(current);
    await this.db.orm.public.User.where({ id: userId }).updateAll({
      preferences: toJson({ ...current, notifications: { ...settings, since, sent } }),
    });
  }

  private async write(user: Recipient, next: StoredNotifications): Promise<void> {
    const fresh = await this.db.orm.public.User.where({ id: user.id })
      .select('preferences')
      .first();
    const current = (fresh?.preferences as Record<string, unknown> | null) ?? {};
    await this.db.orm.public.User.where({ id: user.id }).updateAll({
      preferences: toJson({ ...current, notifications: next }),
    });
  }
}

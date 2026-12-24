import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  DONATION_ALLOWANCE_RENEWAL_YEARS,
  FULL_RATE_AGE,
  MAJORITY_AGE,
  PROPERTY_GAIN_EXEMPT_YEARS,
  SUGGESTION_FLOORS,
  SUGGESTIONS_PER_PAGE,
  horizonDate,
  isRealDay,
  legalRetirementAge,
  lifeEventShape,
  taxMaturityDate,
  timelineCategoryOf,
  type DatePrecision,
  type SuggestionCursor,
  type TimelineItem,
  type TimelineResponse,
  type TimelineSource,
  type TimelineSuggestionPage,
} from '@badlen/shared';
import { and } from '@prisma/orm-postgres/orm-client';
import { DB, type Db } from '../prisma/db';
import { countedTransactions } from '../transactions/counted-transactions';
import { ymd } from '../common/date-utc';
import { msg } from '../common/errors';
import type { UserPreferences } from '../auth/auth.service';
import type { Situation } from '../profile/profile.service';
import type { LifeEventDto } from './dto';

interface Draft {
  key: string;
  type: string;
  date: Date;
  precision?: DatePrecision;
  approximate?: boolean;
  end?: Date | null;
  endPrecision?: DatePrecision;
  ongoing?: boolean;
  name?: string | null;
  note?: string | null;
  age?: number | null;
  source: TimelineSource;
  accountId?: string | null;
  onCharts?: boolean;
}

const SUGGESTION_NEAR_MS = 31 * 86_400_000;

/** `birth` plus whole years, on the same day. */
function atAge(birth: Date, years: number): Date {
  const d = new Date(birth);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
}

/**
 * The reader's timeline, assembled on every read from what their accounts, loans, goals and
 * profile already date. Nothing derived is stored: a copy would drift at the first
 * corrected `openedAt`.
 */
@Injectable()
export class TimelineService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async build(userId: string): Promise<TimelineResponse> {
    const [user, accounts, goals, events] = await Promise.all([
      this.db.orm.public.User.where({ id: userId })
        .select('firstName', 'investorProfile', 'preferences')
        .first(),
      this.db.orm.public.Account.where({ userId })
        .select(
          'id',
          'name',
          'type',
          'institution',
          'openedAt',
          'archivedAt',
          'realEstateKind',
          'address',
          'loanTermMonths',
        )
        .all(),
      this.db.orm.public.Goal.where({ userId, kind: 'project' })
        .where((g) => g.horizonMonths.isNotNull())
        .select('id', 'name', 'horizonMonths', 'createdAt')
        .all(),
      this.db.orm.public.LifeEvent.where({ userId }).all(),
    ]);

    const drafts: Draft[] = [];
    const situation = (user?.investorProfile as Situation | null) ?? {};
    const birthDate =
      situation.birthDate && isRealDay(situation.birthDate) ? situation.birthDate : null;

    if (birthDate) {
      const birth = new Date(`${birthDate}T00:00:00.000Z`);
      drafts.push({
        key: 'profile:birth',
        type: 'family.birth',
        date: birth,
        note: user?.firstName ?? null,
        source: 'profile',
      });
      // Someone already retired has no date ahead of them to show.
      if (situation.pro !== 'retraite') {
        const age = situation.retirementAge ?? legalRetirementAge(birth.getUTCFullYear());
        // A retirement the reader dated themselves replaces the one their age gives.
        if (age !== null && !events.some((e) => e.type === 'work.retirement')) {
          drafts.push({
            key: 'profile:retirement',
            type: 'work.retirement',
            date: atAge(birth, age),
            precision: 'month',
            approximate: true,
            age,
            source: 'profile',
          });
        }
        drafts.push({
          key: 'profile:full_rate',
          type: 'work.full_rate',
          date: atAge(birth, FULL_RATE_AGE),
          precision: 'month',
          age: FULL_RATE_AGE,
          source: 'profile',
        });
      }
    }

    for (const a of accounts) {
      if (!a.openedAt) continue;
      const base = { name: a.name, accountId: a.id };
      if (a.type === 'loan') {
        const end =
          a.archivedAt ?? (a.loanTermMonths ? horizonDate(a.loanTermMonths, a.openedAt) : null);
        drafts.push({
          ...base,
          key: `account:${a.id}:loan`,
          type: 'credit.loan',
          date: a.openedAt,
          end,
          endPrecision: a.archivedAt ? 'day' : 'month',
          ongoing: end === null,
          source: 'loan',
        });
        continue;
      }
      const property = a.type === 'real_estate' && a.realEstateKind !== 'scpi';
      drafts.push({
        ...base,
        key: `account:${a.id}:opened`,
        type: property
          ? 'housing.purchase'
          : a.type === 'object'
            ? 'purchase.other'
            : 'account.opened',
        date: a.openedAt,
        note: property ? a.address : a.institution,
        source: property ? 'property' : 'account',
      });
      if (a.archivedAt) {
        drafts.push({
          ...base,
          key: `account:${a.id}:closed`,
          type: property ? 'housing.sale' : 'account.closed',
          date: a.archivedAt,
          source: property ? 'property' : 'account',
        });
      }
      // A property other than the home: its gain leaves income tax, then social levies.
      if (property && a.realEstateKind !== 'residence_principale' && !a.archivedAt) {
        for (const [tax, years] of Object.entries(PROPERTY_GAIN_EXEMPT_YEARS)) {
          drafts.push({
            ...base,
            key: `account:${a.id}:gain:${tax}`,
            type: `tax.property_gain_${tax === 'incomeTax' ? 'income' : 'social'}`,
            date: atAge(a.openedAt, years),
            source: 'property',
          });
        }
      }
      const mature = taxMaturityDate(a.type, a.openedAt);
      // Closed before its threshold, an envelope never reaches it.
      if (mature && !(a.archivedAt && a.archivedAt < mature)) {
        drafts.push({
          ...base,
          key: `account:${a.id}:tax`,
          type: `tax.${a.type}`,
          date: mature,
          source: 'account',
        });
      }
    }

    for (const g of goals) {
      drafts.push({
        key: `goal:${g.id}`,
        type: 'goal.due',
        date: horizonDate(g.horizonMonths!, g.createdAt),
        precision: 'month',
        name: g.name,
        source: 'goal',
      });
    }

    for (const e of events) {
      drafts.push({
        key: `event:${e.id}`,
        type: e.type,
        date: e.startsOn,
        precision: e.precision as DatePrecision,
        approximate: e.approximate,
        end: e.endsOn,
        endPrecision: (e.endPrecision ?? undefined) as DatePrecision | undefined,
        ongoing: lifeEventShape(e.type) === 'period' && e.endsOn === null,
        note: e.note,
        source: 'stated',
        accountId: e.accountId,
        onCharts: e.onCharts,
      });
      // What a stated event dates further on: a child's majority, a donation's allowance back.
      const after =
        e.type === 'family.child_birth'
          ? { type: 'family.majority', years: MAJORITY_AGE }
          : e.type === 'family.donation'
            ? { type: 'family.donation_renewal', years: DONATION_ALLOWANCE_RENEWAL_YEARS }
            : null;
      if (after) {
        drafts.push({
          key: `event:${e.id}:${after.type}`,
          type: after.type,
          date: atAge(e.startsOn, after.years),
          precision: e.precision as DatePrecision,
          approximate: e.approximate,
          note: e.note,
          source: 'event',
        });
      }
    }

    const prefs = user?.preferences as UserPreferences | null;
    const hidden = new Set(prefs?.hiddenTimeline ?? []);
    const items: TimelineItem[] = drafts.map((d) => ({
      key: d.key,
      type: d.type,
      category: timelineCategoryOf(d.type),
      date: ymd(d.date),
      precision: d.precision ?? 'day',
      approximate: d.approximate ?? false,
      end: d.end ? ymd(d.end) : null,
      endPrecision: d.end ? (d.endPrecision ?? 'day') : null,
      ongoing: d.ongoing ?? false,
      name: d.name ?? null,
      note: d.note ?? null,
      age: d.age ?? null,
      source: d.source,
      accountId: d.accountId ?? null,
      onCharts: d.onCharts ?? true,
      hidden: hidden.has(d.key),
    }));
    items.sort((x, y) => x.date.localeCompare(y.date));
    const offered = await this.suggestions(userId, events, prefs?.dismissedSuggestions ?? []);
    return { birthDate, items, ...offered };
  }

  /** A page of suggestions past the first, which every timeline already carries. */
  async suggestionPage(userId: string, cursor: SuggestionCursor): Promise<TimelineSuggestionPage> {
    const [user, events] = await Promise.all([
      this.db.orm.public.User.where({ id: userId }).select('preferences').first(),
      this.db.orm.public.LifeEvent.where({ userId }).select('startsOn').all(),
    ]);
    const prefs = user?.preferences as UserPreferences | null;
    return this.suggestions(userId, events, prefs?.dismissedSuggestions ?? [], cursor);
  }

  /**
   * The largest one-off expenses, as candidates for "Gros achats", a page at a time. One-off:
   * a label that comes back (a yearly tax, a rent) is a habit, not an event. Nothing within a
   * month of something the reader already stated is offered again, and one they called not
   * notable gives its place to the next. Once the expenses above a floor run out, the next
   * page starts on those above the floor below.
   */
  private async suggestions(
    userId: string,
    events: { startsOn: Date }[],
    dismissed: string[],
    { skip, floor }: SuggestionCursor = { skip: 0, floor: SUGGESTION_FLOORS[0] },
  ): Promise<TimelineSuggestionPage> {
    const spent = await countedTransactions(this.db, userId, { outflowsOnly: true });
    const seen = new Map<string, number>();
    for (const tx of spent) seen.set(tx.label, (seen.get(tx.label) ?? 0) + 1);
    const set = new Set(dismissed);
    const starts = events.map((e) => e.startsOn.getTime()).sort((a, b) => a - b);
    // The first event after d minus the margin is the only one that can be near d.
    const near = (d: Date) => {
      const from = d.getTime() - SUGGESTION_NEAR_MS;
      let lo = 0;
      let hi = starts.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (starts[mid]! > from) hi = mid;
        else lo = mid + 1;
      }
      return lo < starts.length && starts[lo]! < d.getTime() + SUGGESTION_NEAR_MS;
    };
    const above = (eur: number) =>
      spent.filter((tx) => tx.amount.lte(-eur) && seen.get(tx.label) === 1 && !near(tx.date));
    const offered = above(floor)
      .filter((tx) => !set.has(tx.id))
      .sort((a, b) => a.amount.comparedTo(b.amount));
    const lower = SUGGESTION_FLOORS.find((f) => f < floor);
    const end = skip + SUGGESTIONS_PER_PAGE;
    const nextSuggestions =
      end < offered.length
        ? { skip: end, floor }
        : lower !== undefined && above(lower).some((tx) => tx.amount.gt(-floor) && !set.has(tx.id))
          ? { skip: offered.length, floor: lower }
          : null;
    const ids = offered.slice(skip, end).map((tx) => tx.id);
    const rows = await this.db.orm.public.Transaction.where((t) =>
      and(t.id.in(ids), t.account.some({ userId })),
    )
      .select('id', 'date', 'label', 'amount', 'accountId')
      .orderBy((t) => t.amount.asc())
      .all();
    return {
      suggestions: rows.map((r) => ({
        transactionId: r.id,
        date: ymd(r.date),
        label: r.label,
        amount: r.amount.toString(),
        accountId: r.accountId,
      })),
      // Down to the lowest floor, so a write from the first page keeps those set aside further down.
      dismissedSuggestions: above(SUGGESTION_FLOORS[SUGGESTION_FLOORS.length - 1])
        .filter((tx) => set.has(tx.id))
        .map((tx) => tx.id),
      nextSuggestions,
    };
  }

  async createEvent(userId: string, dto: LifeEventDto) {
    const data = await this.eventData(userId, dto);
    await this.db.orm.public.LifeEvent.create({ ...data, userId });
    return this.build(userId);
  }

  async updateEvent(userId: string, id: string, dto: LifeEventDto) {
    await this.ownedEvent(userId, id);
    const updated = await this.db.orm.public.LifeEvent.where({ id }).updateFirst(
      await this.eventData(userId, dto),
    );
    if (!updated) throw new NotFoundException(msg('lifeEvent.notFound'));
    return this.build(userId);
  }

  async removeEvent(userId: string, id: string) {
    await this.ownedEvent(userId, id);
    const deleted = await this.db.orm.public.LifeEvent.where({ id }).deleteAndCount();
    if (deleted === 0) throw new NotFoundException(msg('lifeEvent.notFound'));
    return this.build(userId);
  }

  private async ownedEvent(userId: string, id: string) {
    const row = await this.db.orm.public.LifeEvent.where({ id, userId }).first();
    if (!row) throw new NotFoundException(msg('lifeEvent.notFound'));
    return row;
  }

  /** The row a stated event becomes, once its dates and its account are checked. */
  private async eventData(userId: string, dto: LifeEventDto) {
    const period = lifeEventShape(dto.type) === 'period';
    const startsOn = statedDay(dto.startsOn);
    const endsOn = dto.endsOn ? statedDay(dto.endsOn) : null;
    if (endsOn && !period) throw new BadRequestException(msg('lifeEvent.endOnAMoment'));
    if (endsOn && endsOn < startsOn) throw new BadRequestException(msg('lifeEvent.endBeforeStart'));
    if (dto.accountId) {
      const owned = await this.db.orm.public.Account.where({ id: dto.accountId, userId }).first();
      if (!owned) throw new BadRequestException(msg('lifeEvent.accountNotYours'));
    }
    return {
      type: dto.type,
      note: dto.note?.trim() || null,
      startsOn,
      precision: dto.precision ?? 'day',
      approximate: dto.approximate ?? false,
      endsOn,
      endPrecision: endsOn ? (dto.endPrecision ?? 'day') : null,
      accountId: dto.accountId || null,
      onCharts: dto.onCharts ?? true,
    };
  }
}

/** A real calendar day, from 1900 to a hundred years ahead: the future is allowed here. */
function statedDay(iso: string): Date {
  if (!isRealDay(iso)) throw new BadRequestException(msg('date.notADay'));
  const year = Number(iso.slice(0, 4));
  if (year < 1900 || year > new Date().getUTCFullYear() + 100) {
    throw new BadRequestException(msg('lifeEvent.outOfReach'));
  }
  return new Date(`${iso}T00:00:00.000Z`);
}

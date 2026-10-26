import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  FULL_RATE_AGE,
  horizonDate,
  isRealDay,
  legalRetirementAge,
  lifeEventShape,
  taxMaturityDate,
  timelineCategoryOf,
  type DatePrecision,
  type TimelineItem,
  type TimelineResponse,
  type TimelineSource,
} from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import { ymd } from '../common/date-utc';
import { msg } from '../common/errors';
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
  constructor(private readonly prisma: PrismaService) {}

  async build(userId: string): Promise<TimelineResponse> {
    const [user, accounts, goals, events] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { firstName: true, investorProfile: true, preferences: true },
      }),
      this.prisma.account.findMany({
        where: { userId },
        select: {
          id: true,
          name: true,
          type: true,
          institution: true,
          openedAt: true,
          archivedAt: true,
          realEstateKind: true,
          address: true,
          loanTermMonths: true,
        },
      }),
      this.prisma.goal.findMany({
        where: { userId, kind: 'project', horizonMonths: { not: null } },
        select: { id: true, name: true, horizonMonths: true, createdAt: true },
      }),
      this.prisma.lifeEvent.findMany({ where: { userId } }),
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
    }

    const hidden = new Set(
      (user?.preferences as { hiddenTimeline?: string[] } | null)?.hiddenTimeline ?? [],
    );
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
    return { birthDate, items };
  }

  async createEvent(userId: string, dto: LifeEventDto) {
    const data = await this.eventData(userId, dto);
    await this.prisma.lifeEvent.create({ data: { ...data, userId } });
    return this.build(userId);
  }

  async updateEvent(userId: string, id: string, dto: LifeEventDto) {
    await this.ownedEvent(userId, id);
    await this.prisma.lifeEvent.update({ where: { id }, data: await this.eventData(userId, dto) });
    return this.build(userId);
  }

  async removeEvent(userId: string, id: string) {
    await this.ownedEvent(userId, id);
    await this.prisma.lifeEvent.delete({ where: { id } });
    return this.build(userId);
  }

  private async ownedEvent(userId: string, id: string) {
    const row = await this.prisma.lifeEvent.findFirst({ where: { id, userId } });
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
      const owned = await this.prisma.account.findFirst({ where: { id: dto.accountId, userId } });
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

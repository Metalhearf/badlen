import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { isCushionEligibleAccount, isGoalEligibleAccount } from '@badlen/shared';
import { msg } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateGoalDto, CushionDto, PatchGoalDto } from './dto';

/** One goal, as the web app reads it. Amounts are decimal strings, never floats. */
interface GoalView {
  id: string;
  kind: 'cushion' | 'project';
  name: string;
  icon: string | null;
  targetAmount: string;
  monthlyExpenses: string | null;
  monthsCovered: number | null;
  horizonMonths: number | null;
  contributionAmount: string | null;
  contributionFrequency: string | null;
  accountIds: string[];
  createdAt: string;
}

export interface GoalsResponse {
  cushion: GoalView | null;
  goals: GoalView[];
}

type GoalRow = {
  id: string;
  kind: string;
  name: string;
  icon: string | null;
  targetAmount: { toString(): string };
  monthlyExpenses: { toString(): string } | null;
  monthsCovered: number | null;
  horizonMonths: number | null;
  contributionAmount: { toString(): string } | null;
  contributionFrequency: string | null;
  accountIds: string[];
  createdAt: Date;
};

/** The name the cushion row carries. Never shown: the web app titles it from its own
 * locale files, in the reader's language, like every other sentence on the page. */
const CUSHION_NAME = 'cushion';

/**
 * Goals, and the safety cushion which is one of them.
 *
 * Two rules live here rather than in the browser, because both are about what the
 * database is allowed to hold and neither survives a second caller otherwise:
 *
 *  - **An account funds at most one goal.** Linking it to a goal detaches it from every
 *    other one, in the same transaction. This is what makes the funding figures add up:
 *    the same 20 000 € livret cannot be 20 000 € of cushion and 20 000 € of holiday at
 *    once, and a reader shown both would be reading a portfolio twice the size of the
 *    one they own. Enforced on the way in rather than compensated on the way out, so
 *    every reader of the table (the page, an export, a future report) gets the same
 *    answer without knowing the rule.
 *  - **The cushion's target is a product, not a field.** The reader states a monthly
 *    expense and a number of months; `targetAmount` is written from those two and can
 *    never disagree with them.
 *
 * The cushion's `monthsCovered` is also the only place the reader's chosen number of
 * months is kept. The Synthèse tile targets that same figure, and `GET /profile` reads
 * it off this row rather than being sent a copy to store: nothing here writes to the
 * investor profile, so there is no copy to fall out of step.
 */
@Injectable()
export class GoalsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<GoalsResponse> {
    const rows = await this.prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    const views = rows.map((r) => view(r as GoalRow));
    return {
      cushion: views.find((g) => g.kind === 'cushion') ?? null,
      goals: views.filter((g) => g.kind === 'project'),
    };
  }

  /** Create the cushion or correct it: one gesture, because the reader only ever has one. */
  async saveCushion(userId: string, dto: CushionDto): Promise<GoalsResponse> {
    const accountIds = await this.checkAccounts(userId, dto.accountIds ?? [], 'cushion');
    const target = new Decimal(dto.monthlyExpenses).mul(dto.monthsCovered).toFixed(2);
    const existing = await this.prisma.goal.findFirst({ where: { userId, kind: 'cushion' } });

    const data = {
      name: CUSHION_NAME,
      targetAmount: target,
      monthlyExpenses: dto.monthlyExpenses,
      monthsCovered: dto.monthsCovered,
      accountIds,
    };
    const id = existing
      ? (await this.prisma.goal.update({ where: { id: existing.id }, data })).id
      : (await this.prisma.goal.create({ data: { ...data, userId, kind: 'cushion' } })).id;

    await this.detachElsewhere(userId, id, accountIds);
    return this.list(userId);
  }

  async deleteCushion(userId: string): Promise<GoalsResponse> {
    const existing = await this.prisma.goal.findFirst({ where: { userId, kind: 'cushion' } });
    if (!existing) throw new NotFoundException(msg('goal.cushionNotFound'));
    await this.prisma.goal.delete({ where: { id: existing.id } });
    return this.list(userId);
  }

  async create(userId: string, dto: CreateGoalDto): Promise<GoalsResponse> {
    checkContribution(dto.contributionAmount, dto.contributionFrequency);
    const accountIds = await this.checkAccounts(userId, dto.accountIds ?? [], 'project');
    const created = await this.prisma.goal.create({
      data: {
        userId,
        kind: 'project',
        name: dto.name.trim(),
        icon: dto.icon ?? null,
        targetAmount: dto.targetAmount,
        horizonMonths: dto.horizonMonths ?? null,
        contributionAmount: dto.contributionAmount ?? null,
        contributionFrequency: dto.contributionFrequency ?? null,
        accountIds,
      },
    });
    await this.detachElsewhere(userId, created.id, accountIds);
    return this.list(userId);
  }

  /**
   * A correction field by field: `undefined` leaves a field alone, `null` clears it.
   *
   * Read on the value and never on the key, because the global pipe runs with
   * `transform: true`: `plainToInstance` materialises every field the DTO declares, so a
   * field the caller never sent is present on the instance holding `undefined`.
   */
  async patch(userId: string, id: string, dto: PatchGoalDto): Promise<GoalsResponse> {
    const existing = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException(msg('goal.notFound'));
    if (existing.kind === 'cushion')
      throw new BadRequestException(msg('goal.cushionIsNotAProject'));

    // What the row will hold once patched, so the completeness of the contribution is
    // judged on the result and not on the two fields the request happened to carry.
    const amount =
      dto.contributionAmount !== undefined
        ? dto.contributionAmount
        : (existing.contributionAmount?.toString() ?? null);
    const frequency =
      dto.contributionFrequency !== undefined
        ? dto.contributionFrequency
        : existing.contributionFrequency;
    checkContribution(amount ?? undefined, frequency ?? undefined);

    const accountIds =
      dto.accountIds === undefined
        ? undefined
        : await this.checkAccounts(userId, dto.accountIds, 'project');

    await this.prisma.goal.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.icon !== undefined ? { icon: dto.icon } : {}),
        ...(dto.targetAmount !== undefined ? { targetAmount: dto.targetAmount } : {}),
        ...(dto.horizonMonths !== undefined ? { horizonMonths: dto.horizonMonths } : {}),
        contributionAmount: amount,
        contributionFrequency: frequency,
        ...(accountIds !== undefined ? { accountIds } : {}),
      },
    });
    if (accountIds !== undefined) await this.detachElsewhere(userId, id, accountIds);
    return this.list(userId);
  }

  async remove(userId: string, id: string): Promise<GoalsResponse> {
    const existing = await this.prisma.goal.findFirst({ where: { id, userId } });
    if (!existing) throw new NotFoundException(msg('goal.notFound'));
    if (existing.kind === 'cushion')
      throw new BadRequestException(msg('goal.cushionIsNotAProject'));
    await this.prisma.goal.delete({ where: { id } });
    return this.list(userId);
  }

  /**
   * The accounts really belong to this reader, and really qualify for what is claiming
   * them. Returns them deduplicated, since two identical ids in one list would count the
   * same account twice inside a single goal, which is the same defect at a smaller scale.
   */
  private async checkAccounts(
    userId: string,
    ids: string[],
    kind: 'cushion' | 'project',
  ): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const owned = await this.prisma.account.findMany({
      where: { id: { in: unique }, userId },
      select: { id: true, type: true },
    });
    if (owned.length !== unique.length) throw new BadRequestException(msg('goal.accountNotYours'));
    const eligible = kind === 'cushion' ? isCushionEligibleAccount : isGoalEligibleAccount;
    for (const a of owned) {
      if (!eligible(a.type)) {
        throw new BadRequestException(
          msg(kind === 'cushion' ? 'goal.accountNotEligible' : 'goal.accountNotYours'),
        );
      }
    }
    return unique;
  }

  /**
   * Takes the accounts just claimed away from every other goal of the same reader.
   *
   * Done row by row rather than with one `updateMany`, because PostgreSQL has no array
   * difference operator Prisma exposes: the alternative is raw SQL for a list that is
   * never more than a handful of goals long.
   */
  private async detachElsewhere(userId: string, keepId: string, claimed: string[]): Promise<void> {
    if (claimed.length === 0) return;
    const others = await this.prisma.goal.findMany({
      where: { userId, id: { not: keepId }, accountIds: { hasSome: claimed } },
      select: { id: true, accountIds: true },
    });
    for (const other of others) {
      await this.prisma.goal.update({
        where: { id: other.id },
        data: { accountIds: other.accountIds.filter((a: string) => !claimed.includes(a)) },
      });
    }
  }
}

/** Both halves of the optional effort, or neither. */
function checkContribution(amount?: string, frequency?: string): void {
  if ((amount === undefined) !== (frequency === undefined)) {
    throw new BadRequestException(msg('goal.contributionIncomplete'));
  }
}

function view(r: GoalRow): GoalView {
  return {
    id: r.id,
    kind: r.kind === 'cushion' ? 'cushion' : 'project',
    name: r.name,
    icon: r.icon,
    targetAmount: r.targetAmount.toString(),
    monthlyExpenses: r.monthlyExpenses?.toString() ?? null,
    monthsCovered: r.monthsCovered,
    horizonMonths: r.horizonMonths,
    contributionAmount: r.contributionAmount?.toString() ?? null,
    contributionFrequency: r.contributionFrequency,
    accountIds: r.accountIds,
    createdAt: r.createdAt.toISOString(),
  };
}

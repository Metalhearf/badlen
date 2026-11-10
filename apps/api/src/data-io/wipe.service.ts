import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService, type SecondFactorProof } from '../auth/auth.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { bankSessionsCloser, bankSessionsOf } from '../bank-sync/close-sessions';
import { msg } from '../common/errors';

/**
 * How many rows each table lost: an erasure that says nothing is indistinguishable from
 * one that half-ran.
 */
export interface WipeReport {
  deleted: {
    accounts: number;
    assets: number;
    holdings: number;
    balances: number;
    transactions: number;
    tombstones: number;
    trades: number;
    categories: number;
    categoryRules: number;
    snapshots: number;
    prices: number;
    credentials: number;
    /** Goals, the safety cushion counted among them. */
    goals: number;
    /** 1 when the questionnaire held something, 0 when it was already empty. */
    investorProfile: number;
  };
}

/**
 * Erasing a reader's financial data without touching who they are: between resetting the
 * course and deleting the account.
 *
 * Gone: every account and what hangs off it, securities and prices, categories and rules,
 * net-worth points, `Credential` (the encrypted provider keys), `DeletedTransaction` (a
 * register of what the reader held), goals, and `investorProfile`, the one column of
 * `User` that goes, since "the User row stays" would keep the salary.
 *
 * Kept: the `User` row, preferences, `RefreshToken` (not signed out), `ApiKey`,
 * `CourseProgress` and `UserAchievement`; an achievement once earned is never lost.
 */
@Injectable()
export class WipeService {
  private readonly logger = new Logger(WipeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly secrets: SecretCryptoService,
  ) {}

  /**
   * The password and, when the account has one, the second factor, asked as
   * `DELETE /auth/me` asks them through `AuthService`, so the two acts are proved one way.
   * No typed username: the reader can still sign in and restore a backup.
   */
  async wipeFinancialData(
    userId: string,
    password: string,
    proof: SecondFactorProof = {},
  ): Promise<WipeReport> {
    const user = await this.auth.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    // After the password, so a wrong password never spends a recovery code, and before
    // anything is touched.
    await this.auth.requireSecondFactor(user, proof);

    // Counted outside the transaction: a report one row out costs nothing, a half-run
    // erasure does. Every filter reaches this reader's rows only.
    const owned = { account: { userId } };
    const [
      accounts,
      assets,
      holdings,
      balances,
      transactions,
      tombstones,
      trades,
      categories,
      categoryRules,
      snapshots,
      prices,
      credentials,
      goals,
    ] = await Promise.all([
      this.prisma.account.count({ where: { userId } }),
      this.prisma.asset.count({ where: { userId } }),
      this.prisma.holding.count({ where: owned }),
      this.prisma.manualBalance.count({ where: owned }),
      this.prisma.transaction.count({ where: owned }),
      this.prisma.deletedTransaction.count({ where: owned }),
      this.prisma.trade.count({ where: { userId } }),
      this.prisma.category.count({ where: { userId } }),
      this.prisma.categoryRule.count({ where: { userId } }),
      this.prisma.netWorthSnapshot.count({ where: { userId } }),
      this.prisma.priceHistory.count({ where: { asset: { userId } } }),
      this.prisma.credential.count({ where: { userId } }),
      this.prisma.goal.count({ where: { userId } }),
    ]);

    // The key is read before it goes with the rest; the bank keeps a consent until told otherwise.
    const closeBank = await bankSessionsCloser(
      this.prisma,
      this.secrets,
      userId,
      bankSessionsOf(await this.prisma.account.findMany({ where: { userId } })),
    );

    /**
     * One database transaction: whole or not at all. Accounts first, which cascades to
     * lines, balances, operations, tombstones and lots, because `Holding.asset` is
     * `onDelete: Restrict` and would refuse the securities otherwise. The timeout covers
     * years of daily quotes, past Prisma's five-second default.
     */
    await this.prisma.$transaction(
      [
        // The lock `SnapshotsService.reconstruct` holds, so no walk interleaves with the erasure.
        this.prisma
          .$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`badlen:snapshots:${userId}`}))`,
        this.prisma.account.deleteMany({ where: { userId } }),
        this.prisma.asset.deleteMany({ where: { userId } }),
        this.prisma.categoryRule.deleteMany({ where: { userId } }),
        this.prisma.category.deleteMany({ where: { userId } }),
        this.prisma.netWorthSnapshot.deleteMany({ where: { userId } }),
        this.prisma.credential.deleteMany({ where: { userId } }),
        // A goal names what the reader earns and holds, and its accounts are going.
        this.prisma.goal.deleteMany({ where: { userId } }),
        // The questionnaire only. `DbNull`, not `null`, which Prisma reads as "leave
        // alone" on a nullable Json field.
        this.prisma.user.update({
          where: { id: userId },
          data: { investorProfile: Prisma.DbNull },
        }),
      ],
      { timeout: 120_000 },
    );
    await closeBank();

    // Irreversible, and the rows that would prove it just went.
    this.logger.warn(
      `Financial data erased for user ${userId}: ${accounts} accounts, ${transactions} transactions, ${prices} price points. Identity, sessions and API keys kept.`,
    );

    return {
      deleted: {
        accounts,
        assets,
        holdings,
        balances,
        transactions,
        tombstones,
        trades,
        categories,
        categoryRules,
        snapshots,
        prices,
        credentials,
        goals,
        investorProfile: user.investorProfile == null ? 0 : 1,
      },
    };
  }
}

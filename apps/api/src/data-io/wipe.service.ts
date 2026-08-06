import { ForbiddenException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService, type SecondFactorProof } from '../auth/auth.service';
import { msg } from '../common/errors';

/**
 * How many rows each table lost. The keys are the report, not a debug aid: an erasure
 * that says nothing is indistinguishable from one that half-ran, and the reader who
 * just destroyed years of figures is the one person entitled to see the count.
 *
 * `prices` is here for the same reason it hurts: a year of daily quotes per line is
 * the largest number on this list and the only one that has to be re-downloaded rather
 * than re-typed.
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
    importBatches: number;
    stagedTransactions: number;
    mappingProfiles: number;
    /** Goals, the safety cushion counted among them. */
    goals: number;
    /** 1 when the questionnaire held something, 0 when it was already empty. */
    investorProfile: number;
  };
}

/**
 * Erasing a reader's financial data without touching who they are.
 *
 * The application had two extremes and nothing in between: reset the course progress,
 * which touches no figure, or delete the account, which takes the email, the password,
 * the second factor and the API keys with it. So a reader who botched an import, or typed
 * test figures before the real ones, or simply wants to stop keeping their money here, had
 * to destroy their identity and build it again.
 *
 * The line this service draws, and each side of it is a decision rather than a
 * convenience:
 *
 * Gone. Every account and everything hanging off one, every security and its price
 * history, the categories and their rules, the daily net-worth points, the import
 * staging tables and the mapping profiles. `Credential` too, and that one is the whole
 * point: those rows are the encrypted provider API keys, the most sensitive lines in
 * this database, and an erasure that leaves an API key behind is not an erasure. A
 * wallet address is not one of them and needs no separate mention: it rides in the clear
 * on `Account.connectorMeta` and goes when the account does. `DeletedTransaction` too, for the mirror reason: it is the
 * tombstone table of import deduplication, so leaving it leaves a register of what the
 * reader used to hold.
 *
 * Kept. The `User` row itself, which is the difference between this and deleting the
 * account: email, password, second factor, recovery codes. The display preferences,
 * `RefreshToken` so the reader is not signed out of the browser they are holding,
 * `ApiKey` because those keys are theirs and they issued them by hand, and
 * `CourseProgress` and `UserAchievement`, which are not financial data.
 *
 * Achievements staying is the one that looks odd: a badge saying "you tracked ten
 * accounts" over zero accounts. It is deliberate, and it follows a decision this
 * project already made elsewhere: an achievement once earned is never lost, which is
 * what makes progression a story rather than a state. A reader who dislikes the
 * mismatch has the button right above this card.
 *
 * `investorProfile` goes, and it is the one item the schema does not sort for us. It
 * is a column of `User`, so a rule reading "the User row stays" would keep it, and
 * what it holds is the salary, the fixed expenses and the tax rate: the most personal
 * financial figures in the account, typed by hand, and named first when this was
 * asked for. Only the questionnaire is cleared; the columns beside it that say who the
 * reader is are not touched.
 */
@Injectable()
export class WipeService {
  private readonly logger = new Logger(WipeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /**
   * The password is asked for the way `DELETE /auth/me` asks for it, and for the same
   * reason: an unattended browser is the threat, and this is not undoable. It is one
   * step lighter than deleting the account, which also wants the username typed out,
   * because this one leaves the reader able to sign in and restore a backup.
   *
   * The second factor is asked for the same way too, through `AuthService`, and that is
   * the point of borrowing it rather than writing one here: the erasure and the deletion
   * are the same class of act, so they must not be provable in two different ways. An
   * account without 2FA is asked for nothing beyond the password, exactly as before.
   * `requireSecondFactor` explains the rest of the reasoning.
   */
  async wipeFinancialData(
    userId: string,
    password: string,
    proof: SecondFactorProof = {},
  ): Promise<WipeReport> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    // ReadOnlyGuard already refuses every mutation from the demonstration account, so
    // this line is the second lock rather than the first: it keeps the refusal true
    // when the service is reached from anywhere the guard does not sit.
    if (user.isDemo) throw new ForbiddenException(msg('auth.demoReadOnly'));
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    // After the password, so a wrong password never spends one of the reader's recovery
    // codes, and before every count and every delete below, so a refused code leaves the
    // database exactly as it found it.
    await this.auth.requireSecondFactor(user, proof);

    // Counted before the deletions rather than inside them: the numbers are a report
    // for a person, and a report one row out has no consequence, whereas an erasure
    // that half-ran does. So the atomicity is spent on the deletions below and not on
    // the arithmetic. Every filter reaches this reader's rows only, by `userId` where
    // the table carries one and through the account or the asset where it does not.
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
      importBatches,
      stagedTransactions,
      mappingProfiles,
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
      this.prisma.importBatch.count({ where: { userId } }),
      this.prisma.stagedTransaction.count({ where: { batch: { userId } } }),
      this.prisma.mappingProfile.count({ where: { userId } }),
      this.prisma.goal.count({ where: { userId } }),
    ]);

    /**
     * One database transaction, so the erasure is whole or has not happened: a wipe
     * that stopped between the accounts and the securities would leave a portfolio of
     * orphan price series and no way to tell what went.
     *
     * The order is the schema's, not a preference. Deleting the accounts first carries
     * away the held lines, the balances, the operations, their tombstones and the lots
     * by cascade, which is what then lets the securities go: `Holding.asset` is
     * `onDelete: Restrict`, so a security still held refuses to be deleted, and this
     * list would fail on its second line if it were its first. The price history then
     * follows its asset, and the staged rows follow their batch.
     *
     * The generous timeout is for the one reader this feature exists for: years of
     * daily quotes across a real portfolio is the largest cascade in this database, and
     * the five seconds Prisma allows by default would turn a slow erasure into a
     * refused one.
     */
    await this.prisma.$transaction(
      [
        this.prisma.account.deleteMany({ where: { userId } }),
        this.prisma.asset.deleteMany({ where: { userId } }),
        this.prisma.categoryRule.deleteMany({ where: { userId } }),
        this.prisma.category.deleteMany({ where: { userId } }),
        this.prisma.netWorthSnapshot.deleteMany({ where: { userId } }),
        this.prisma.importBatch.deleteMany({ where: { userId } }),
        this.prisma.mappingProfile.deleteMany({ where: { userId } }),
        this.prisma.credential.deleteMany({ where: { userId } }),
        // A goal is a target in euros and the accounts that fund it: it names what the
        // reader earns, spends and holds, and the accounts it points at are going.
        this.prisma.goal.deleteMany({ where: { userId } }),
        // The questionnaire, and nothing else of the row: naming the one column keeps
        // the email, the password and the second factor out of reach of this write.
        // `DbNull` and not `null`, which Prisma reads as "leave the column alone" on a
        // nullable Json field, so the plain literal would have kept the salary.
        this.prisma.user.update({
          where: { id: userId },
          data: { investorProfile: Prisma.DbNull },
        }),
      ],
      { timeout: 120_000 },
    );

    // Logged because it is irreversible and nothing else records that it happened:
    // the rows that would have proven it are the rows that just went.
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
        importBatches,
        stagedTransactions,
        mappingProfiles,
        goals,
        investorProfile: user.investorProfile == null ? 0 : 1,
      },
    };
  }
}

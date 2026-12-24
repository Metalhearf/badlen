import { Inject, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { DB, type Db } from '../prisma/db';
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
    @Inject(DB) private readonly db: Db,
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
    const orm = this.db.orm.public;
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
      n(orm.Account.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.Asset.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.Holding.where((h) => h.account.some({ userId })).aggregate((a) => ({ n: a.count() }))),
      n(
        orm.ManualBalance.where((b) => b.account.some({ userId })).aggregate((a) => ({
          n: a.count(),
        })),
      ),
      n(
        orm.Transaction.where((t) => t.account.some({ userId })).aggregate((a) => ({
          n: a.count(),
        })),
      ),
      n(
        orm.DeletedTransaction.where((d) => d.account.some({ userId })).aggregate((a) => ({
          n: a.count(),
        })),
      ),
      n(orm.Trade.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.Category.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.CategoryRule.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.NetWorthSnapshot.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(
        orm.PriceHistory.where((p) => p.asset.some({ userId })).aggregate((a) => ({
          n: a.count(),
        })),
      ),
      n(orm.Credential.where({ userId }).aggregate((a) => ({ n: a.count() }))),
      n(orm.Goal.where({ userId }).aggregate((a) => ({ n: a.count() }))),
    ]);

    // The key is read before it goes with the rest; the bank keeps a consent until told otherwise.
    const closeBank = await bankSessionsCloser(
      this.db,
      this.secrets,
      userId,
      bankSessionsOf(await orm.Account.where({ userId }).all()),
    );

    /**
     * One database transaction: whole or not at all. Accounts first, which cascades to
     * lines, balances, operations, tombstones and lots, because `Holding.asset` is
     * `onDelete: Restrict` and would refuse the securities otherwise. The timeout leaves
     * room for years of daily quotes and still ends an erasure that hangs.
     */
    await this.db.transaction(
      async (tx) => {
        // The lock `SnapshotsService.reconstruct` holds, so no walk interleaves with the erasure.
        await tx.execute(
          tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${`badlen:snapshots:${userId}`}))`
            .affectedCount()
            .build(),
        );
        await tx.orm.public.Account.where({ userId }).deleteAll();
        await tx.orm.public.Asset.where({ userId }).deleteAll();
        await tx.orm.public.CategoryRule.where({ userId }).deleteAll();
        await tx.orm.public.Category.where({ userId }).deleteAll();
        await tx.orm.public.NetWorthSnapshot.where({ userId }).deleteAll();
        await tx.orm.public.Credential.where({ userId }).deleteAll();
        // A goal names what the reader earns and holds, and its accounts are going.
        await tx.orm.public.Goal.where({ userId }).deleteAll();
        // The questionnaire only; `null` writes SQL NULL into the Json column.
        await tx.orm.public.User.where({ id: userId }).updateAll({ investorProfile: null });
      },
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

async function n(counted: PromiseLike<{ n: number }>): Promise<number> {
  return (await counted).n;
}

import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DB, type Db } from '../prisma/db';
import { SettingsService, REGISTRATION_KEY, BANK_SYNC_KEY } from '../settings/settings.service';
import { MailService } from '../mail/mail.service';
import type { SmtpSettingsDto } from '../mail/dto';
import type { AppConfig } from '../config/configuration';
import { msg } from '../common/errors';
import { refuseLastAdmin } from './last-admin';
import { currentLocale } from '../common/request-locale';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { bankSessionsCloser, bankSessionsOf } from '../bank-sync/close-sessions';

@Injectable()
export class AdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly mail: MailService,
    private readonly secrets: SecretCryptoService,
  ) {}

  /**
   * Ensure at least one admin exists: on existing single-user installs, promote the
   * oldest real (non-demo) user so the owner can reach the admin surface.
   *
   * Skipped rather than fatal when the database is not up yet: this is a one-off
   * migration of old installs, and it happens on the next start just as well. A boot
   * hook that throws takes the whole process with it, which on a machine whose
   * Postgres is a few seconds behind is a container that never comes up.
   */
  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.promoteFirstAdmin();
    } catch (err) {
      if (!isDatabaseUnreachable(err)) throw err;
      this.logger.warn('Database unreachable at boot: admin check skipped for this start');
    }
  }

  private async promoteFirstAdmin(): Promise<void> {
    const { User } = this.db.orm.public;
    const { admins } = await User.where({ role: 'admin', isDemo: false }).aggregate((a) => ({
      admins: a.count(),
    }));
    if (admins > 0) return;
    const oldest = await User.where({ isDemo: false })
      .orderBy((u) => u.createdAt.asc())
      .select('id', 'username')
      .first();
    if (!oldest) {
      // Whoever signs up first on this empty instance becomes its administrator.
      const open = await this.settings.getBool(
        REGISTRATION_KEY,
        this.config.get('REGISTRATION_ENABLED', { infer: true }),
      );
      if (open) {
        this.logger.warn(
          'No account exists and sign-up is open: the first account created becomes the administrator, so create yours before anyone else reaches this instance',
        );
      }
      return;
    }
    if (!(await User.where({ id: oldest.id }).updateAndCount({ role: 'admin' }))) return;
    this.logger.log(`Promoted "${oldest.username}" to admin (no admin existed)`);
  }

  async listUsers() {
    const users = await this.db.orm.public.User.orderBy((u) => u.createdAt.asc())
      .select(
        'id',
        'username',
        'email',
        'firstName',
        'lastName',
        'role',
        'isDemo',
        'totpEnabled',
        'createdAt',
      )
      .include('accounts', (a) => a.count())
      .all();

    // Live sessions and last sign-in come from the refresh tokens; a revoked or
    // expired one no longer counts as a session.
    const now = new Date();
    const tokens = await this.db.orm.public.RefreshToken.select(
      'userId',
      'createdAt',
      'lastUsedAt',
      'revokedAt',
      'expiresAt',
    ).all();
    const sessions = new Map<string, number>();
    const lastSeen = new Map<string, Date>();
    for (const tk of tokens) {
      if (!tk.revokedAt && tk.expiresAt > now) {
        sessions.set(tk.userId, (sessions.get(tk.userId) ?? 0) + 1);
      }
      // A session is renewed every quarter of an hour it is used, and the row is renewed
      // with it; one never renewed was last seen when it was opened.
      const at = tk.lastUsedAt ?? tk.createdAt;
      const seen = lastSeen.get(tk.userId);
      if (!seen || at > seen) lastSeen.set(tk.userId, at);
    }
    const keys = await this.db.orm.public.ApiKey.where({ revokedAt: null })
      .groupBy('userId')
      .aggregate((a) => ({ n: a.count() }));
    const apiKeys = new Map(keys.map((k) => [k.userId, k.n]));
    // Transaction count is not a direct user relation; fetch per user in one grouped query.
    const txByUser = await this.db.orm.public.Transaction.groupBy('accountId').aggregate((a) => ({
      n: a.count(),
    }));
    const accounts = await this.db.orm.public.Account.select('id', 'userId').all();
    const accToUser = new Map(accounts.map((a) => [a.id, a.userId]));
    const txCount = new Map<string, number>();
    for (const row of txByUser) {
      const uid = accToUser.get(row.accountId);
      if (uid) txCount.set(uid, (txCount.get(uid) ?? 0) + row.n);
    }
    return users.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      firstName: u.firstName,
      lastName: u.lastName,
      role: u.role,
      isDemo: u.isDemo,
      totpEnabled: u.totpEnabled,
      createdAt: u.createdAt,
      lastSeenAt: lastSeen.get(u.id) ?? null,
      sessions: sessions.get(u.id) ?? 0,
      apiKeys: apiKeys.get(u.id) ?? 0,
      accounts: u.accounts,
      transactions: txCount.get(u.id) ?? 0,
    }));
  }

  async deleteUser(actingUserId: string, targetId: string): Promise<void> {
    if (actingUserId === targetId) throw new BadRequestException(msg('admin.cannotDeleteSelf'));
    const target = await this.db.orm.public.User.where({ id: targetId }).select('role').first();
    if (!target) throw new NotFoundException(msg('user.notFound'));
    // The key is read before it goes with the reader; the bank keeps a consent until told otherwise.
    const closeBank = await bankSessionsCloser(
      this.db,
      this.secrets,
      targetId,
      bankSessionsOf(await this.db.orm.public.Account.where({ userId: targetId }).all()),
    );
    await this.db.transaction(async (tx) => {
      await refuseLastAdmin(tx, targetId, 'admin.lastAdmin');
      const deleted = await tx.orm.public.User.where({ id: targetId }).deleteFirst();
      if (!deleted) throw new NotFoundException(msg('user.notFound'));
    });
    await closeBank();
  }

  async setRole(actingUserId: string, targetId: string, role: 'admin' | 'user'): Promise<void> {
    if (actingUserId === targetId) throw new BadRequestException(msg('admin.cannotChangeOwnRole'));
    const target = await this.db.orm.public.User.where({ id: targetId })
      .select('role', 'isDemo')
      .first();
    if (!target) throw new NotFoundException(msg('user.notFound'));
    if (target.isDemo) throw new BadRequestException(msg('admin.demoRoleFixed'));
    if (target.role === role) return;
    await this.db.transaction(async (tx) => {
      if (role === 'user') await refuseLastAdmin(tx, targetId, 'admin.lastAdminDemote');
      const changed = await tx.orm.public.User.where({ id: targetId }).updateAndCount({ role });
      if (!changed) throw new NotFoundException(msg('user.notFound'));
    });
  }

  async getSettings() {
    return {
      registrationEnabled: await this.settings.getBool(
        REGISTRATION_KEY,
        this.config.get('REGISTRATION_ENABLED', { infer: true }),
      ),
      // Null while the operator has not offered bank sync at all: there is nothing to switch.
      bankSyncEnabled: this.config.get('BANK_SYNC_ENABLED', { infer: true })
        ? await this.settings.getBool(BANK_SYNC_KEY, true)
        : null,
      smtp: await this.mail.status(),
    };
  }

  async setSmtp(dto: SmtpSettingsDto) {
    await this.mail.save(dto);
    return this.getSettings();
  }

  async clearSmtp() {
    await this.mail.clear();
    return this.getSettings();
  }

  /**
   * The try-it button. It answers with the address the message left for, so an
   * administrator reading "sent" knows which mailbox to go and look in; a server that
   * refuses throws its own words instead, which is what the screen shows.
   */
  async testSmtp(adminId: string) {
    const user = await this.db.orm.public.User.where({ id: adminId }).select('email').first();
    if (!user) throw new NotFoundException(msg('user.notFound'));
    const sent = await this.mail.send(this.mail.testMessage(user.email, currentLocale()));
    if (!sent) throw new BadRequestException(msg('mail.notConfigured'));
    return { sent: true, to: user.email };
  }

  /** Applies the toggle the admin sent, then answers with the full state. */
  async setSettings(patch: { registrationEnabled?: boolean; bankSyncEnabled?: boolean }) {
    if (patch.registrationEnabled !== undefined) {
      await this.settings.setBool(REGISTRATION_KEY, patch.registrationEnabled);
    }
    if (patch.bankSyncEnabled !== undefined) {
      await this.settings.setBool(BANK_SYNC_KEY, patch.bankSyncEnabled);
    }
    return this.getSettings();
  }
}

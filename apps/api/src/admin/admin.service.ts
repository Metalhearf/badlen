import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService, REGISTRATION_KEY } from '../settings/settings.service';
import { DemoSeedService } from '../demo/demo-seed.service';
import { MailService } from '../mail/mail.service';
import type { SmtpSettingsDto } from '../mail/dto';
import type { AppConfig } from '../config/configuration';
import { msg, type MessageKey } from '../common/errors';
import type { Prisma } from '../generated/prisma/client';
import { currentLocale } from '../common/request-locale';
import { isDatabaseUnreachable } from '../prisma/unreachable';

@Injectable()
export class AdminService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly demo: DemoSeedService,
    private readonly mail: MailService,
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
    const admins = await this.prisma.user.count({ where: { role: 'admin', isDemo: false } });
    if (admins > 0) return;
    const oldest = await this.prisma.user.findFirst({
      where: { isDemo: false },
      orderBy: { createdAt: 'asc' },
      select: { id: true, username: true },
    });
    if (!oldest) return;
    await this.prisma.user.update({ where: { id: oldest.id }, data: { role: 'admin' } });
    this.logger.log(`Promoted "${oldest.username}" to admin (no admin existed)`);
  }

  async listUsers() {
    const users = await this.prisma.user.findMany({
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        username: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isDemo: true,
        totpEnabled: true,
        createdAt: true,
        _count: { select: { accounts: true } },
      },
    });

    // Live sessions and last sign-in come from the refresh tokens; a revoked or
    // expired one no longer counts as a session.
    const now = new Date();
    const tokens = await this.prisma.refreshToken.findMany({
      select: { userId: true, createdAt: true, lastUsedAt: true, revokedAt: true, expiresAt: true },
    });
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
    const keys = await this.prisma.apiKey.groupBy({
      by: ['userId'],
      where: { revokedAt: null },
      _count: { _all: true },
    });
    const apiKeys = new Map(keys.map((k) => [k.userId, k._count._all]));
    // Transaction count is not a direct user relation; fetch per user in one grouped query.
    const txByUser = await this.prisma.transaction.groupBy({
      by: ['accountId'],
      _count: { _all: true },
    });
    const accounts = await this.prisma.account.findMany({ select: { id: true, userId: true } });
    const accToUser = new Map(accounts.map((a) => [a.id, a.userId]));
    const txCount = new Map<string, number>();
    for (const row of txByUser) {
      const uid = accToUser.get(row.accountId);
      if (uid) txCount.set(uid, (txCount.get(uid) ?? 0) + row._count._all);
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
      accounts: u._count.accounts,
      transactions: txCount.get(u.id) ?? 0,
    }));
  }

  async deleteUser(actingUserId: string, targetId: string): Promise<void> {
    if (actingUserId === targetId) throw new BadRequestException(msg('admin.cannotDeleteSelf'));
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { role: true },
    });
    if (!target) throw new NotFoundException(msg('user.notFound'));
    await this.prisma.$transaction(async (tx) => {
      await refuseLastAdmin(tx, targetId, 'admin.lastAdmin');
      await tx.user.delete({ where: { id: targetId } });
    });
  }

  async setRole(actingUserId: string, targetId: string, role: 'admin' | 'user'): Promise<void> {
    if (actingUserId === targetId) throw new BadRequestException(msg('admin.cannotChangeOwnRole'));
    const target = await this.prisma.user.findUnique({
      where: { id: targetId },
      select: { role: true, isDemo: true },
    });
    if (!target) throw new NotFoundException(msg('user.notFound'));
    if (target.isDemo) throw new BadRequestException(msg('admin.demoRoleFixed'));
    if (target.role === role) return;
    await this.prisma.$transaction(async (tx) => {
      if (role === 'user') await refuseLastAdmin(tx, targetId, 'admin.lastAdminDemote');
      await tx.user.update({ where: { id: targetId }, data: { role } });
    });
  }

  async getSettings() {
    return {
      registrationEnabled: await this.settings.getBool(
        REGISTRATION_KEY,
        this.config.get('REGISTRATION_ENABLED', { infer: true }),
      ),
      demoEnabled: await this.demo.isEnabled(),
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
    const user = await this.prisma.user.findUnique({
      where: { id: adminId },
      select: { email: true },
    });
    if (!user) throw new NotFoundException(msg('user.notFound'));
    const sent = await this.mail.send(this.mail.testMessage(user.email, currentLocale()));
    if (!sent) throw new BadRequestException(msg('mail.notConfigured'));
    return { sent: true, to: user.email };
  }

  /**
   * Applies whichever toggles the admin sent, then answers with the full state.
   * Turning demo mode on seeds the account when it is missing, so this call can
   * take a while; the client shows a pending state meanwhile.
   */
  async setSettings(patch: { registrationEnabled?: boolean; demoEnabled?: boolean }) {
    if (patch.registrationEnabled !== undefined) {
      await this.settings.setBool(REGISTRATION_KEY, patch.registrationEnabled);
    }
    if (patch.demoEnabled !== undefined) {
      await this.demo.setEnabled(patch.demoEnabled);
    }
    return this.getSettings();
  }
}

/**
 * Refuses when `targetId` is the last real administrator. Counted with `isDemo: false` like
 * the promotion at boot: the read-only demo account administers nothing. The rows are
 * locked so two administrators demoting each other at once cannot both see the other left.
 */
async function refuseLastAdmin(
  tx: Prisma.TransactionClient,
  targetId: string,
  refusal: MessageKey,
): Promise<void> {
  const admins = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "User" WHERE role = 'admin' AND "isDemo" = false FOR UPDATE`;
  if (admins.length <= 1 && admins.some((a) => a.id === targetId)) {
    throw new ForbiddenException(msg(refusal));
  }
}

import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { isDatabaseUnreachable } from '../prisma/unreachable';
import { SMTP_KEY } from '../mail/mail.service';
import { SecretCryptoService, secretContext, type EncryptedSecret } from './secret-crypto.service';

/**
 * Reseals, in one transaction, every secret stored without a key id or a context, then
 * stops reading that format. A secret that does not open under this key is left as it is:
 * it was unreadable before and stays so. Idempotent.
 */
@Injectable()
export class SecretResealService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SecretResealService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      // A row is a millisecond or two, so Prisma's five seconds would cap the instance size; and
      // the demonstration's one connection is busy seeding, so its two seconds to start are too few.
      const count = await this.prisma.$transaction(
        async (tx) => {
          let resealed = 0;
          const users = await tx.user.findMany({
            where: { totpSecret: { not: null } },
            select: { id: true, totpSecret: true },
          });
          for (const { id, totpSecret } of users) {
            const fresh = this.reseal(totpSecret!, secretContext.totp(id));
            if (!fresh) continue;
            await tx.user.update({ where: { id }, data: { totpSecret: JSON.stringify(fresh) } });
            resealed++;
          }
          const relays = await tx.relay.findMany({
            where: { code: { not: null } },
            select: { userId: true, code: true },
          });
          for (const { userId, code } of relays) {
            const fresh = this.reseal(code!, secretContext.relayCode(userId));
            if (!fresh) continue;
            await tx.relay.update({ where: { userId }, data: { code: JSON.stringify(fresh) } });
            resealed++;
          }
          for (const cred of await tx.credential.findMany({ where: { keyId: null } })) {
            const fresh = this.reseal(cred, secretContext.credential(cred.userId, cred.provider));
            if (!fresh) continue;
            await tx.credential.update({ where: { id: cred.id }, data: fresh });
            resealed++;
          }
          const smtp = await tx.appSetting.findUnique({ where: { key: SMTP_KEY } });
          const stored = smtp && (JSON.parse(smtp.value) as { password: EncryptedSecret | null });
          const password =
            stored?.password && this.reseal(stored.password, secretContext.smtpPassword);
          if (password) {
            const value = JSON.stringify({ ...stored, password });
            await tx.appSetting.update({ where: { key: SMTP_KEY }, data: { value } });
            resealed++;
          }
          return resealed;
        },
        { maxWait: 120_000, timeout: 120_000 },
      );
      this.secrets.retireLegacy();
      if (count) this.logger.log(`${count} stored secret(s) resealed with a key id and a context`);
    } catch (err) {
      if (!isDatabaseUnreachable(err)) throw err;
      this.logger.warn('Database unreachable at boot: stored secrets resealed next start');
    }
  }

  /** The secret in the new format, or null when it already is one or does not open. */
  private reseal(stored: EncryptedSecret | string, context: string): EncryptedSecret | null {
    try {
      const secret = typeof stored === 'string' ? (JSON.parse(stored) as EncryptedSecret) : stored;
      if (secret.keyId) return null;
      return this.secrets.encrypt(this.secrets.decrypt(secret, context), context);
    } catch {
      return null;
    }
  }
}

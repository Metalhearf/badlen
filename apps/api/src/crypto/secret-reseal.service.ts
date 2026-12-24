import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DB, type Db } from '../prisma/db';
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
    @Inject(DB) private readonly db: Db,
    private readonly secrets: SecretCryptoService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      // A row is a millisecond or two, so a cap of seconds would limit the instance size.
      const count = await this.db.transaction(
        async (tx) => {
          let resealed = 0;
          const users = await tx.orm.public.User.where((u) => u.totpSecret.isNotNull())
            .select('id', 'totpSecret')
            .all();
          for (const { id, totpSecret } of users) {
            const fresh = this.reseal(totpSecret!, secretContext.totp(id));
            if (!fresh) continue;
            await tx.orm.public.User.where({ id }).updateAll({ totpSecret: JSON.stringify(fresh) });
            resealed++;
          }
          const relays = await tx.orm.public.Relay.where((r) => r.code.isNotNull())
            .select('userId', 'code')
            .all();
          for (const { userId, code } of relays) {
            const fresh = this.reseal(code!, secretContext.relayCode(userId));
            if (!fresh) continue;
            await tx.orm.public.Relay.where({ userId }).updateAll({ code: JSON.stringify(fresh) });
            resealed++;
          }
          for (const cred of await tx.orm.public.Credential.where({ keyId: null }).all()) {
            const fresh = this.reseal(cred, secretContext.credential(cred.userId, cred.provider));
            if (!fresh) continue;
            const { ciphertext, iv, authTag, keyId } = fresh;
            await tx.orm.public.Credential.where({ id: cred.id }).updateAll({
              ciphertext,
              iv,
              authTag,
              keyId: keyId ?? null,
            });
            resealed++;
          }
          const smtp = await tx.orm.public.AppSetting.where({ key: SMTP_KEY }).first();
          const stored = smtp && (JSON.parse(smtp.value) as { password: EncryptedSecret | null });
          const password =
            stored?.password && this.reseal(stored.password, secretContext.smtpPassword);
          if (password) {
            const value = JSON.stringify({ ...stored, password });
            await tx.orm.public.AppSetting.where({ key: SMTP_KEY }).updateAll({ value });
            resealed++;
          }
          return resealed;
        },
        { timeout: 120_000 },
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

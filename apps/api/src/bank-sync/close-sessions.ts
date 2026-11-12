import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { secretContext, type SecretCryptoService } from '../crypto/secret-crypto.service';
import { toJson } from '../common/json';
import { EnableBankingClient, EnableBankingError } from './enable-banking.client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const logger = new Logger('BankSessions');

/** The bank sessions these accounts read through. */
export function bankSessionsOf(accounts: { connectorMeta: unknown }[]): Set<string> {
  const ids = accounts
    .map((a) => a.connectorMeta as { provider?: string; sessionId?: string } | null)
    .filter((m) => m?.provider === 'enablebanking' && UUID.test(m.sessionId ?? ''))
    .map((m) => m!.sessionId!);
  return new Set(ids);
}

/**
 * Ends these consents at the bank with the reader's stored key. Best effort: without a key,
 * or with a bank that does not answer, the act the reader asked for goes on regardless.
 */
export async function closeBankSessions(
  prisma: PrismaService,
  secrets: SecretCryptoService,
  userId: string,
  sessions: Iterable<string>,
): Promise<void> {
  await (
    await bankSessionsCloser(prisma, secrets, userId, sessions)
  )();
}

/**
 * Reads the key now and closes later, once the rows that hold it may be gone. Whatever the bank
 * answers, an account still reading through a closed session is left to reconnect; without a
 * key that opens, nothing was asked of the bank and every session stays as it was.
 */
export async function bankSessionsCloser(
  prisma: PrismaService,
  secrets: SecretCryptoService,
  userId: string,
  sessions: Iterable<string>,
): Promise<() => Promise<void>> {
  const ids = new Set(sessions);
  if (!ids.size) return async () => undefined;
  const close = await deleter(prisma, secrets, userId, [...ids]);
  if (!close) return async () => undefined;
  return async () => {
    await close();
    for (const a of await prisma.account.findMany({ where: { userId } })) {
      const [id] = bankSessionsOf([a]);
      if (!id || !ids.has(id)) continue;
      await prisma.account.updateMany({
        where: { id: a.id, connectorMeta: { equals: toJson(a.connectorMeta) } },
        data: { connectorMeta: toJson({ ...(a.connectorMeta as object), reconnect: true }) },
      });
    }
  };
}

async function deleter(
  prisma: PrismaService,
  secrets: SecretCryptoService,
  userId: string,
  ids: string[],
): Promise<(() => Promise<void>) | null> {
  const warn = (err: unknown) =>
    logger.warn(
      `bank session close failed: ${err instanceof EnableBankingError ? err.status : (err as Error).name}`,
    );
  try {
    const cred = await prisma.credential.findFirst({
      where: { userId, provider: 'enablebanking' },
    });
    if (!cred?.label) return null;
    const pem = secrets.decrypt(cred, secretContext.credential(userId, 'enablebanking'));
    const client = new EnableBankingClient(cred.label, pem);
    return async () => {
      for (const id of ids) await client.deleteSession(id).catch(warn);
    };
  } catch (err) {
    warn(err);
    return null;
  }
}

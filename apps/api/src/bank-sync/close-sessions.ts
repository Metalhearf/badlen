import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';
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
  const ids = [...sessions];
  if (!ids.length) return;
  const warn = (err: unknown) =>
    logger.warn(
      `bank session close failed: ${err instanceof EnableBankingError ? err.status : (err as Error).name}`,
    );
  try {
    const cred = await prisma.credential.findFirst({
      where: { userId, provider: 'enablebanking' },
    });
    if (!cred?.label) return;
    const client = new EnableBankingClient(cred.label, secrets.decrypt(cred));
    for (const id of ids) await client.deleteSession(id).catch(warn);
  } catch (err) {
    warn(err);
  }
}

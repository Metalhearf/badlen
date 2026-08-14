import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { toJson } from '../common/json';
import { msg, msgWith } from '../common/errors';

// The three providers the settings screen offers a key field for, and the whole of what
// `set` accepts: any other name comes back a 400 that quotes it. The union type below is
// derived from this list, so the two can never drift apart.
//
// Only `moralis` is ever read back. AccountsService.userKey reopens that row on a wallet
// sync and hands the key to EthService, which is what buys ERC-20 token detection on an
// Ethereum address. The `coingecko` and `openfigi` rows are sealed, stored, and opened by
// nobody: the keys those two APIs really receive are COINGECKO_DEMO_KEY and
// OPENFIGI_API_KEY, read once from the environment in the constructors of PriceService
// and OpenFigiService, and no method of either takes a per-user key. A reader who pastes
// a CoinGecko key into the settings screen therefore has it encrypted with
// SECRET_ENCRYPTION_KEY and sent to nobody, while the help text beside the field promises
// it raises their rate limits.
//
// That is a gap rather than a rule, and it is written down rather than smoothed over,
// because this list used to be introduced as the providers the app knows how to use, and
// the paragraph below states the rule that made `claude` leave. Two of the three break
// that rule today. Nothing structural stands in the way of closing it: both services are
// reached from per-user paths, the 2am walk in SnapshotsService.runForAll included, since
// that one iterates users one at a time. It simply was never wired.
//
// `claude` was here for the statement extraction, which had no caller and went with the
// import surface. A provider nobody reads is an invitation to paste a key for nothing, so
// it left too; it comes back with the extraction if imports ever ship.
export const CREDENTIAL_PROVIDERS = ['moralis', 'coingecko', 'openfigi'] as const;
type CredentialProvider = (typeof CREDENTIAL_PROVIDERS)[number];

export interface CredentialInfo {
  provider: string;
  label: string | null;
  hint: string | null;
  configured: boolean;
  /**
   * Whether the stored row still opens under the SECRET_ENCRYPTION_KEY this instance
   * runs on. False means the row is there and its plaintext is gone for good.
   */
  readable: boolean;
  updatedAt: Date;
}

@Injectable()
export class CredentialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
  ) {}

  /**
   * The stored rows, each one opened to see whether it still opens.
   *
   * The hint is the last four characters of the key, written in the clear beside the
   * ciphertext, so a row restored into an instance running on another
   * SECRET_ENCRYPTION_KEY still prints a plausible `configured ••••3456` while its
   * plaintext is unreachable. That is the one thing this screen must not say, so the
   * row is decrypted here rather than assumed readable: three rows of some thirty
   * bytes is a cost worth paying to never claim a key the instance cannot use.
   */
  async list(userId: string): Promise<CredentialInfo[]> {
    const creds = await this.prisma.credential.findMany({ where: { userId } });
    return creds.map((c) => ({
      provider: c.provider,
      label: c.label,
      hint: (c.meta as { hint?: string } | null)?.hint ?? null,
      configured: true,
      readable: this.opens(c),
      updatedAt: c.updatedAt,
    }));
  }

  private opens(cred: { ciphertext: string; iv: string; authTag: string }): boolean {
    try {
      this.secrets.decrypt(cred);
      return true;
    } catch {
      return false;
    }
  }

  async set(userId: string, provider: string, value: string, label?: string): Promise<void> {
    if (!CREDENTIAL_PROVIDERS.includes(provider as CredentialProvider)) {
      throw new BadRequestException(msgWith('credential.unknownProvider', provider));
    }
    const trimmed = value.trim();
    if (!trimmed) throw new BadRequestException(msg('credential.emptyValue'));

    const enc = this.secrets.encrypt(trimmed);
    const meta = toJson({ hint: trimmed.slice(-4) });
    const existing = await this.prisma.credential.findFirst({ where: { userId, provider } });

    if (existing) {
      await this.prisma.credential.update({
        where: { id: existing.id },
        data: { ciphertext: enc.ciphertext, iv: enc.iv, authTag: enc.authTag, label, meta },
      });
    } else {
      await this.prisma.credential.create({
        data: {
          userId,
          provider,
          label,
          ciphertext: enc.ciphertext,
          iv: enc.iv,
          authTag: enc.authTag,
          meta,
        },
      });
    }
  }

  async remove(userId: string, provider: string): Promise<void> {
    const res = await this.prisma.credential.deleteMany({ where: { userId, provider } });
    if (res.count === 0) throw new NotFoundException(msg('credential.notFound'));
  }

  /** Decrypt a stored secret for internal use; null if not configured. */
  async get(userId: string, provider: string): Promise<string | null> {
    const cred = await this.prisma.credential.findFirst({ where: { userId, provider } });
    if (!cred) return null;
    return this.secrets.decrypt({
      ciphertext: cred.ciphertext,
      iv: cred.iv,
      authTag: cred.authTag,
    });
  }
}

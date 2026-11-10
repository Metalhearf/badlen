import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { SecretCryptoService, type EncryptedSecret } from './secret-crypto.service';
import { AuthService } from '../auth/auth.service';
import { AccountsService } from '../accounts/accounts.service';
import { FakePrisma } from '../common/fake-prisma';
import type { PrismaService } from '../prisma/prisma.service';
import { readSource, sources } from '../common/sources';

function makeService(): SecretCryptoService {
  const key = randomBytes(32).toString('base64');
  const config = { get: () => key, getOrThrow: () => key } as unknown as ConfigService;
  return new SecretCryptoService(config as never);
}

describe('SecretCryptoService', () => {
  it('round-trips a secret', () => {
    const svc = makeService();
    const enc = svc.encrypt('my-btc-xpub-secret');
    expect(enc.ciphertext).not.toContain('my-btc');
    expect(svc.decrypt(enc)).toBe('my-btc-xpub-secret');
  });

  it('produces a fresh IV each time', () => {
    const svc = makeService();
    const a = svc.encrypt('same');
    const b = svc.encrypt('same');
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects a tampered ciphertext', () => {
    const svc = makeService();
    const enc = svc.encrypt('sensitive');
    const tampered = { ...enc, authTag: Buffer.from('0'.repeat(16)).toString('base64') };
    expect(() => svc.decrypt(tampered)).toThrow();
  });

  it('refuses a shortened tag, which would check fewer bits', () => {
    const svc = makeService();
    const enc = svc.encrypt('sensitive');
    const short = {
      ...enc,
      authTag: Buffer.from(enc.authTag, 'base64').subarray(0, 4).toString('base64'),
    };
    expect(() => svc.decrypt(short)).toThrow();
  });
});

const REPO = join(__dirname, '..', '..', '..', '..');
/** Code with its comments taken out, so a docblock naming a symbol is not a use of it. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/**
 * What this key really protects, checked rather than recited.
 *
 * A wallet address never goes near this cipher: it is written in the clear on
 * `Account.connectorMeta`, because it is public by construction. There is no Claude key,
 * because there is no `claude` provider. What a list of this key's contents must not
 * leave out is the TOTP secret, which is encrypted with it: a reader asking what a leaked
 * `SECRET_ENCRYPTION_KEY` costs them is asking about their 2FA secret too.
 *
 * The sentence is the answer to a security question, so the two halves are pinned from
 * both sides: behaviourally, by watching what a real 2FA setup and a real wallet
 * creation hand to the cipher, and statically, by the set of files allowed to reach it
 * at all, so a fifth consumer makes this go red instead of quietly joining the list.
 */
describe('what SECRET_ENCRYPTION_KEY really protects', () => {
  it('encrypts the TOTP secret, the half the old sentence left out', async () => {
    const secrets = makeService();
    let stored: string | null = null;
    const prisma = {
      user: {
        findUnique: async () => ({ id: 'u-1', username: 'ada' }),
        updateMany: async ({ data }: { data: { totpSecret: string } }) => {
          stored = data.totpSecret;
          return { count: 1 };
        },
      },
    } as unknown as PrismaService;

    const auth = new AuthService(prisma, null as never, null as never, secrets, null as never);
    const setup = await auth.setupTotp('u-1');

    // The column holds an envelope, not the secret: the base32 string the reader
    // types into their authenticator appears nowhere in what was written.
    expect(stored).not.toBeNull();
    expect(stored!).not.toContain(setup.secret);
    const envelope = JSON.parse(stored!) as EncryptedSecret;
    expect(Object.keys(envelope).sort()).toEqual(['authTag', 'ciphertext', 'iv']);
    expect(secrets.decrypt(envelope)).toBe(setup.secret);
  });

  it('writes a wallet address in the clear, and stores no credential for it', async () => {
    const secrets = makeService();
    const encrypt = vi.spyOn(secrets, 'encrypt');
    const decrypt = vi.spyOn(secrets, 'decrypt');
    const db = new FakePrisma();
    db.seed('user', [{ id: 'u1', email: 'a@b.test', role: 'user' }]);
    const eth = {
      getBalance: async (address: string) => ({
        chain: 'ETH',
        address,
        source: 'moralis',
        balances: [],
      }),
    };
    const service = new AccountsService(
      db.client(),
      secrets,
      undefined as never,
      eth as never,
      { getCryptoPricesEur: async () => ({}) } as never,
      undefined as never,
      undefined as never,
      undefined as never,
    );

    const address = '0x1234567890abcdef1234567890abcdef12345678';
    await service.create('u1', {
      name: 'Grimoire',
      type: 'crypto_wallet',
      chain: 'ETH',
      address,
    } as never);

    const account = db.rows('account')[0]!;
    expect(account.connectorMeta).toEqual({ chain: 'ETH', address });
    expect(JSON.stringify(account)).toContain(address);
    // Nothing was sealed and nothing was opened: the address did not touch the cipher,
    // and no Credential row was written for it under any provider name.
    expect(encrypt).not.toHaveBeenCalled();
    expect(decrypt).not.toHaveBeenCalled();
    expect(db.rows('credential')).toEqual([]);
  });

  // The two bank-sync additions open the reader's bank key to close a consent: on an
  // account deleted, a key replaced, or everything erased. The demonstration seal a key that
  // signs nothing, so its syncs screen shows the configured state. An administrator deleting
  // a reader closes that reader's consents the same way.
  it('is reached by eleven files and no twelfth', () => {
    const users = sources(
      (file) => file !== 'crypto/secret-crypto.service.ts' && file !== 'crypto/crypto.module.ts',
    )
      .filter(({ text }) => stripComments(text).includes('SecretCryptoService'))
      .map(({ file }) => file)
      .sort();

    expect(users).toEqual([
      'accounts/accounts.service.ts',
      'admin/admin.service.ts',
      'auth/auth.service.ts',
      'bank-sync/bank-sync.service.ts',
      'bank-sync/close-sessions.ts',
      'credentials/credentials.service.ts',
      'data-io/data-io.service.ts',
      'data-io/wipe.service.ts',
      'demo/demo-seed.service.ts',
      'hand-over/relay.service.ts',
      'mail/mail.service.ts',
    ]);
  });

  it('names, in the schema, the provider the service really accepts', () => {
    const schema = readFileSync(join(REPO, 'apps', 'api', 'prisma', 'schema.prisma'), 'utf8');
    const cited = /provider\s+String\s+\/\/\s*([a-z_|]+)/.exec(schema)?.[1]?.split('|') ?? [];

    const source = readSource('credentials/credentials.service.ts');
    const declared = [
      ...(/CREDENTIAL_PROVIDERS = \[([^\]]+)\]/.exec(source)?.[1] ?? '').matchAll(/'([^']+)'/g),
    ].map((m) => m[1]);

    expect(declared).toEqual(['moralis', 'enablebanking']);
    expect(cited).toEqual(declared);
    // Three names the schema must not offer as examples: they are not providers this
    // build accepts, and two of them stand for a secret it never stores.
    expect(schema).not.toMatch(/btc_address|eth_address|\bclaude\b/);
  });
});

import { describe, it, expect, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { SecretCryptoService, type EncryptedSecret } from './secret-crypto.service';
import { AuthService } from '../auth/auth.service';
import { AccountsService } from '../accounts/accounts.service';
import { FakePrisma } from '../common/fake-prisma';
import type { PrismaService } from '../prisma/prisma.service';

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
});

const REPO = join(__dirname, '..', '..', '..', '..');
const API_SRC = join(__dirname, '..');

/** Every non-generated, non-test source of the API, with its path relative to `src`. */
function apiSources(dir = API_SRC, prefix = ''): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'generated') continue;
    const here = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...apiSources(join(dir, entry.name), here));
    } else if (entry.name.endsWith('.ts') && !entry.name.includes('.test.')) {
      out.push({ path: here, text: readFileSync(join(dir, entry.name), 'utf8') });
    }
  }
  return out;
}

/** Code with its comments taken out, so a docblock naming a symbol is not a use of it. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/**
 * What this key really protects, checked rather than recited.
 *
 * The docblock above used to answer "crypto addresses, provider API keys, Claude key",
 * and all three parts were wrong in a different way. A wallet address never goes near
 * this cipher: it is written in the clear on `Account.connectorMeta`, because it is
 * public by construction. There is no Claude key, since the `claude` provider left with
 * the statement extraction. And the omission was the expensive part: the TOTP secret is
 * encrypted with this key and was not on the list, so a reader asking what a leaked
 * `SECRET_ENCRYPTION_KEY` costs them got an answer that left out the 2FA secret.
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
        findUniqueOrThrow: async () => ({ id: 'u-1', username: 'ada' }),
        update: async ({ data }: { data: { totpSecret: string } }) => {
          stored = data.totpSecret;
          return { id: 'u-1' };
        },
      },
    } as unknown as PrismaService;

    const auth = new AuthService(prisma, null as never, null as never, secrets);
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
      name: 'Ledger',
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
    expect(account.connectorId ?? null).toBeNull();
  });

  it('is reached by four services and no fifth', () => {
    const users = apiSources()
      .filter(({ path }) => path !== 'crypto/secret-crypto.service.ts')
      .filter(({ path }) => path !== 'crypto/crypto.module.ts')
      .filter(({ text }) => stripComments(text).includes('SecretCryptoService'))
      .map(({ path }) => path)
      .sort();

    expect(users).toEqual([
      'accounts/accounts.service.ts',
      'auth/auth.service.ts',
      'credentials/credentials.service.ts',
      'data-io/data-io.service.ts',
    ]);
  });

  it('names, in the schema, the providers the service really accepts', () => {
    const schema = readFileSync(join(REPO, 'apps', 'api', 'prisma', 'schema.prisma'), 'utf8');
    const cited = /provider\s+String\s+\/\/\s*([a-z_|]+)/.exec(schema)?.[1]?.split('|') ?? [];

    const source = readFileSync(join(API_SRC, 'credentials', 'credentials.service.ts'), 'utf8');
    const declared = [
      ...(/CREDENTIAL_PROVIDERS = \[([^\]]+)\]/.exec(source)?.[1] ?? '').matchAll(/'([^']+)'/g),
    ].map((m) => m[1]);

    expect(declared).toEqual(['moralis', 'coingecko', 'openfigi']);
    expect(cited).toEqual(declared);
    // The three names the schema used to offer as examples are not providers this
    // build accepts, and two of them stood for a secret it never stores.
    expect(schema).not.toMatch(/btc_address|eth_address|\bclaude\b/);
  });
});

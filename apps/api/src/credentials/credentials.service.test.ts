import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { CREDENTIAL_PROVIDERS, CredentialsService } from './credentials.service';
import { AccountsService } from '../accounts/accounts.service';
import { PriceService } from '../integrations/price.service';
import { OpenFigiService } from '../integrations/openfigi.service';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import type { Db } from '../prisma/db';

function makeSecrets(): SecretCryptoService {
  const key = randomBytes(32).toString('base64');
  const config = { get: () => key, getOrThrow: () => key } as unknown as ConfigService;
  return new SecretCryptoService(config as never);
}

/**
 * Provider names this build no longer accepts, which a database that has been through an
 * older build still holds a row for. Nothing deletes them: they are exported, restored and
 * listed like any other row, and opened by nobody.
 */
const LEGACY_PROVIDERS = ['coingecko', 'openfigi'];

/** A user owning an Ethereum wallet, with a stored key under every provider name. */
async function seedWalletWithEveryKey(
  db: TestDatabase,
  secrets: SecretCryptoService,
): Promise<void> {
  await seedUser(db);
  await db.seed('Account', [
    {
      id: 'acc-eth',
      userId: 'u1',
      name: 'Grimoire',
      type: 'crypto_wallet',
      currency: 'EUR',
      connectorMeta: { chain: 'ETH', address: '0xabc' },
    },
  ]);
  await db.seed(
    'Credential',
    [...CREDENTIAL_PROVIDERS, ...LEGACY_PROVIDERS].map((provider) => ({
      id: `cred-${provider}`,
      userId: 'u1',
      provider,
      label: null,
      meta: null,
      ...secrets.encrypt(`secret-for-${provider}`, secretContext.credential('u1', provider)),
    })),
  );
}

async function seedUser(db: TestDatabase): Promise<void> {
  await db.seed('User', [
    { id: 'u1', email: 'a@b.test', username: 'a', passwordHash: 'x', role: 'user' },
  ]);
}

/** The providers of the stored rows, sorted. */
async function storedProviders(db: TestDatabase): Promise<string[]> {
  const rows = await db.db.orm.public.Credential.select('provider').all();
  return rows.map((c) => c.provider).sort();
}

/** An AccountsService with only the collaborators a wallet sync reaches. */
function makeAccounts(
  db: Db,
  secrets: SecretCryptoService,
  eth: { getBalance: (address: string, opts: { moralisKey?: string }) => Promise<unknown> },
): AccountsService {
  return new AccountsService(
    db,
    secrets,
    undefined as never,
    eth as never,
    { getCryptoPricesEur: async () => ({}) } as never,
    undefined as never,
    undefined as never,
    undefined as never,
  );
}

afterEach(() => vi.unstubAllGlobals());

/**
 * Every provider key this service stores is a key something reads, and there is one.
 *
 * The screen used to offer three fields. Only the Moralis row was ever reopened; the keys
 * CoinGecko and OpenFIGI really receive come from the environment, and no method of either
 * service takes a per-user key, so a CoinGecko key pasted into the settings screen was
 * encrypted, stored and sent to nobody. The two fields are gone, and the claim is held
 * down from both ends: the one read that exists is watched end to end, and the two that
 * never existed are pinned by showing where the key those APIs receive really comes from.
 * A twin case for each half keeps the pair from passing on an empty sync.
 */
describe('the provider keys this service stores, against the ones something reads', () => {
  it('reopens the Moralis row and hands the key to the chain client', async () => {
    const secrets = makeSecrets();
    const db = await emptyDatabase();
    await seedWalletWithEveryKey(db, secrets);

    const seen: Array<{ address: string; opts: { moralisKey?: string } }> = [];
    const eth = {
      getBalance: async (address: string, opts: { moralisKey?: string }) => {
        seen.push({ address, opts });
        return { chain: 'ETH', address, source: 'moralis', balances: [] };
      },
    };

    await makeAccounts(db.db, secrets, eth).sync('u1', 'acc-eth');

    // The stored ciphertext, not the provider name, is what reaches EthService.
    expect(seen).toHaveLength(1);
    expect(seen[0]!.opts.moralisKey).toBe('secret-for-moralis');
  });

  it('opens that one row and no other, with the old rows still stored beside it', async () => {
    const secrets = makeSecrets();
    const decrypt = vi.spyOn(secrets, 'decrypt');
    const db = await emptyDatabase();
    await seedWalletWithEveryKey(db, secrets);

    const eth = {
      getBalance: async (address: string) => ({
        chain: 'ETH',
        address,
        source: 'moralis',
        balances: [],
      }),
    };

    await makeAccounts(db.db, secrets, eth).sync('u1', 'acc-eth');

    // A row per provider is there for the taking, two of them left over from a build that
    // offered a field for them, and exactly one is opened. Without the twin case above
    // this could pass on a sync that opened nothing at all.
    expect(await storedProviders(db)).toHaveLength(4);
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(decrypt.mock.results[0]!.value).toBe('secret-for-moralis');
  });

  /**
   * What the settings screen says about a row it cannot open.
   *
   * This is the shape of a `pg_dump` restored into an instance running on another
   * SECRET_ENCRYPTION_KEY: the rows come back byte for byte, the hint beside them is
   * in the clear, and the plaintext is gone. A listing that answers `configured` on the
   * strength of the row existing prints `configured ••••3456` about a key nothing can
   * use, and the reader learns otherwise only from a wallet sync that blames the
   * provider.
   */
  it('reports a row it cannot open as unreadable, hint and all', async () => {
    const db = await emptyDatabase();
    const written = makeSecrets();
    await seedUser(db);
    await db.seed('Credential', [
      {
        id: 'cred-moralis',
        userId: 'u1',
        provider: 'moralis',
        label: null,
        meta: { hint: '3456' },
        updatedAt: new Date('2026-08-14T00:00:00Z'),
        ...written.encrypt('moralis-key-ending-3456', secretContext.credential('u1', 'moralis')),
      },
    ]);

    const sameKey = await new CredentialsService(db.db, written).list('u1');
    expect(sameKey[0]).toMatchObject({ configured: true, readable: true, hint: '3456' });

    // The same row, on an instance that has never seen the key that wrote it.
    const other = await new CredentialsService(db.db, makeSecrets()).list('u1');
    expect(other[0]).toMatchObject({ configured: true, readable: false, hint: '3456' });
  });

  it('refuses a wallet sync by naming the key, rather than by a bare failure', async () => {
    const db = await emptyDatabase();
    await seedWalletWithEveryKey(db, makeSecrets());

    const eth = { getBalance: async () => ({ chain: 'ETH', address: '0xabc', balances: [] }) };
    // The same rows, on an instance running on another key.
    const sync = makeAccounts(db.db, makeSecrets(), eth).sync('u1', 'acc-eth');

    // A bare AES failure came back as a 500 with no sentence in it, which reads as
    // the provider being down: the one thing that is not happening here.
    await expect(sync).rejects.toMatchObject({ status: 400 });
    await expect(sync).rejects.toThrow(/clé de chiffrement/);
  });

  it('refuses the provider names the screen no longer offers, and keeps their rows', async () => {
    const secrets = makeSecrets();
    const db = await emptyDatabase();
    await seedWalletWithEveryKey(db, secrets);
    const service = new CredentialsService(db.db, secrets);

    for (const provider of LEGACY_PROVIDERS) {
      await expect(service.set('u1', provider, 'CG-DEMO-9f2a')).rejects.toMatchObject({
        status: 400,
      });
    }

    // Refusing a write is not deleting a row: the reader's own data is theirs to remove,
    // and `list` still shows it so they can.
    const listed = (await service.list('u1')).map((c) => c.provider).sort();
    expect(listed).toEqual(['coingecko', 'enablebanking', 'moralis', 'openfigi']);
    await service.remove('u1', 'coingecko');
    expect(await storedProviders(db)).toEqual(['enablebanking', 'moralis', 'openfigi']);
  });

  it('shows no character of a bank key, even one stored with a hint before', async () => {
    const db = await emptyDatabase();
    await seedUser(db);
    const service = new CredentialsService(db.db, makeSecrets());
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    await service.set('u1', 'enablebanking', pem, 'app-id-0001');
    expect(await db.db.orm.public.Credential.select('meta').all()).toEqual([{ meta: {} }]);
    await db.sql(`UPDATE "Credential" SET meta = $1`, [JSON.stringify({ hint: 'Zg==' })]);
    expect((await service.list('u1'))[0]).toMatchObject({ hint: null, readable: true });
  });

  it('refuses a bank key that is not a private key, or that names no application', async () => {
    const db = await emptyDatabase();
    await seedUser(db);
    const service = new CredentialsService(db.db, makeSecrets());
    const pem = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    for (const [value, label] of [
      ['-----BEGIN PRIVATE KEY-----\nAbCd==\n-----END PRIVATE KEY-----', 'app-id-0001'],
      [pem, undefined],
      [pem, 'app id'],
    ] as const) {
      await expect(service.set('u1', 'enablebanking', value, label)).rejects.toMatchObject({
        status: 400,
      });
    }
    expect(await db.db.orm.public.Credential.all()).toEqual([]);
  });

  it('sends CoinGecko the environment key, and has no field that could send a stored one', async () => {
    const calls: Array<Record<string, string>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        calls.push(init.headers as Record<string, string>);
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      }),
    );

    const withKey = new PriceService({
      get: () => 'env-coingecko-key',
    } as unknown as ConfigService as never);
    await withKey.getCryptoPricesEur(['bitcoin']);
    expect(calls[0]!['x-cg-demo-api-key']).toBe('env-coingecko-key');

    // Nothing else can put a key on that request: the method takes coin ids and the
    // service is constructed from the config alone, with no user and no Prisma client.
    const withoutKey = new PriceService({
      get: () => undefined,
    } as unknown as ConfigService as never);
    await withoutKey.getCryptoPricesEur(['bitcoin']);
    expect(calls[1]!['x-cg-demo-api-key']).toBeUndefined();
  });

  it('sends OpenFIGI the environment key, and has no field that could send a stored one', async () => {
    const calls: Array<Record<string, string>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        calls.push(init.headers as Record<string, string>);
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => [{ data: [{ ticker: 'MPFR', exchCode: 'FP' }] }],
        });
      }),
    );

    const withKey = new OpenFigiService({
      get: () => 'env-openfigi-key',
    } as unknown as ConfigService as never);
    await withKey.resolveIsin('ZZTESTETF018');
    expect(calls[0]!['X-OPENFIGI-APIKEY']).toBe('env-openfigi-key');

    const withoutKey = new OpenFigiService({
      get: () => undefined,
    } as unknown as ConfigService as never);
    await withoutKey.resolveIsin('ZZTESTETF018');
    expect(calls[1]!['X-OPENFIGI-APIKEY']).toBeUndefined();
  });
});

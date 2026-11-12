// @vitest-environment node
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { cheapHash } from '../common/cheap-hash';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsService } from '../accounts/accounts.service';
import { CredentialsService } from '../credentials/credentials.service';
import { AuthService } from '../auth/auth.service';
import { WipeService } from '../data-io/wipe.service';
import { DataIoService } from '../data-io/data-io.service';
import { AdminService } from '../admin/admin.service';
import { bankSessionsCloser } from './close-sessions';

const pem = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048 })
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();
const PEM = pem();
const PASSWORD = 'un-mot-de-passe-de-test';
const SHARED = randomUUID();
const OWN = randomUUID();
const key = randomBytes(32).toString('base64');
const secrets = new SecretCryptoService({ get: () => key, getOrThrow: () => key } as never);
const linked = (sessionId: string) => ({
  provider: 'enablebanking',
  sessionId,
  accountUid: randomUUID(),
  identificationHash: 'h',
  authorizedAt: new Date().toISOString(),
});

let hash: string;
beforeAll(async () => {
  hash = await cheapHash(PASSWORD);
});
afterEach(() => vi.restoreAllMocks());

function world(sealedWith = secrets) {
  const db = new FakePrisma();
  db.seed('user', [
    { id: 'u1', email: 'a@b.test', role: 'user', isDemo: false, passwordHash: hash },
    { id: 'u2', email: 'c@d.test', role: 'user', isDemo: false, passwordHash: hash },
  ]);
  const account = (id: string, connectorMeta: object | null) => ({
    id,
    userId: 'u1',
    name: id,
    type: 'checking',
    currency: 'EUR',
    syncMode: connectorMeta ? 'connector' : 'manual',
    connectorMeta,
  });
  db.seed('account', [
    account('a1', linked(SHARED)),
    account('a2', linked(SHARED)),
    account('a3', linked(OWN)),
  ]);
  db.seed('credential', [
    {
      id: 'c1',
      userId: 'u1',
      provider: 'enablebanking',
      label: 'app-old-0001',
      ...sealedWith.encrypt(PEM, secretContext.credential('u1', 'enablebanking')),
    },
  ]);
  return db;
}

/** The bank, faked at `fetch`: the sessions closed, and the application each was closed by. */
function bank() {
  const closed: { id: string; app: string }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = new URL(String(url));
    const jwt = (init?.headers as Record<string, string>).Authorization.split(' ')[1]!;
    const app = JSON.parse(Buffer.from(jwt.split('.')[0]!, 'base64url').toString()).kid;
    if (init?.method === 'DELETE') closed.push({ id: u.pathname.split('/')[2]!, app });
    return new Response('{}', { status: 200 });
  });
  return closed;
}

const accounts = (db: FakePrisma) =>
  new AccountsService(
    db.client(),
    secrets,
    ...(Array(6).fill(undefined) as [never, never, never, never, never, never]),
  );
const auth = (db: FakePrisma) =>
  new AuthService(db.client(), {} as never, {} as never, secrets, {} as never);

describe('F5: the bank is told when the reader cuts the access', () => {
  it('closes the session of a deleted account, unless another account still reads it', async () => {
    const db = world();
    const closed = bank();
    await accounts(db).remove('u1', 'a1');
    expect(closed).toEqual([]);
    await accounts(db).remove('u1', 'a3');
    expect(closed).toEqual([{ id: OWN, app: 'app-old-0001' }]);
  });

  it('closes every session with the old key before a new key replaces it', async () => {
    const db = world();
    const closed = bank();
    await new CredentialsService(db.client(), secrets).set(
      'u1',
      'enablebanking',
      pem(),
      'app-new-0001',
    );
    expect(closed.map((c) => c.app)).toEqual(['app-old-0001', 'app-old-0001']);
    expect(closed.map((c) => c.id).sort()).toEqual([SHARED, OWN].sort());
    expect(db.rows('credential')[0]!.label).toBe('app-new-0001');
  });

  it('closes every session when the reader erases their data, or their whole account', async () => {
    for (const erase of [
      (db: FakePrisma) =>
        new WipeService(db.client(), auth(db), secrets).wipeFinancialData('u1', PASSWORD),
      (db: FakePrisma) => auth(db).deleteAccount('u1', PASSWORD),
    ]) {
      const db = world();
      const closed = bank();
      await erase(db);
      expect(closed.map((c) => c.id).sort()).toEqual([SHARED, OWN].sort());
      vi.restoreAllMocks();
    }
  });
});

describe('the security audit of 2026-11-05: every act that ends the key ends its consents', () => {
  const both = (closed: { id: string; app: string }[]) => {
    expect(closed.map((c) => c.app)).toEqual(['app-old-0001', 'app-old-0001']);
    expect(closed.map((c) => c.id).sort()).toEqual([SHARED, OWN].sort());
  };
  /** A sealed file, opened by a stand-in for the passphrase: the envelope is not under test. */
  const sealed = (inner: object) => ({ badlenEncryptedBackup: 1, inner });
  const dataIo = (db: FakePrisma) =>
    new DataIoService(db.client(), secrets, {
      open: async (f: { inner: unknown }) => f.inner,
    } as never);

  it('closes every session before the reader removes the key', async () => {
    const db = world();
    const closed = bank();
    await new CredentialsService(db.client(), secrets).remove('u1', 'enablebanking');
    both(closed);
    expect(db.rows('credential')).toEqual([]);
  });

  it('closes every session before an administrator deletes the reader', async () => {
    const db = world();
    db.seed('user', [{ id: 'root', role: 'admin', isDemo: false }]);
    const closed = bank();
    const admin = new AdminService(db.client(), {} as never, {} as never, {} as never, secrets);
    vi.spyOn(db.client(), '$queryRaw' as never).mockResolvedValue([{ id: 'root' }] as never);
    await admin.deleteUser('root', 'u1');
    both(closed);
  });

  it('leaves the consents open when the deletion is refused', async () => {
    const db = world();
    db.seed('user', [{ id: 'root', role: 'admin', isDemo: false }]);
    const closed = bank();
    const client = db.client();
    const admin = new AdminService(client, {} as never, {} as never, {} as never, secrets);
    // u1 is the last administrator.
    vi.spyOn(client, '$queryRaw' as never).mockResolvedValue([{ id: 'u1' }] as never);
    await expect(admin.deleteUser('root', 'u1')).rejects.toThrow();
    expect(closed).toEqual([]);
  });

  it('closes every session when a sealed restore brings another key, and none for the same key', async () => {
    const db = world();
    const own = await dataIo(db).export('u1', 'personal', { withSecrets: true });
    let closed = bank();
    await dataIo(db).import('u1', sealed(own) as never);
    expect(closed).toEqual([]);

    const other = structuredClone(own);
    other.secrets!.credentials[0] = {
      ...other.secrets!.credentials[0]!,
      label: 'app-file-0002',
      secret: pem(),
    };
    vi.restoreAllMocks();
    closed = bank();
    await dataIo(db).import('u1', sealed(other) as never);
    both(closed);
  });

  it('keeps the stored key when the file brings one the key screen would refuse', async () => {
    const db = world();
    const own = await dataIo(db).export('u1', 'personal', { withSecrets: true });
    for (const bad of [
      { label: 'bad id', secret: pem() },
      { label: 'app-file-0003', secret: 'not a key' },
    ]) {
      const other = structuredClone(own);
      other.secrets!.credentials[0] = { ...other.secrets!.credentials[0]!, ...bad };
      const closed = bank();
      const report = await dataIo(db).import('u1', sealed(other) as never);
      expect(closed).toEqual([]);
      expect(db.rows('credential')[0]!.label).toBe('app-old-0001');
      expect(report.skipped.find((s) => s.what === 'credentials')).toMatchObject({ count: 1 });
      vi.restoreAllMocks();
    }
  });

  it('leaves a bank link and its sync as they are when the reader restores a plain export', async () => {
    const db = world();
    const plain = await dataIo(db).export('u1', 'personal');
    const before = db.rows('account').map((a) => [a.syncMode, a.connectorMeta]);
    const closed = bank();
    await dataIo(db).import('u1', plain as never);
    expect(db.rows('account').map((a) => [a.syncMode, a.connectorMeta])).toEqual(before);
    expect(closed).toEqual([]);
  });

  it('closes, with the stored key, the session a sealed file replaces, unless another account still reads it', async () => {
    const db = world();
    const own = await dataIo(db).export('u1', 'personal', { withSecrets: true });
    const elsewhere = randomUUID();
    for (const a of own.accounts.filter((a) => a.name !== 'a2'))
      a.connectorMeta = { ...(a.connectorMeta as object), sessionId: elsewhere };
    const closed = bank();
    await dataIo(db).import('u1', sealed(own) as never);
    expect(closed).toEqual([{ id: OWN, app: 'app-old-0001' }]);
    expect(db.rows('account').find((a) => a.id === 'a3')!.connectorMeta).toMatchObject({
      sessionId: elsewhere,
    });
  });

  it('creates no bank link from a plain file', async () => {
    const db = world();
    const own = await dataIo(db).export('u1', 'personal', { withSecrets: true });
    const fresh = new FakePrisma();
    fresh.seed('user', [{ id: 'u1', isDemo: false }]);
    const { secrets: _, ...plain } = own;
    await dataIo(fresh).import('u1', plain as never);
    expect(fresh.rows('account')).toHaveLength(3);
    expect(fresh.rows('account').every((a) => !a.connectorMeta && a.syncMode !== 'connector')).toBe(
      true,
    );
  });
});

describe('the state machine audit of 2026-11-10: a consent closed is a link to reconnect', () => {
  const reconnect = (db: FakePrisma) =>
    db.rows('account').map((a) => (a.connectorMeta as { reconnect?: boolean }).reconnect);

  it('keeps the consents open when the same key is set again', async () => {
    const db = world();
    const closed = bank();
    await new CredentialsService(db.client(), secrets).set(
      'u1',
      'enablebanking',
      PEM,
      'app-old-0001',
    );
    expect(closed).toEqual([]);
    expect(reconnect(db)).toEqual([undefined, undefined, undefined]);
  });

  it('marks no account to reconnect when the stored key no longer opens and the same one comes back', async () => {
    const formerInstanceKey = randomBytes(32).toString('base64');
    const db = world(new SecretCryptoService({ getOrThrow: () => formerInstanceKey } as never));
    const closed = bank();
    await new CredentialsService(db.client(), secrets).set(
      'u1',
      'enablebanking',
      PEM,
      'app-old-0001',
    );
    expect(closed).toEqual([]);
    expect(reconnect(db)).toEqual([undefined, undefined, undefined]);
  });

  it('leaves every account read through a closed consent to reconnect', async () => {
    const db = world();
    bank();
    await new CredentialsService(db.client(), secrets).remove('u1', 'enablebanking');
    expect(reconnect(db)).toEqual([true, true, true]);
  });

  it('disconnects an account when it is archived, and closes its consent once nothing reads it', async () => {
    const db = world();
    db.seed('account', [
      {
        id: 'w1',
        userId: 'u1',
        type: 'crypto_wallet',
        currency: 'EUR',
        connectorMeta: { chain: 'ethereum', address: '0xabc' },
      },
    ]);
    const closed = bank();
    const archive = (id: string) => accounts(db).patch('u1', id, { archived: true } as never);
    const row = (id: string) => db.rows('account').find((a) => a.id === id)!;

    await archive('a1');
    expect(closed).toEqual([]);
    expect(row('a1').syncMode).toBe('manual');
    expect(row('a1').connectorMeta).not.toHaveProperty('sessionId');
    await archive('a3');
    expect(closed).toEqual([{ id: OWN, app: 'app-old-0001' }]);
    expect(row('a2').connectorMeta).toMatchObject({ sessionId: SHARED });
    await archive('w1');
    expect(row('w1').connectorMeta).toEqual({ chain: 'ethereum', address: '0xabc' });
  });

  it('closes no consent when the erasure fails', async () => {
    const db = world();
    const closed = bank();
    const client = db.client();
    vi.spyOn(client, '$transaction' as never).mockRejectedValue(new Error('rolled back') as never);
    await expect(
      new WipeService(client, auth(db), secrets).wipeFinancialData('u1', PASSWORD),
    ).rejects.toThrow('rolled back');
    expect(closed).toEqual([]);
  });
});

describe('I1: the bank identifiers stay on the server', () => {
  it('answers an account without its connector metadata', async () => {
    const db = world();
    const patched = await accounts(db).patch('u1', 'a1', { name: 'Renamed' });
    expect(patched).not.toHaveProperty('connectorMeta');
    expect(patched.name).toBe('Renamed');
  });

  it('leaves the bank link out of a plain export, and keeps it in a sealed one', async () => {
    const db = world();
    const service = new DataIoService(db.client(), secrets, {} as never);
    const plain = await service.export('u1', 'personal');
    expect(JSON.stringify(plain)).not.toContain(SHARED);
    expect(plain.accounts.every((a) => a.connectorMeta === null && a.syncMode === 'manual')).toBe(
      true,
    );
    const sealed = await service.export('u1', 'personal', { withSecrets: true });
    expect(JSON.stringify(sealed)).toContain(SHARED);
  });
});

describe('the security pass of 2026-11-10: removing the key holds no one up', () => {
  it('answers a missing key before reading a single account', async () => {
    const db = world();
    const client = db.client();
    await client.credential.deleteMany({});
    const read = vi.spyOn(client.account, 'findMany');
    await expect(
      new CredentialsService(client, secrets).remove('u1', 'enablebanking'),
    ).rejects.toThrow(NotFoundException);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads each account a fixed number of times, however many sessions close', async () => {
    bank();
    let reads = 0;
    const sessions = [...Array(200)].map(() => randomUUID());
    const rows = sessions.map((id, i) => {
      const meta = linked(id);
      return {
        id: `a${i}`,
        get connectorMeta() {
          reads++;
          return meta;
        },
      };
    });
    const prisma = {
      credential: {
        findFirst: async () => ({
          label: 'app-old-0001',
          ...secrets.encrypt(PEM, secretContext.credential('u1', 'enablebanking')),
        }),
      },
      account: { findMany: async () => rows, updateMany: async () => ({ count: 1 }) },
    };
    await (
      await bankSessionsCloser(prisma as never, secrets, 'u1', sessions)
    )();
    expect(reads).toBeLessThanOrEqual(3 * rows.length);
  });
});

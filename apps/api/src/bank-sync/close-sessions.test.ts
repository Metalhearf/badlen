// @vitest-environment node
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { cheapHash } from '../common/cheap-hash';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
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
/** An administrator who is not the reader. */
const ROOT = {
  id: 'root',
  email: 'root@b.test',
  username: 'root',
  role: 'admin',
  isDemo: false,
  passwordHash: 'x',
};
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

async function world(sealedWith = secrets) {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: 'u1', email: 'a@b.test', username: 'a', role: 'user', isDemo: false, passwordHash: hash },
    { id: 'u2', email: 'c@d.test', username: 'c', role: 'user', isDemo: false, passwordHash: hash },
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
  await db.seed('Account', [
    account('a1', linked(SHARED)),
    account('a2', linked(SHARED)),
    account('a3', linked(OWN)),
  ]);
  await db.seed('Credential', [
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

/** The rows of a table as a reader would see them, in a stable order. */
const rows = <T extends Record<string, unknown>>(db: TestDatabase, table: string) =>
  db.sql<T>(`SELECT * FROM "${table}" ORDER BY id`);
const accountRows = (db: TestDatabase) =>
  rows<{ id: string; syncMode: string; connectorMeta: unknown }>(db, 'Account');
const credentialRows = (db: TestDatabase) => rows<{ label: string | null }>(db, 'Credential');

const accounts = (db: TestDatabase) =>
  new AccountsService(
    db.db,
    secrets,
    ...(Array(6).fill(undefined) as [never, never, never, never, never, never]),
  );
const auth = (db: TestDatabase) =>
  new AuthService(db.db, {} as never, {} as never, secrets, {} as never);

describe('F5: the bank is told when the reader cuts the access', () => {
  it('closes the session of a deleted account, unless another account still reads it', async () => {
    const db = await world();
    const closed = bank();
    await accounts(db).remove('u1', 'a1');
    expect(closed).toEqual([]);
    await accounts(db).remove('u1', 'a3');
    expect(closed).toEqual([{ id: OWN, app: 'app-old-0001' }]);
  });

  it('closes every session with the old key before a new key replaces it', async () => {
    const db = await world();
    const closed = bank();
    await new CredentialsService(db.db, secrets).set('u1', 'enablebanking', pem(), 'app-new-0001');
    expect(closed.map((c) => c.app)).toEqual(['app-old-0001', 'app-old-0001']);
    expect(closed.map((c) => c.id).sort()).toEqual([SHARED, OWN].sort());
    expect((await credentialRows(db))[0]!.label).toBe('app-new-0001');
  });

  it('closes every session when the reader erases their data, or their whole account', async () => {
    for (const erase of [
      (db: TestDatabase) =>
        new WipeService(db.db, auth(db), secrets).wipeFinancialData('u1', PASSWORD),
      (db: TestDatabase) => auth(db).deleteAccount('u1', PASSWORD),
    ]) {
      const db = await world();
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
  const dataIo = (db: TestDatabase) =>
    new DataIoService(db.db, secrets, {
      open: async (f: { inner: unknown }) => f.inner,
    } as never);

  it('closes every session before the reader removes the key', async () => {
    const db = await world();
    const closed = bank();
    await new CredentialsService(db.db, secrets).remove('u1', 'enablebanking');
    both(closed);
    expect(await credentialRows(db)).toEqual([]);
  });

  it('closes every session before an administrator deletes the reader', async () => {
    const db = await world();
    await db.seed('User', [ROOT]);
    const closed = bank();
    const admin = new AdminService(db.db, {} as never, {} as never, {} as never, secrets);
    await admin.deleteUser('root', 'u1');
    both(closed);
  });

  it('leaves the consents open when the deletion is refused', async () => {
    const db = await world();
    // u1 is the last administrator.
    await db.seed('User', [{ ...ROOT, role: 'user' }]);
    await db.sql(`UPDATE "User" SET role = 'admin' WHERE id = 'u1'`);
    const closed = bank();
    const admin = new AdminService(db.db, {} as never, {} as never, {} as never, secrets);
    await expect(admin.deleteUser('root', 'u1')).rejects.toThrow();
    expect(closed).toEqual([]);
  });

  it('closes every session when a sealed restore brings another key, and none for the same key', async () => {
    const db = await world();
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
    const db = await world();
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
      expect((await credentialRows(db))[0]!.label).toBe('app-old-0001');
      expect(report.skipped.find((s) => s.what === 'credentials')).toMatchObject({ count: 1 });
      vi.restoreAllMocks();
    }
  });

  it('leaves a bank link and its sync as they are when the reader restores a plain export', async () => {
    const db = await world();
    const plain = await dataIo(db).export('u1', 'personal');
    const before = (await accountRows(db)).map((a) => [a.syncMode, a.connectorMeta]);
    const closed = bank();
    await dataIo(db).import('u1', plain as never);
    expect((await accountRows(db)).map((a) => [a.syncMode, a.connectorMeta])).toEqual(before);
    expect(closed).toEqual([]);
  });

  it('closes, with the stored key, the session a sealed file replaces, unless another account still reads it', async () => {
    const db = await world();
    const own = await dataIo(db).export('u1', 'personal', { withSecrets: true });
    const elsewhere = randomUUID();
    for (const a of own.accounts.filter((a) => a.name !== 'a2'))
      a.connectorMeta = { ...(a.connectorMeta as object), sessionId: elsewhere };
    const closed = bank();
    await dataIo(db).import('u1', sealed(own) as never);
    expect(closed).toEqual([{ id: OWN, app: 'app-old-0001' }]);
    expect((await accountRows(db)).find((a) => a.id === 'a3')!.connectorMeta).toMatchObject({
      sessionId: elsewhere,
    });
  });

  it('creates no bank link from a plain file', async () => {
    const db = await world();
    const own = await dataIo(db).export('u1', 'personal', { withSecrets: true });
    // A database holding the reader alone.
    const fresh = await emptyDatabase();
    await fresh.seed('User', [
      { id: 'u1', email: 'a@b.test', username: 'a', isDemo: false, passwordHash: hash },
    ]);
    const { secrets: _, ...plain } = own;
    await dataIo(fresh).import('u1', plain as never);
    const restored = await accountRows(fresh);
    expect(restored).toHaveLength(3);
    expect(restored.every((a) => !a.connectorMeta && a.syncMode !== 'connector')).toBe(true);
  });
});

describe('the state machine audit of 2026-11-10: a consent closed is a link to reconnect', () => {
  const reconnect = async (db: TestDatabase) =>
    (await accountRows(db)).map((a) => (a.connectorMeta as { reconnect?: boolean }).reconnect);

  it('keeps the consents open when the same key is set again', async () => {
    const db = await world();
    const closed = bank();
    await new CredentialsService(db.db, secrets).set('u1', 'enablebanking', PEM, 'app-old-0001');
    expect(closed).toEqual([]);
    expect(await reconnect(db)).toEqual([undefined, undefined, undefined]);
  });

  it('marks no account to reconnect when the stored key no longer opens and the same one comes back', async () => {
    const formerInstanceKey = randomBytes(32).toString('base64');
    const db = await world(
      new SecretCryptoService({ getOrThrow: () => formerInstanceKey } as never),
    );
    const closed = bank();
    await new CredentialsService(db.db, secrets).set('u1', 'enablebanking', PEM, 'app-old-0001');
    expect(closed).toEqual([]);
    expect(await reconnect(db)).toEqual([undefined, undefined, undefined]);
  });

  it('leaves every account read through a closed consent to reconnect', async () => {
    const db = await world();
    bank();
    await new CredentialsService(db.db, secrets).remove('u1', 'enablebanking');
    expect(await reconnect(db)).toEqual([true, true, true]);
  });

  it('disconnects an account when it is archived, and closes its consent once nothing reads it', async () => {
    const db = await world();
    await db.seed('Account', [
      {
        id: 'w1',
        userId: 'u1',
        name: 'w1',
        type: 'crypto_wallet',
        currency: 'EUR',
        connectorMeta: { chain: 'ethereum', address: '0xabc' },
      },
    ]);
    const closed = bank();
    const archive = (id: string) => accounts(db).patch('u1', id, { archived: true } as never);
    const row = async (id: string) => (await accountRows(db)).find((a) => a.id === id)!;

    await archive('a1');
    expect(closed).toEqual([]);
    expect((await row('a1')).syncMode).toBe('manual');
    expect((await row('a1')).connectorMeta).toBeNull();
    await archive('a3');
    expect(closed).toEqual([{ id: OWN, app: 'app-old-0001' }]);
    expect((await row('a2')).connectorMeta).toMatchObject({ sessionId: SHARED });
    await archive('w1');
    expect((await row('w1')).connectorMeta).toEqual({ chain: 'ethereum', address: '0xabc' });
  });

  it('closes no consent when the erasure fails', async () => {
    const db = await world();
    const closed = bank();
    vi.spyOn(db.db, 'transaction').mockRejectedValue(new Error('rolled back'));
    await expect(
      new WipeService(db.db, auth(db), secrets).wipeFinancialData('u1', PASSWORD),
    ).rejects.toThrow('rolled back');
    expect(closed).toEqual([]);
  });
});

describe('I1: the bank identifiers stay on the server', () => {
  it('answers an account without its connector metadata', async () => {
    const db = await world();
    const patched = await accounts(db).patch('u1', 'a1', { name: 'Renamed' });
    expect(patched).not.toHaveProperty('connectorMeta');
    expect(patched.name).toBe('Renamed');
  });

  it('leaves the bank link out of a plain export, and keeps it in a sealed one', async () => {
    const db = await world();
    const service = new DataIoService(db.db, secrets, {} as never);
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
    const db = await world();
    await db.sql('DELETE FROM "Credential"');
    const before = db.statements().length;
    await expect(
      new CredentialsService(db.db, secrets).remove('u1', 'enablebanking'),
    ).rejects.toThrow(NotFoundException);
    expect(
      db
        .statements()
        .slice(before)
        .filter((q) => q.includes('"Account"')),
    ).toEqual([]);
  });

  it('reads each account a fixed number of times, however many sessions close', async () => {
    const db = await world();
    await db.sql('DELETE FROM "Account"');
    const sessions = [...Array(200)].map(() => randomUUID());
    await db.seed(
      'Account',
      sessions.map((id, i) => ({
        id: `a${i}`,
        userId: 'u1',
        name: `a${i}`,
        type: 'checking',
        syncMode: 'connector',
        connectorMeta: linked(id),
      })),
    );
    bank();
    await (
      await bankSessionsCloser(db.db, secrets, 'u1', sessions)
    )();
    const sent = db.statements();
    // One read of the accounts, then at most one write each: none per session.
    expect(sent.filter((q) => q.startsWith('SELECT') && q.includes('"Account"'))).toHaveLength(1);
    expect(
      sent.filter((q) => q.startsWith('UPDATE') && q.includes('"Account"')).length,
    ).toBeLessThanOrEqual(sessions.length);
    expect(
      (await accountRows(db)).every((a) => (a.connectorMeta as { reconnect?: boolean }).reconnect),
    ).toBe(true);
  });
});

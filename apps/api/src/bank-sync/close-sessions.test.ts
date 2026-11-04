// @vitest-environment node
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { FakePrisma } from '../common/fake-prisma';
import { AccountsService } from '../accounts/accounts.service';
import { CredentialsService } from '../credentials/credentials.service';
import { AuthService } from '../auth/auth.service';
import { WipeService } from '../data-io/wipe.service';
import { DataIoService } from '../data-io/data-io.service';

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
  hash = await argon2.hash(PASSWORD, { type: argon2.argon2id });
});
afterEach(() => vi.restoreAllMocks());

function world() {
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
      ...secrets.encrypt(PEM),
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

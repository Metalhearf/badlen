// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createHmac, generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { BadRequestException, Logger } from '@nestjs/common';
import { canonicalTransactionSchema, type CanonicalTransaction } from '@badlen/shared';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { emptyDatabase, type TestDatabase } from '../common/test-db';
import type { ImportService } from '../import/import.service';
import { utcToday, ymd } from '../common/date-utc';
import { SettingsService } from '../settings/settings.service';
import { BankSyncService, nextReadAfter, readsLeftToday, toCanonical } from './bank-sync.service';
import type { EbTransaction } from './enable-banking.client';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const WEB = 'http://badlen.test';
const CURRENT = {
  uid: randomUUID(),
  identification_hash: 'hash-current',
  cash_account_type: 'CACC',
};
const CARD = { uid: randomUUID(), identification_hash: 'hash-card', cash_account_type: 'CARD' };
const SAVINGS = {
  uid: randomUUID(),
  identification_hash: 'hash-savings',
  cash_account_type: 'SVGS',
};
const SESSION = randomUUID();

function line(over: Partial<EbTransaction> = {}): EbTransaction {
  return {
    transaction_amount: { amount: '12.50', currency: 'EUR' },
    credit_debit_indicator: 'DBIT',
    status: 'BOOK',
    booking_date: '2026-10-02',
    remittance_information: ['CARTE SYNTHETIQUE'],
    ...over,
  };
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** The provider, faked at `fetch`: each call is kept, and answered by its method and path. */
function bank(answers: Record<string, () => Response> = {}) {
  const calls: {
    method: string;
    path: string;
    body: unknown;
    headers: Record<string, string>;
    signal?: AbortSignal | null;
  }[] = [];
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = new URL(String(url));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({
      method,
      path: u.pathname + u.search,
      body,
      headers: init?.headers as never,
      signal: init?.signal,
    });
    const answer = answers[`${method} ${u.pathname}`];
    if (answer) return answer();
    if (u.pathname === '/aspsps')
      return reply(200, {
        aspsps: [{ name: 'Banque Fictive', maximum_consent_validity: 15_552_000 }],
      });
    if (u.pathname === '/auth') return reply(200, { url: 'https://bank.test/authorize' });
    if (u.pathname === '/sessions')
      return reply(200, {
        session_id: SESSION,
        accounts: [CURRENT, CARD],
        access: { valid_until: '2027-05-01T00:00:00Z' },
        aspsp: { name: 'Banque Fictive', country: 'FR' },
      });
    if (u.pathname.startsWith('/sessions/'))
      return reply(200, { status: 'AUTHORIZED', accounts: [CURRENT.uid] });
    if (u.pathname.endsWith('/balances')) return reply(200, { balances: [] });
    if (u.pathname.endsWith('/transactions'))
      return reply(200, { transactions: [line(), line({ status: 'PDNG' })] });
    return reply(404, {});
  });
  return { calls, fetch };
}

/** The reader's enablebanking key, sealed as the credentials screen stores it. */
function keyOf(secrets: SecretCryptoService, userId: string, id: string, label: string) {
  return {
    id,
    userId,
    provider: 'enablebanking',
    label,
    ...secrets.encrypt(PEM, secretContext.credential(userId, 'enablebanking')),
  };
}

/** A line as the import stores it. */
function stored(accountId: string, x: CanonicalTransaction) {
  return {
    accountId,
    date: new Date(x.date),
    amount: x.amount,
    label: x.label,
    searchText: x.label,
    dedupHash: randomUUID(),
  };
}

/** An account a session reads through, which the link leaves reading through the connector. */
const modeOf = (connectorMeta: unknown) =>
  connectorMeta && typeof connectorMeta === 'object' && 'sessionId' in connectorMeta
    ? 'connector'
    : undefined;

async function setup({
  enabled = true,
  connectorMeta = undefined as object | undefined,
  accounts = [] as Record<string, unknown>[],
  readers = ['u1'],
} = {}) {
  const key = randomBytes(32).toString('base64');
  const secrets = new SecretCryptoService({ get: () => key, getOrThrow: () => key } as never);
  const db = await emptyDatabase();
  await db.seed(
    'User',
    readers.map((id) => ({
      id,
      email: `${id}@example.test`,
      username: id,
      passwordHash: 'x',
      isDemo: false,
    })),
  );
  await db.seed(
    'Account',
    [
      {
        id: 'acc',
        userId: 'u1',
        name: 'Courant',
        type: 'checking',
        currency: 'EUR',
        connectorMeta,
      },
      ...accounts,
    ].map((a) => ({ name: a.id, syncMode: modeOf(a.connectorMeta), ...a })),
  );
  await db.seed('Credential', [keyOf(secrets, 'u1', 'c1', 'app-id')]);
  // Writes each line it has not seen, as the statement import's dedup does.
  const imports = {
    importCanonical: vi.fn(async (_u: string, accountId: string, l: CanonicalTransaction[]) => {
      const seen = await db.sql<{ label: string; amount: string }>(
        `SELECT label, amount FROM "Transaction" WHERE "accountId" = $1`,
        [accountId],
      );
      const fresh = l.filter(
        (x) => !seen.some((r) => r.label === x.label && Number(r.amount) === Number(x.amount)),
      );
      await db.seed(
        'Transaction',
        fresh.map((x) => stored(accountId, x)),
      );
      return { received: l.length, imported: fresh.length };
    }),
  };
  const snapshots = { rewriteFrom: vi.fn(), runForUser: vi.fn() };
  const values: Record<string, unknown> = {
    BANK_SYNC_ENABLED: enabled,
    BANK_SYNC_RELAY_URL: 'https://relay.test/bank-return/',
    WEB_ORIGIN: WEB,
    JWT_ACCESS_SECRET: 'a-test-secret-of-some-length',
  };
  const service = new BankSyncService(
    db.db,
    secrets,
    imports as unknown as ImportService,
    { get: (k: string) => values[k] } as never,
    new SettingsService(db.db),
    snapshots as never,
  );
  return { service, imports, db, snapshots, secrets };
}

/** Starts an authorisation: the state the bank carries back, and the browser's cookie. */
async function stateOf(service: BankSyncService, calls: { path: string; body: unknown }[]) {
  const { nonce } = await service.start('u1', 'acc', { name: 'Banque Fictive', country: 'FR' }, {});
  const state = ([...calls].reverse().find((c) => c.path === '/auth')!.body as { state: string })
    .state;
  return { state, nonce };
}

const meta = async (db: TestDatabase, id = 'acc') =>
  (
    await db.sql<{ connectorMeta: Record<string, string> }>(
      `SELECT "connectorMeta" FROM "Account" WHERE id = $1`,
      [id],
    )
  )[0]!.connectorMeta;
const rows = (db: TestDatabase, table: string) => db.sql(`SELECT * FROM "${table}"`);
const page = (outcome = 'reliee') => `${WEB}/reglages/synchronisations?banque=${outcome}`;

afterEach(() => vi.restoreAllMocks());

const unlinked = async (db: TestDatabase, id: string) => {
  const [a] = await db.sql<{ syncMode: string; connectorMeta: unknown }>(
    `SELECT "syncMode", "connectorMeta" FROM "Account" WHERE id = $1`,
    [id],
  );
  return a!.syncMode === 'manual' && a!.connectorMeta === null;
};

describe('nextReadAfter', () => {
  it('names the next of the four daily slots, the next morning after the last', () => {
    const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);
    expect(nextReadAfter(at(4, 0, 30))).toEqual(at(4, 1));
    expect(nextReadAfter(at(4, 7))).toEqual(at(4, 13));
    expect(nextReadAfter(at(4, 19, 1))).toEqual(at(5, 1));
    expect([at(4, 0), at(4, 7), at(4, 19, 1)].map(readsLeftToday)).toEqual([4, 2, 0]);
  });
});

describe('toCanonical', () => {
  it('signs a debit, keeps a credit positive and replaces an unnamed currency', () => {
    expect(toCanonical(line(), 'EUR')).toEqual({
      date: '2026-10-02',
      amount: '-12.50',
      currency: 'EUR',
      label: 'CARTE SYNTHETIQUE',
    });
    const credit = line({
      credit_debit_indicator: 'CRDT',
      transaction_amount: { amount: '3', currency: 'XXX' },
      remittance_information: null,
      debtor: { name: 'PAYEUR FICTIF' },
    });
    expect(toCanonical(credit, 'EUR')).toMatchObject({
      amount: '3',
      currency: 'EUR',
      label: 'PAYEUR FICTIF',
    });
  });

  it('cuts a label joined from many remittance lines to what a line holds, rather than lose the line', () => {
    const long = line({ remittance_information: Array.from({ length: 4 }, () => 'R'.repeat(140)) });
    const label = toCanonical(long, 'EUR').label;
    expect(label).toHaveLength(200);
    expect(canonicalTransactionSchema.safeParse(toCanonical(long, 'EUR')).success).toBe(true);
  });
});

describe('the authorisation round trip', () => {
  it('drops the starts left unfinished for an hour each time another one begins', async () => {
    const { service, db } = await setup();
    bank();
    const old = new Date(Date.now() - 2 * 3_600_000).toISOString();
    await db.seed('AppSetting', [{ key: 'bank_sync_nonce:stale', value: old }]);
    await service.start('u1', 'acc', { name: 'Banque Fictive', country: 'FR' }, {});
    const left = (await rows(db, 'AppSetting')).map((r) => r.key as string);
    expect(left.filter((k) => k.startsWith('bank_sync_nonce:'))).toHaveLength(1);
    expect(left).not.toContain('bank_sync_nonce:stale');
  });

  it('sends the reader to the bank, then links the current account and reads its whole history on the way back', async () => {
    const { service, imports, db } = await setup();
    const { calls } = bank();
    const psu = { ip: '203.0.113.9', userAgent: 'test' };

    const started = await service.start(
      'u1',
      'acc',
      { name: 'Banque Fictive', country: 'FR' },
      psu,
    );
    expect(started.url).toBe('https://bank.test/authorize');
    const auth = calls.find((c) => c.path === '/auth')!.body as Record<string, never>;
    expect(auth).toMatchObject({
      aspsp: { name: 'Banque Fictive', country: 'FR' },
      redirect_url: 'https://relay.test/bank-return/',
      psu_type: 'personal',
    });
    // What the relay page reads to find this instance.
    const state: string = auth.state;
    expect(JSON.parse(Buffer.from(state.split('.')[0]!, 'base64url').toString()).o).toBe(WEB);

    const back = await service.finish({ code: 'code-1', state }, psu, started.nonce);

    expect(back).toBe(page());
    expect(calls.find((c) => c.path === '/sessions')!.body).toEqual({ code: 'code-1' });
    expect(await meta(db)).toMatchObject({
      sessionId: SESSION,
      accountUid: CURRENT.uid,
      identificationHash: 'hash-current',
      from: '2000-01-01',
    });
    const read = calls.find((c) => c.path.includes('/transactions'))!;
    expect(read.path).toBe(`/accounts/${CURRENT.uid}/transactions?date_from=2000-01-01`);
    expect(read.headers).toMatchObject({
      'Psu-Ip-Address': '203.0.113.9',
      'Psu-User-Agent': 'test',
    });
    // The pending line stays out.
    expect(imports.importCanonical.mock.calls[0]![2]).toHaveLength(1);
  });

  it('renews every account the bank still knows by its hash, under the new identifiers', async () => {
    const old = { provider: 'enablebanking', sessionId: randomUUID(), accountUid: randomUUID() };
    const { service, db } = await setup({
      connectorMeta: { ...old, identificationHash: 'hash-current', from: '2026-01-01' },
      accounts: [
        {
          id: 'savings',
          userId: 'u1',
          name: 'Livret',
          type: 'savings',
          currency: 'EUR',
          connectorMeta: { ...old, identificationHash: 'hash-savings', from: '2026-01-05' },
        },
      ],
    });
    const { calls } = bank({
      'POST /sessions': () =>
        reply(200, {
          session_id: SESSION,
          accounts: [
            {
              ...CURRENT,
              identification_hash: 'hash-new',
              identification_hashes: ['hash-new', 'hash-current'],
            },
            SAVINGS,
            CARD,
          ],
        }),
    });
    const { state, nonce } = await stateOf(service, calls);

    expect(await service.finish({ code: 'code-2', state }, {}, nonce)).toBe(page());

    expect(await meta(db)).toMatchObject({
      sessionId: SESSION,
      accountUid: CURRENT.uid,
      from: '2026-01-01',
    });
    expect(await meta(db, 'savings')).toMatchObject({
      sessionId: SESSION,
      accountUid: SAVINGS.uid,
      from: '2026-01-05',
    });
    expect(calls.filter((c) => c.path.includes('/transactions')).map((c) => c.path)).toEqual([
      `/accounts/${CURRENT.uid}/transactions?date_from=2026-01-01`,
      `/accounts/${SAVINGS.uid}/transactions?date_from=2026-01-05`,
    ]);
  });

  it('turns back a forged, stale or refused return without a call, and a bad session without a write', async () => {
    const { service, db, imports } = await setup();
    const { calls } = bank({
      'POST /sessions': () => reply(200, { session_id: '../x', accounts: [CURRENT] }),
    });
    const { state, nonce } = await stateOf(service, calls);
    const [body, sig] = state.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(body!, 'base64url').toString()), u: 'u2' }),
    ).toString('base64url');
    calls.length = 0;

    const back = (q: object, s = { state, nonce }) => service.finish({ ...s, ...q }, {}, s.nonce);
    expect(await back({ code: 'c', state: `${forged}.${sig}` })).toBe(page('echec'));
    expect(await back({ code: 'c', state: ['a', 'b'] })).toBe(page('echec'));
    vi.useFakeTimers({ now: Date.now() + 2 * 3_600_000, toFake: ['Date'] });
    expect(await back({ code: 'c' })).toBe(page('echec'));
    vi.useRealTimers();
    expect(await back({ error: 'access_denied' })).toBe(page('refusee'));
    const again = await stateOf(service, calls);
    calls.length = 0;
    expect(await back({ code: 'c/../x' }, again)).toBe(page('echec'));
    expect(calls).toEqual([]);

    // The session identifier goes into a path of the provider's API: only a UUID passes.
    expect(await back({ code: 'c' }, await stateOf(service, calls))).toBe(page('echec'));
    expect(await meta(db)).toBeNull();
    expect(imports.importCanonical).not.toHaveBeenCalled();
  });

  it('links nothing when only a card is offered', async () => {
    const { service, db } = await setup();
    const { calls } = bank({
      'POST /sessions': () => reply(200, { session_id: SESSION, accounts: [CARD] }),
    });
    const { state, nonce } = await stateOf(service, calls);
    expect(await service.finish({ code: 'c', state }, {}, nonce)).toBe(page('aucun'));
    expect(await meta(db)).toBeNull();
    expect(calls.some((c) => c.path.includes('/transactions'))).toBe(false);
  });

  it('says the first read failed on a linked account, keeps why, and keeps the history owed', async () => {
    const { service, db } = await setup();
    const { calls } = bank({
      [`GET /accounts/${CURRENT.uid}/transactions`]: () => reply(500, {}),
    });
    const { state, nonce } = await stateOf(service, calls);

    expect(await service.finish({ code: 'c', state }, {}, nonce)).toBe(page('lecture-echouee'));
    expect(await meta(db)).toMatchObject({ sessionId: SESSION, history: 'pending' });
    expect((await service.status('u1')).accounts[0]).toMatchObject({
      linked: true,
      failure: { reason: 'unavailable' },
      historyOwed: false,
    });

    // Past the hour the bank serves 90 days: the read succeeds, and the history is still owed.
    vi.restoreAllMocks();
    bank();
    vi.useFakeTimers({ now: Date.now() + 2 * 3_600_000, toFake: ['Date'] });
    await service.sync('u1', 'acc', {});
    expect(await meta(db)).toMatchObject({ from: '2000-01-01', history: 'pending' });
    expect((await service.status('u1')).accounts[0]).toMatchObject({
      failure: null,
      historyOwed: true,
    });
    vi.useRealTimers();
  });

  it('links every account of a renewal when one read fails, and links a choice whose read fails', async () => {
    const old = { provider: 'enablebanking', sessionId: randomUUID(), accountUid: randomUUID() };
    const { service, db } = await setup({
      connectorMeta: { ...old, identificationHash: 'hash-current', from: '2026-01-01' },
      accounts: [
        {
          id: 'savings',
          userId: 'u1',
          type: 'savings',
          currency: 'EUR',
          connectorMeta: { ...old, identificationHash: 'hash-savings', from: '2026-01-05' },
        },
      ],
    });
    const { calls } = bank({
      'POST /sessions': () => reply(200, { session_id: SESSION, accounts: [CURRENT, SAVINGS] }),
      [`GET /accounts/${CURRENT.uid}/transactions`]: () => reply(500, {}),
    });
    const { state, nonce } = await stateOf(service, calls);

    expect(await service.finish({ code: 'c', state }, {}, nonce)).toBe(page('lecture-echouee'));
    expect(await meta(db)).toMatchObject({ sessionId: SESSION, failed: { reason: 'unavailable' } });
    expect(await meta(db, 'savings')).toMatchObject({ sessionId: SESSION, history: 'complete' });
    expect(await meta(db, 'savings')).toHaveProperty('lastRead');

    vi.restoreAllMocks();
    const offer = { sessionId: SESSION, authorizedAt: new Date().toISOString() };
    await db.sql(`UPDATE "Account" SET "connectorMeta" = $1 WHERE id = 'acc'`, [
      {
        provider: 'enablebanking',
        pending: { ...offer, accounts: [{ ...CURRENT, name: null }] },
      },
    ]);
    bank({ [`GET /accounts/${CURRENT.uid}/transactions`]: () => reply(500, {}) });
    expect(await service.choose('u1', 'acc', CURRENT.uid, {})).toEqual({ read: false });
    expect(await meta(db)).toMatchObject({ accountUid: CURRENT.uid, history: 'pending' });
  });

  it('labels two current accounts of one holder by product and last IBAN digits', async () => {
    const holder = 'M JEAN DUPONT';
    const first = {
      ...CURRENT,
      name: holder,
      details: 'Compte Courant',
      account_id: { iban: 'FR7612345678901234567890123' },
    };
    const second = {
      ...first,
      uid: randomUUID(),
      identification_hash: 'h2',
      product: 'Compte Joint',
      details: null,
      account_id: { iban: 'FR7612345678901234567894567' },
    };
    const { service } = await setup();
    const { calls } = bank({
      'POST /sessions': () => reply(200, { session_id: SESSION, accounts: [first, second] }),
    });
    const { state, nonce } = await stateOf(service, calls);
    expect(await service.finish({ code: 'c', state }, {}, nonce)).toBe(page('plusieurs'));
    expect((await service.status('u1')).accounts[0]).toMatchObject({
      choices: [
        { uid: first.uid, name: 'Compte Courant •••• 0123' },
        { uid: second.uid, name: 'Compte Joint •••• 4567' },
      ],
    });
  });

  it('keeps the offered accounts for the hour when two current ones leave a choice, and links the one picked', async () => {
    const other = { ...CURRENT, uid: randomUUID(), identification_hash: 'h2', name: 'Joint' };
    const { service, db, imports } = await setup();
    const { calls } = bank({
      'POST /sessions': () =>
        reply(200, {
          session_id: SESSION,
          accounts: [CURRENT, other, CARD],
          aspsp: { name: 'Banque Fictive', country: 'FR' },
        }),
    });
    const { state, nonce } = await stateOf(service, calls);
    expect(await service.finish({ code: 'c', state }, {}, nonce)).toBe(page('plusieurs'));
    expect(calls.some((c) => c.path.includes('/transactions'))).toBe(false);
    expect((await service.status('u1')).accounts).toEqual([
      {
        id: 'acc',
        linked: false,
        bank: { name: 'Banque Fictive', country: 'FR' },
        validUntil: null,
        choices: [
          { uid: CURRENT.uid, name: null },
          { uid: other.uid, name: 'Joint' },
        ],
        lastRead: null,
        reconnect: false,
        nextRead: null,
        readsLeftToday: null,
        imported: null,
        failure: null,
        historyOwed: false,
        gap: null,
      },
    ]);

    await expect(service.choose('u1', 'acc', CARD.uid, {})).rejects.toMatchObject({ status: 409 });
    expect(await service.choose('u1', 'acc', other.uid, {})).toEqual({ read: true });
    expect(await meta(db)).toMatchObject({
      sessionId: SESSION,
      accountUid: other.uid,
      from: '2000-01-01',
    });
    expect(await meta(db)).not.toHaveProperty('pending');
    expect(imports.importCanonical).toHaveBeenCalledOnce();
    expect((await service.status('u1')).accounts[0]).toMatchObject({ linked: true, choices: [] });
  });

  it('refuses a choice once the hour is over', async () => {
    const { service } = await setup({
      connectorMeta: {
        provider: 'enablebanking',
        pending: {
          sessionId: SESSION,
          authorizedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
          accounts: [{ uid: CURRENT.uid, identification_hash: 'hash-current', name: null }],
        },
      },
    });
    const { calls } = bank();
    expect((await service.status('u1')).accounts[0]!.choices).toEqual([]);
    await expect(service.choose('u1', 'acc', CURRENT.uid, {})).rejects.toMatchObject({
      status: 409,
    });
    expect(calls).toEqual([]);
  });

  it('names the missing return address when the application does not accept it', async () => {
    const { service } = await setup();
    bank({ 'POST /auth': () => reply(422, { error: 'REDIRECT_URI_NOT_ALLOWED' }) });
    await expect(
      service.start('u1', 'acc', { name: 'Banque Fictive', country: 'FR' }, {}),
    ).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('https://relay.test/bank-return/'),
    });
  });

  it('starts nothing for an unknown bank, or while the option is off', async () => {
    const { calls } = bank();
    await expect(
      (await setup()).service.start('u1', 'acc', { name: 'Autre', country: 'FR' }, {}),
    ).rejects.toMatchObject({ status: 400 });
    expect(calls.some((c) => c.path === '/auth')).toBe(false);
    calls.length = 0;
    await expect(
      (await setup({ enabled: false })).service.start(
        'u1',
        'acc',
        { name: 'Banque Fictive', country: 'FR' },
        {},
      ),
    ).rejects.toMatchObject({ status: 403 });
    expect(calls).toEqual([]);
  });
});

describe('what the screens read', () => {
  it('lists the banks of a country, and starts nothing on an account that is not a current one', async () => {
    const { service } = await setup({
      accounts: [{ id: 'pea', userId: 'u1', name: 'PEA', type: 'pea', currency: 'EUR' }],
    });
    const { calls } = bank();
    expect(await service.banks('u1', 'FR', {})).toEqual(['Banque Fictive']);
    expect(calls[0]!.path).toBe('/aspsps?country=FR&psu_type=personal');
    await expect(service.banks('u1', 'fr&x=1', {})).rejects.toMatchObject({ status: 400 });
    await expect(
      service.start('u1', 'pea', { name: 'Banque Fictive', country: 'FR' }, {}),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('answers an unavailable bank, not an error, when the list or the link is not one', async () => {
    const { service } = await setup();
    const start = () => service.start('u1', 'acc', { name: 'Banque Fictive', country: 'FR' }, {});
    for (const answers of <Record<string, () => Response>[]>[
      { 'GET /aspsps': () => reply(200, {}) },
      { 'GET /aspsps': () => new Response('<html>busy</html>', { status: 200 }) },
      { 'POST /auth': () => reply(200, {}) },
      { 'POST /auth': () => reply(200, { url: 'javascript:alert(1)' }) },
    ]) {
      bank(answers);
      await expect(start()).rejects.toMatchObject({ status: 502 });
      vi.restoreAllMocks();
    }
    bank({ 'GET /aspsps': () => reply(200, { aspsps: [{ name: 'Banque Fictive' }, { id: 3 }] }) });
    expect(await service.banks('u1', 'FR', {})).toEqual(['Banque Fictive']);
    vi.restoreAllMocks();

    // A consent length that is not one falls back to the default rather than failing the start.
    bank({
      'GET /aspsps': () =>
        reply(200, { aspsps: [{ name: 'Banque Fictive', maximum_consent_validity: 'long' }] }),
    });
    expect((await start()).url).toBe('https://bank.test/authorize');
  });

  it('answers disabled, and refuses every call, once an administrator turns the option off', async () => {
    const { service, db } = await setup({ connectorMeta: { provider: 'enablebanking' } });
    await db.seed('AppSetting', [{ key: 'bank_sync_enabled', value: 'false' }]);
    const { calls } = bank();
    expect(await service.status('u1')).toEqual({ enabled: false, accounts: [] });
    await expect(service.banks('u1', 'FR', {})).rejects.toMatchObject({ status: 403 });
    expect(calls).toEqual([]);
  });
});

describe('the history within the hour', () => {
  const linked = (authorizedAt: Date) => ({
    provider: 'enablebanking',
    sessionId: SESSION,
    accountUid: CURRENT.uid,
    identificationHash: 'hash-current',
    authorizedAt: authorizedAt.toISOString(),
    from: '2000-01-01',
  });

  it('reads from the first day while the hour lasts, and no further back than 90 days after it', async () => {
    for (const [ago, from] of [
      [10 * 60_000, '2000-01-01'],
      [2 * 3_600_000, ymd(new Date(Date.now() - 89 * 86_400_000))],
    ] as const) {
      const { service } = await setup({ connectorMeta: linked(new Date(Date.now() - ago)) });
      const { calls } = bank();
      await expect(service.sync('u1', 'acc', {})).resolves.toMatchObject({ from, received: 1 });
      expect(calls.find((c) => c.path.includes('/transactions'))!.path).toContain(
        `date_from=${from}`,
      );
      vi.restoreAllMocks();
    }
  });

  it('owes the history until a read starts on its first day', async () => {
    for (const [ago, history] of [
      [2 * 3_600_000, 'pending'],
      [10 * 60_000, 'complete'],
    ] as const) {
      const { service, db } = await setup({
        connectorMeta: { ...linked(new Date(Date.now() - ago)), history: 'pending' },
      });
      bank();
      await service.sync('u1', 'acc', {});
      expect(await meta(db)).toMatchObject({ from: '2000-01-01', history });
      vi.restoreAllMocks();
    }
  });

  it('maps the refusals to what the reader can do, and writes nothing', async () => {
    const { service, imports } = await setup({ connectorMeta: linked(new Date()) });
    for (const [answer, status] of [
      [reply(200, { status: 'EXPIRED', accounts: [] }), 409],
      [reply(422, { error: 'EXPIRED_SESSION' }), 409],
      [reply(401, { message: 'Wrong signature' }), 400],
      [reply(429, { error: 'ASPSP_RATE_LIMIT_EXCEEDED' }), 429],
    ] as const) {
      bank({ [`GET /sessions/${SESSION}`]: () => answer });
      await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status });
      vi.restoreAllMocks();
    }
    expect(imports.importCanonical).not.toHaveBeenCalled();
  });
});

describe('the reads after the first', () => {
  const linked = (over: object = {}) => ({
    provider: 'enablebanking',
    sessionId: SESSION,
    accountUid: CURRENT.uid,
    identificationHash: 'hash-current',
    authorizedAt: new Date().toISOString(),
    validUntil: '2999-01-01T00:00:00Z',
    from: '2000-01-01',
    ...over,
  });
  const balances = (clbd: string, xpcd: string) => () =>
    reply(200, {
      balances: [
        { balance_type: 'XPCD', balance_amount: { amount: xpcd, currency: 'EUR' } },
        { balance_type: 'CLBD', balance_amount: { amount: clbd, currency: 'EUR' } },
      ],
    });
  const lines =
    (...amounts: string[]) =>
    () =>
      reply(200, {
        transactions: [
          ...amounts.map((a, i) =>
            line({
              transaction_amount: { amount: a, currency: 'EUR' },
              remittance_information: [`LIGNE ${i}`],
            }),
          ),
          line({ status: 'PDNG', transaction_amount: { amount: '5.00', currency: 'EUR' } }),
        ],
      });
  const withBase = async () => {
    const ctx = await setup({ connectorMeta: linked() });
    await ctx.db.seed('ManualBalance', [
      { id: 'b0', accountId: 'acc', date: new Date('2026-10-01'), balance: '100.00' },
    ]);
    return ctx;
  };
  const point = async (db: TestDatabase) =>
    (
      await db.sql<{ balance: string }>(`SELECT balance FROM "ManualBalance" WHERE date = $1`, [
        utcToday(),
      ])
    )[0]?.balance ?? null;
  const READ = `GET /accounts/${CURRENT.uid}/transactions`;
  const BALANCES = `GET /accounts/${CURRENT.uid}/balances`;

  it('writes the booked balance as the day point when it equals the last one plus the lines since', async () => {
    const { service, db, snapshots } = await withBase();
    bank({ [READ]: lines('12.50'), [BALANCES]: balances('87.50', '82.50') });

    await service.sync('u1', 'acc', {});

    expect(await point(db)).toBe('87.50');
    expect(snapshots.rewriteFrom).toHaveBeenCalledWith('u1', utcToday());
    expect(snapshots.runForUser).toHaveBeenCalledWith('u1');
    expect((await service.status('u1')).accounts[0]).toMatchObject({ gap: null });
  });

  it('writes nothing while the bank counts a line it has not listed, and the point once it does', async () => {
    const { service, db, snapshots } = await withBase();
    // The expected balance matches what Badlen has, and is still never written.
    bank({ [READ]: lines('12.50'), [BALANCES]: balances('57.50', '87.50') });
    await service.sync('u1', 'acc', {});

    expect(await point(db)).toBeNull();
    expect(snapshots.rewriteFrom).not.toHaveBeenCalled();
    expect((await service.status('u1')).accounts[0]!.gap).toMatchObject({
      bank: '57.50',
      difference: '-30.00',
      lasting: false,
    });

    vi.restoreAllMocks();
    bank({ [READ]: lines('12.50', '30.00'), [BALANCES]: balances('57.50', '52.50') });
    await service.sync('u1', 'acc', {});

    expect(await point(db)).toBe('57.50');
    expect((await service.status('u1')).accounts[0]!.gap).toBeNull();
  });

  it('counts lines the bank listed after the day of the point, and not the ones stored with it', async () => {
    const { service, db } = await withBase();
    const at = (daysAgo: number, hour: number) =>
      new Date(
        `${ymd(new Date(Date.now() - daysAgo * 86_400_000))}T${String(hour).padStart(2, '0')}:00:00Z`,
      );
    const day = at(3, 0);
    // Created by the day's first read and rewritten by later ones, so its createdAt is early.
    await db.seed('ManualBalance', [
      { id: 'p', accountId: 'acc', date: day, balance: '87.50', createdAt: at(3, 1) },
    ]);
    const stamped = (amount: string, label: string, date: Date, createdAt: Date) => ({
      ...stored('acc', { date: ymd(date), amount, label, currency: 'EUR' }),
      createdAt,
    });
    await db.seed('Transaction', [
      stamped('-12.50', 'COUNTED BY THE POINT', day, at(3, 7)),
      stamped('-30.00', 'LISTED THE NEXT MORNING', day, at(2, 7)),
      stamped('-5.00', 'LISTED THREE DAYS LATE', at(5, 0), at(2, 7)),
    ]);
    bank({
      [READ]: () => reply(200, { transactions: [] }),
      [BALANCES]: balances('52.50', '52.50'),
    });

    await service.sync('u1', 'acc', {});

    expect(await point(db)).toBe('52.50');
  });

  it('does not write a booked line twice when the bank lists it again with a shortened label', async () => {
    const { service, db } = await withBase();
    const booked = (label: string) =>
      line({
        booking_date: ymd(new Date(Date.now() - 3 * 86_400_000)),
        remittance_information: [label],
      });

    bank({
      [READ]: () =>
        reply(200, { transactions: [booked('PRLV SEPA ELECTRICITE FACTURE 1234 MENSUEL')] }),
      [BALANCES]: balances('87.50', '87.50'),
    });
    await service.sync('u1', 'acc', {});
    vi.restoreAllMocks();
    bank({
      [READ]: () => reply(200, { transactions: [booked('PRLV SEPA ELECTRICITE')] }),
      [BALANCES]: balances('87.50', '87.50'),
    });
    await service.sync('u1', 'acc', {});

    expect(await rows(db, 'Transaction')).toHaveLength(1);
    expect(await point(db)).toBe('87.50');
  });

  it('calls a gap that outlasts a day of reads a divergence, still writing nothing', async () => {
    const { service, db } = await withBase();
    bank({ [READ]: lines('12.50'), [BALANCES]: balances('57.50', '57.50') });
    await service.sync('u1', 'acc', {});
    const since = (await meta(db)).gap as unknown as { since: string };

    vi.useFakeTimers({ now: Date.now() + 2 * 86_400_000, toFake: ['Date'] });
    await service.sync('u1', 'acc', {});
    const { gap } = (await service.status('u1')).accounts[0]!;
    vi.useRealTimers();

    expect(gap).toMatchObject({ since: since.since, lasting: true });
    expect(await rows(db, 'ManualBalance')).toHaveLength(1);
  });

  it('resumes a week before the last read rather than from the first day', async () => {
    const lastRead = new Date(Date.now() - 10 * 86_400_000);
    const { service } = await setup({
      connectorMeta: linked({ lastRead: lastRead.toISOString() }),
    });
    const { calls } = bank();
    await expect(service.sync('u1', 'acc', {})).resolves.toMatchObject({
      from: ymd(new Date(lastRead.getTime() - 7 * 86_400_000)),
    });
    expect(calls.find((c) => c.path.includes('/transactions'))!.path).toContain(
      `date_from=${ymd(new Date(lastRead.getTime() - 7 * 86_400_000))}`,
    );
  });

  it('reads each linked account on schedule without the reader present, and stops at the first 429', async () => {
    const other = randomUUID();
    const stale = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const { service, db } = await setup({
      connectorMeta: linked(),
      accounts: [
        ['acc2', linked({ accountUid: other })],
        ['gone', linked({ reconnect: true })],
        ['over', linked({ validUntil: '2020-01-01T00:00:00Z' })],
        [
          'picking',
          {
            provider: 'enablebanking',
            pending: { sessionId: SESSION, authorizedAt: stale, accounts: [] },
          },
        ],
      ].map(([id, connectorMeta]) => ({
        id,
        userId: 'u1',
        type: 'checking',
        currency: 'EUR',
        connectorMeta,
      })),
    });
    const reads = (calls: { path: string }[]) =>
      calls.filter((c) => c.path.includes('/transactions')).map((c) => c.path.split('/')[2]);

    let { calls } = bank({ [READ]: () => reply(429, { error: 'ASPSP_RATE_LIMIT_EXCEEDED' }) });
    await service.readAll();
    expect(reads(calls)).toEqual([CURRENT.uid]);
    vi.restoreAllMocks();

    ({ calls } = bank());
    await service.readAll();
    // Both, in the order the table gives them: the refusal above rewrote the first one's row.
    expect(reads(calls).sort()).toEqual([CURRENT.uid, other].sort());
    expect(calls.every((c) => !('Psu-Ip-Address' in c.headers))).toBe(true);
    expect(await meta(db, 'picking')).toEqual({ provider: 'enablebanking' });
  });

  it('keeps a consent the bank withdrew early, for the screens, and leaves the account out of the schedule', async () => {
    const { service } = await setup({ connectorMeta: linked() });
    bank({ [`GET /sessions/${SESSION}`]: () => reply(200, { status: 'REVOKED', accounts: [] }) });
    await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 409 });
    expect((await service.status('u1')).accounts[0]).toMatchObject({ reconnect: true });

    vi.restoreAllMocks();
    const { calls } = bank();
    await service.readAll();
    expect(calls).toEqual([]);
  });

  it('keeps why a read failed for the screens, until a read succeeds', async () => {
    const { service } = await setup({ connectorMeta: linked() });
    bank({ [READ]: () => reply(500, {}) });
    await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 502 });
    expect((await service.status('u1')).accounts[0]).toMatchObject({
      failure: { reason: 'unavailable' },
      nextRead: expect.any(String),
    });

    vi.restoreAllMocks();
    bank();
    await service.sync('u1', 'acc', {});
    expect((await service.status('u1')).accounts[0]).toMatchObject({
      failure: null,
      imported: 1,
      readsLeftToday: expect.any(Number),
    });
  });

  it('forgets the link on disconnect, keeps the lines, and closes the session once no account reads through it', async () => {
    const { service, db } = await setup({
      connectorMeta: linked(),
      accounts: [
        { id: 'acc2', userId: 'u1', type: 'checking', currency: 'EUR', connectorMeta: linked() },
      ],
    });
    await db.seed('Transaction', [
      {
        id: 't1',
        accountId: 'acc',
        date: new Date('2026-10-01'),
        amount: '-1',
        label: 'x',
        searchText: 'x',
        dedupHash: 't1',
      },
    ]);
    let { calls } = bank();
    await service.disconnect('u1', 'acc');
    expect(await unlinked(db, 'acc')).toBe(true);
    expect(await rows(db, 'Transaction')).toHaveLength(1);
    expect(calls).toEqual([]);

    vi.restoreAllMocks();
    ({ calls } = bank({ [`DELETE /sessions/${SESSION}`]: () => reply(500, {}) }));
    await service.disconnect('u1', 'acc2');
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([`DELETE /sessions/${SESSION}`]);
    expect(await unlinked(db, 'acc2')).toBe(true);
    await expect(service.disconnect('u1', 'acc2')).rejects.toMatchObject({ status: 400 });
  });

  it('reads an archived account neither on schedule nor on demand', async () => {
    const { service, db } = await setup({ connectorMeta: linked() });
    await db.sql(`UPDATE "Account" SET "archivedAt" = now() WHERE id = 'acc'`);
    const { calls } = bank();
    await service.readAll();
    await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 409 });
    await expect(
      service.start('u1', 'acc', { name: 'Banque Fictive', country: 'FR' }, {}),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls).toEqual([]);
  });

  it('reads nothing on schedule while the option is off', async () => {
    const { service } = await setup({ enabled: false, connectorMeta: linked() });
    const { calls } = bank();
    await service.readAll();
    expect(calls).toEqual([]);
  });
});

describe('the security audit of 2026-11-04', () => {
  const linked = (over: object = {}) => ({
    provider: 'enablebanking',
    sessionId: SESSION,
    accountUid: CURRENT.uid,
    identificationHash: 'hash-current',
    authorizedAt: new Date().toISOString(),
    validUntil: '2999-01-01T00:00:00Z',
    from: '2000-01-01',
    ...over,
  });
  const READ = `GET /accounts/${CURRENT.uid}/transactions`;
  const sessionsOpened = (calls: { method: string; path: string }[]) =>
    calls.filter((c) => c.method === 'POST' && c.path === '/sessions').length;

  it('M2: a 429 skips only the refused reader, not the accounts of the next one', async () => {
    const theirs = randomUUID();
    const { service, db, secrets } = await setup({
      connectorMeta: linked(),
      accounts: [
        {
          id: 'acc2',
          userId: 'u1',
          type: 'checking',
          currency: 'EUR',
          connectorMeta: linked({ accountUid: randomUUID() }),
        },
        {
          id: 'accB',
          userId: 'u2',
          type: 'checking',
          currency: 'EUR',
          connectorMeta: linked({ accountUid: theirs }),
        },
      ],
      readers: ['u1', 'u2'],
    });
    await db.seed('Credential', [keyOf(secrets, 'u2', 'c2', 'app-id-2')]);
    const { calls } = bank({ [READ]: () => reply(429, { error: 'ASPSP_RATE_LIMIT_EXCEEDED' }) });
    await service.readAll();
    expect(
      calls.filter((c) => c.path.includes('/transactions')).map((c) => c.path.split('/')[2]),
    ).toEqual([CURRENT.uid, theirs]);
  });

  it('a refused or missing key skips the rest of its reader for the slot, not the next reader', async () => {
    const theirs = randomUUID();
    const { service, db, secrets } = await setup({
      connectorMeta: linked(),
      accounts: [
        ...[1, 2, 3].map((i) => ({
          id: `acc${i}`,
          userId: 'u1',
          type: 'checking',
          currency: 'EUR',
          connectorMeta: linked({ accountUid: randomUUID() }),
        })),
        {
          id: 'accB',
          userId: 'u2',
          type: 'checking',
          currency: 'EUR',
          connectorMeta: linked({ accountUid: theirs }),
        },
      ],
      readers: ['u1', 'u2'],
    });
    await db.seed('Credential', [keyOf(secrets, 'u2', 'c2', 'app-id-2')]);
    const kid = (c: { headers: Record<string, string> }) =>
      JSON.parse(
        Buffer.from(c.headers.Authorization!.split(' ')[1]!.split('.')[0]!, 'base64url').toString(),
      ).kid;
    const reads = (calls: { path: string }[]) =>
      calls.filter((c) => c.path.includes('/transactions'));

    // The bank refuses u1's key: one call says so, and u1's three other links wait.
    const first = bank();
    let { calls } = first;
    const { fetch } = first;
    const answer = fetch.getMockImplementation()!;
    fetch.mockImplementation(async (url, init) =>
      kid({ headers: init?.headers as never }) === 'app-id'
        ? (await answer(url, init), reply(401, {}))
        : answer(url, init),
    );
    await service.readAll();
    expect(calls.filter((c) => kid(c) === 'app-id')).toHaveLength(1);
    expect(reads(calls).map((c) => c.path.split('/')[2])).toEqual([theirs]);
    expect(
      await Promise.all(['acc1', 'acc2', 'acc3'].map(async (id) => (await meta(db, id)).failed)),
    ).toEqual([undefined, undefined, undefined]);

    // No key at all: nothing reaches the bank for u1, and u2 is still read.
    vi.restoreAllMocks();
    await db.sql(`DELETE FROM "Credential" WHERE "userId" = 'u1'`);
    // The pass reads in the order the table gives, and the mark above moved its row to the
    // end: which of u1's links is tried first is not the point, that it is the only one.
    const links = () => Promise.all(['acc', 'acc1', 'acc2', 'acc3'].map((id) => meta(db, id)));
    const before = await links();
    ({ calls } = bank());
    await service.readAll();
    expect(calls.every((c) => kid(c) === 'app-id-2')).toBe(true);
    expect(reads(calls).map((c) => c.path.split('/')[2])).toEqual([theirs]);
    const after = await links();
    expect(after.filter((m, i) => JSON.stringify(m) !== JSON.stringify(before[i]))).toHaveLength(1);
  });

  it('F1: a state is used once, and only in the browser that started it', async () => {
    const { service } = await setup();
    const { calls } = bank();
    const { state, nonce } = await stateOf(service, calls);
    expect(nonce).toEqual(expect.any(String));
    // The state carries a hash of the cookie, never the cookie itself.
    expect(Buffer.from(state.split('.')[0]!, 'base64url').toString()).not.toContain(nonce!);

    expect(await service.finish({ code: 'c1', state }, {}, undefined)).toBe(page('echec'));
    expect(await service.finish({ code: 'c1', state }, {}, 'another-browser')).toBe(page('echec'));
    expect(sessionsOpened(calls)).toBe(0);

    expect(await service.finish({ code: 'c1', state }, {}, nonce)).toBe(page('reliee'));
    expect(await service.finish({ code: 'c2', state }, {}, nonce)).toBe(page('echec'));
    expect(sessionsOpened(calls)).toBe(1);
  });

  it('I2: a state signed with the session secret itself is refused', async () => {
    const { service } = await setup();
    const { calls } = bank();
    const { state, nonce } = await stateOf(service, calls);
    const body = state.split('.')[0]!;
    const raw = createHmac('sha256', 'a-test-secret-of-some-length')
      .update(`bank-sync-state:${body}`)
      .digest('base64url');
    expect(await service.finish({ code: 'c1', state: `${body}.${raw}` }, {}, nonce)).toBe(
      page('echec'),
    );
    expect(sessionsOpened(calls)).toBe(0);
  });

  it('F2: a disconnect during a read leaves the account disconnected', async () => {
    const { service, db } = await setup({ connectorMeta: linked() });
    bank({
      [READ]: (async () => {
        await db.sql(
          `UPDATE "Account" SET "syncMode" = 'manual', "connectorMeta" = NULL WHERE id = 'acc'`,
        );
        return reply(200, { transactions: [line()] });
      }) as never,
    });
    await service.sync('u1', 'acc', {});
    expect(await meta(db)).toBeNull();
    // Nor does what that read brought back land in it.
    expect(await rows(db, 'Transaction')).toEqual([]);
    expect(await rows(db, 'ManualBalance')).toEqual([]);
  });

  it('a disconnect during a scheduled pass is not undone by dropping an expired offer', async () => {
    const stale = new Date(Date.now() - 2 * 3_600_000).toISOString();
    const { service, db } = await setup({
      connectorMeta: linked(),
      accounts: [
        {
          id: 'later',
          userId: 'u1',
          type: 'checking',
          currency: 'EUR',
          connectorMeta: linked({
            accountUid: randomUUID(),
            pending: { sessionId: randomUUID(), authorizedAt: stale, accounts: [] },
          }),
        },
      ],
    });
    bank({
      [READ]: (async () => {
        await db.sql(
          `UPDATE "Account" SET "syncMode" = 'manual', "connectorMeta" = NULL WHERE id = 'later'`,
        );
        return reply(200, { transactions: [] });
      }) as never,
    });
    await service.readAll();
    expect(await meta(db, 'later')).toBeNull();
  });

  it('F3: every bank call carries a deadline, and a timeout reads as an unavailable bank', async () => {
    const { service } = await setup({ connectorMeta: linked() });
    const { calls } = bank({
      [READ]: () => {
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      },
    });
    await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 502 });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.signal instanceof AbortSignal)).toBe(true);
    expect((await service.status('u1')).accounts[0]!.failure).toMatchObject({
      reason: 'unavailable',
    });
  });

  it('F3: stops on a continuation key seen before, and past a page cap, importing nothing', async () => {
    for (const keyOf of [() => 'same-key', (n: number) => `key-${n}`]) {
      const { service, imports } = await setup({ connectorMeta: linked() });
      let pages = 0;
      // Ends by itself after 400 pages, so the code from before this fix stops too.
      bank({
        [READ]: () => {
          pages++;
          return reply(200, {
            transactions: [line()],
            continuation_key: pages < 400 ? keyOf(pages) : null,
          });
        },
      });
      await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 502 });
      expect(pages).toBeLessThanOrEqual(300);
      expect(imports.importCanonical).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
  });

  it('reads a page that is not the list it asked for as an unavailable bank, writing nothing', async () => {
    const html = () => new Response('<html>Please wait</html>', { status: 200 });
    const SESSION_PATH = `GET /sessions/${SESSION}`;
    const BALANCES = `GET /accounts/${CURRENT.uid}/balances`;
    for (const answers of <Record<string, () => Response>[]>[
      // A second page that is a proxy's, not the bank's: the walk must not end there.
      {
        [READ]: (() => {
          let n = 0;
          return () =>
            n++ === 0 ? reply(200, { transactions: [line()], continuation_key: 'k2' }) : html();
        })(),
      },
      { [READ]: () => reply(200, {}) },
      { [BALANCES]: html },
      { [BALANCES]: () => reply(200, {}) },
      // Read as a session the bank closed, it would ask the reader to authorise again.
      { [SESSION_PATH]: html },
    ]) {
      const { service, imports, db } = await setup({
        connectorMeta: linked({ history: 'pending' }),
      });
      bank(answers);
      await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 502 });
      expect(imports.importCanonical).not.toHaveBeenCalled();
      expect(await meta(db)).toMatchObject({
        history: 'pending',
        failed: { reason: 'unavailable' },
      });
      expect(await meta(db)).not.toHaveProperty('lastRead');
      expect(await meta(db)).not.toHaveProperty('reconnect');
      vi.restoreAllMocks();
    }
  });

  it('leaves a balance it cannot read out of the check, and still reads the lines', async () => {
    const { service, imports, db } = await setup({ connectorMeta: linked() });
    bank({
      [`GET /accounts/${CURRENT.uid}/balances`]: () =>
        reply(200, {
          balances: [
            { balance_type: 'CLBD', balance_amount: { amount: 'n/a', currency: 'EUR' } },
            { balance_type: 'CLBD' },
          ],
        }),
    });
    await service.sync('u1', 'acc', {});
    expect(imports.importCanonical).toHaveBeenCalledOnce();
    expect(await meta(db)).not.toHaveProperty('failed');
    expect((await meta(db)).gap).toBeUndefined();
  });

  it('F4: a line the schema refuses is skipped and counted, never logged, and the rest comes in', async () => {
    const { service, imports, db } = await setup({ connectorMeta: linked() });
    // As the real import does: one bad line refuses the batch.
    imports.importCanonical.mockImplementation(async (_u, accountId, l) => {
      if (!canonicalTransactionSchema.array().safeParse(l).success)
        throw new BadRequestException(`Ligne 1 : le montant "${l[0]!.amount}"`);
      await db.seed(
        'Transaction',
        l.map((x) => stored(accountId, x)),
      );
      return { received: l.length, imported: l.length };
    });
    const warn = vi.spyOn(Logger.prototype, 'warn');
    bank({
      [READ]: () =>
        reply(200, {
          transactions: [
            line({ transaction_amount: { amount: '+77.70', currency: 'EUR' } }),
            line(),
          ],
        }),
    });
    await expect(service.sync('u1', 'acc', {})).resolves.toMatchObject({
      imported: 1,
      rejected: 1,
    });
    await service.readAll();
    expect(warn.mock.calls.flat().join(' ')).not.toContain('77.70');
  });

  it('F4: a refusal is logged by its status and code, never by the message the bank wrote', async () => {
    const { service } = await setup({ connectorMeta: linked() });
    const warn = vi.spyOn(Logger.prototype, 'warn');
    bank({
      [READ]: () =>
        reply(422, {
          error: 'WRONG_TRANSACTIONS_PERIOD',
          message: 'FR7630001007941234567890185\nforged',
        }),
    });
    await expect(service.sync('u1', 'acc', {})).rejects.toBeDefined();
    const logged = warn.mock.calls.flat().join(' ');
    expect(logged).toContain('422 WRONG_TRANSACTIONS_PERIOD');
    expect(logged).not.toContain('FR76');
  });

  it('F4: only a key problem reads as one; a refusal of anything else does not', async () => {
    const { service, imports } = await setup({ connectorMeta: linked() });
    imports.importCanonical.mockRejectedValue(new BadRequestException('not a key problem'));
    bank();
    await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 400 });
    expect((await service.status('u1')).accounts[0]!.failure).toMatchObject({
      reason: 'unavailable',
    });
    vi.restoreAllMocks();
    bank({ [`GET /sessions/${SESSION}`]: () => reply(401, { message: 'Wrong signature' }) });
    await expect(service.sync('u1', 'acc', {})).rejects.toMatchObject({ status: 400 });
    expect((await service.status('u1')).accounts[0]!.failure).toMatchObject({ reason: 'key' });
  });
});

// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { ForbiddenException, BadRequestException, BadGatewayException } from '@nestjs/common';
import { transactionSearchText } from '@badlen/shared';
import { emptyDatabase } from '../common/test-db';
import { BudgetService } from '../budget/budget.service';
import { ValuationService } from '../accounts/valuation.service';
import type { BankSyncService } from '../bank-sync/bank-sync.service';
import type { MailMessage, MailService } from '../mail/mail.service';
import { NotificationsService } from './notifications.service';
import { DEFAULTS, readNotifications, type NotificationSettings } from './settings';

const NOW = new Date('2026-07-20T07:00:00.000Z');

interface Posted {
  url: string;
  body: { topic: string; title: string; message: string };
}

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

/** An ntfy server on the loopback; `status` is what it answers. */
async function ntfy(initial = 200) {
  const posted: Posted[] = [];
  const state = { status: initial };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      posted.push({ url: req.url ?? '', body: JSON.parse(raw) });
      res.writeHead(state.status).end();
    });
  });
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    posted,
    state,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/badlen-bill`,
  };
}

const op = (id: string, day: string, amount: string, label: string, createdAt?: string) => ({
  id,
  accountId: 'a1',
  date: new Date(`${day}T00:00:00.000Z`),
  amount,
  label,
  searchText: transactionSearchText(label),
  dedupHash: id,
  ...(createdAt && { createdAt: new Date(createdAt) }),
});

interface World {
  service: NotificationsService;
  mails: MailMessage[];
  seed: Awaited<ReturnType<typeof emptyDatabase>>['seed'];
  settings: () => Promise<ReturnType<typeof readNotifications>>;
  prefs: () => Promise<Record<string, unknown>>;
}

/**
 * Bill: a current account holding 600 EUR, a rent of 700 on the 5th, so the projection
 * crosses 500 on 5 August, and a bank access ending on 1 August.
 */
async function world(
  notifications: Partial<NotificationSettings> & { since?: string },
  extra: ReturnType<typeof op>[] = [],
  user: { isDemo?: boolean } = {},
  bankAccounts?: object[],
): Promise<World> {
  const { db, seed } = await emptyDatabase();
  await seed('User', [
    {
      id: 'u1',
      email: 'bill@example.test',
      username: 'bill',
      passwordHash: 'x',
      isDemo: user.isDemo ?? false,
      preferences: { lang: 'fr', skin: 'sand', notifications: { ...DEFAULTS, ...notifications } },
    },
  ]);
  await seed('Account', [{ id: 'a1', userId: 'u1', name: 'Courant', type: 'checking' }]);
  await seed('ManualBalance', [
    { id: 'm1', accountId: 'a1', date: new Date('2026-07-19'), balance: '600.00' },
  ]);
  await seed('Transaction', [
    op('r1', '2026-05-05', '-700', 'PRLV LOYER'),
    op('r2', '2026-06-05', '-700', 'PRLV LOYER'),
    op('r3', '2026-07-05', '-700', 'PRLV LOYER'),
    ...extra,
  ]);
  const mails: MailMessage[] = [];
  const mail = {
    send: async (m: MailMessage) => {
      mails.push(m);
      return true;
    },
  } as unknown as MailService;
  const bankSync = {
    status: async () => ({
      enabled: true,
      accounts: bankAccounts ?? [
        {
          id: 'a1',
          linked: true,
          bank: { name: 'Banque du Toucan', country: 'FR' },
          validUntil: '2026-08-01T00:00:00Z',
          failure: null,
        },
      ],
    }),
  } as unknown as BankSyncService;
  const service = new NotificationsService(
    db,
    mail,
    new BudgetService(db),
    new ValuationService(db),
    bankSync,
  );
  const row = async () => (await db.orm.public.User.where({ id: 'u1' }).first())!;
  return {
    seed,
    service,
    mails,
    prefs: async () => (await row()).preferences as Record<string, unknown>,
    settings: async () => readNotifications((await row()).preferences),
  };
}

const owner = async (w: World) => ({
  id: 'u1',
  email: 'bill@example.test',
  preferences: await w.prefs(),
});
const titles = (p: Posted[]) => p.map((x) => x.body.title);

describe('the morning job', () => {
  it('sends the bank access ending and the low balance once, with no figure while amounts are off', async () => {
    const server = await ntfy();
    const w = await world({ active: true, target: server.url });
    await w.service.runFor(await owner(w), NOW);

    expect(titles(server.posted)).toEqual([
      'Accès à Banque du Toucan : fin dans 12 jours',
      'Compte courant sous votre seuil le 5 août',
    ]);
    expect(server.posted.every((p) => p.body.topic === 'badlen-bill' && p.url === '/')).toBe(true);
    expect(JSON.stringify(server.posted)).not.toMatch(/€|500|600|700/);

    // The same morning again, and the next one: nothing more to say.
    await w.service.runFor(await owner(w), NOW);
    await w.service.runFor(await owner(w), new Date('2026-07-21T07:00:00.000Z'));
    expect(server.posted).toHaveLength(2);
  });

  it('writes the amounts when the account asked for them', async () => {
    const server = await ntfy();
    const w = await world({
      active: true,
      amounts: true,
      target: server.url,
      events: { ...DEFAULTS.events, bank: false },
    });
    await w.service.runFor(await owner(w), NOW);
    expect(titles(server.posted)).toEqual(['Compte courant sous 500,00 € le 5 août']);
    expect(server.posted[0]!.body.message).toContain('Solde projeté ce jour-là : -100,00 €');
  });

  it('says nothing for an event switched off, nor when the whole is off', async () => {
    const server = await ntfy();
    const off = await world({
      active: true,
      target: server.url,
      events: { ...DEFAULTS.events, bank: false, low: false },
    });
    await off.service.runFor(await owner(off), NOW);
    const idle = await world({ active: false, target: server.url });
    await idle.service.runFor(await owner(idle), NOW);
    expect(server.posted).toEqual([]);
  });

  it('keeps a message it could not deliver for the next morning', async () => {
    const server = await ntfy(500);
    const w = await world({
      active: true,
      target: server.url,
      events: { ...DEFAULTS.events, bank: false },
    });
    await w.service.runFor(await owner(w), NOW);
    expect((await w.settings()).sent).toEqual({});
    server.state.status = 200;
    await w.service.runFor(await owner(w), new Date('2026-07-21T07:00:00.000Z'));
    expect(server.posted).toHaveLength(2);
    expect(Object.keys((await w.settings()).sent)).toEqual(['low']);
  });

  it('announces a low balance once per episode, and again after the balance recovered', async () => {
    const server = await ntfy();
    const w = await world({
      active: true,
      target: server.url,
      events: { ...DEFAULTS.events, bank: false },
    });
    await w.service.runFor(await owner(w), NOW);
    // A new bank balance already under the threshold: the crossing day is now that morning,
    // and still the same episode.
    await w.seed('ManualBalance', [
      { id: 'm1b', accountId: 'a1', date: new Date('2026-07-21'), balance: '100.00' },
    ]);
    await w.service.runFor(await owner(w), new Date('2026-07-21T07:00:00.000Z'));
    await w.service.runFor(await owner(w), new Date('2026-07-22T07:00:00.000Z'));
    expect(server.posted).toHaveLength(1);

    await w.seed('ManualBalance', [
      { id: 'm2', accountId: 'a1', date: new Date('2026-07-22'), balance: '5000.00' },
    ]);
    await w.service.runFor(await owner(w), new Date('2026-07-23T07:00:00.000Z'));
    expect(Object.keys((await w.settings()).sent)).not.toContain('low');
    await w.seed('ManualBalance', [
      { id: 'm3', accountId: 'a1', date: new Date('2026-07-23'), balance: '600.00' },
    ]);
    await w.service.runFor(await owner(w), new Date('2026-07-24T07:00:00.000Z'));
    expect(server.posted).toHaveLength(2);
  });

  it('sends one message for two linked accounts of the same bank', async () => {
    const server = await ntfy();
    const toucan = {
      linked: true,
      bank: { name: 'Banque du Toucan', country: 'FR' },
      validUntil: '2026-08-01T00:00:00Z',
      failure: { at: '2026-07-20T05:00:00.000Z', reason: 'unavailable' },
    };
    const w = await world(
      { active: true, target: server.url, events: { ...DEFAULTS.events, low: false } },
      [],
      {},
      [
        { id: 'a1', ...toucan },
        { id: 'a2', ...toucan },
      ],
    );
    await w.service.runFor(await owner(w), NOW);
    expect(titles(server.posted)).toEqual([
      'Accès à Banque du Toucan : fin dans 12 jours',
      'Lecture de Banque du Toucan en échec',
    ]);
  });

  it('offers a large expense again when the run could not deliver it', async () => {
    const server = await ntfy(500);
    const w = await world(
      {
        active: true,
        target: server.url,
        since: '2026-07-19T07:00:00.000Z',
        events: { bank: false, sync: false, low: false, price: false, big: true, month: false },
      },
      [op('b1', '2026-07-19', '-450', 'CB GARAGE MARTIN', '2026-07-19T20:00:00.000Z')],
    );
    await w.service.runFor(await owner(w), NOW);
    expect((await w.settings()).since).toBe('2026-07-19T07:00:00.000Z');
    server.state.status = 200;
    await w.service.runFor(await owner(w), new Date('2026-07-21T07:00:00.000Z'));
    expect(server.posted.map((p) => p.body.message)).toEqual([
      'CB GARAGE MARTIN',
      'CB GARAGE MARTIN',
    ]);
    expect((await w.settings()).since).toBe('2026-07-21T07:00:00.000Z');
  });

  it('does not undo a save made while the job was running', async () => {
    const server = await ntfy();
    const w = await world({
      active: true,
      target: server.url,
      events: { ...DEFAULTS.events, bank: false },
    });
    const started = await owner(w);
    await w.service.save('u1', { ...DEFAULTS, active: false, target: server.url });
    await w.service.runFor(started, NOW);
    expect(await w.settings()).toMatchObject({ active: false });
  });

  it('reports a large expense that arrived since the last run, and not an old one', async () => {
    const server = await ntfy();
    const w = await world(
      {
        active: true,
        target: server.url,
        since: '2026-07-19T07:00:00.000Z',
        events: { bank: false, sync: false, low: false, price: false, big: true, month: false },
      },
      [
        op('b1', '2026-07-19', '-450', 'CB GARAGE MARTIN', '2026-07-19T20:00:00.000Z'),
        op('b2', '2026-07-15', '-900', 'CB VIEUX CANAPE', '2026-07-16T20:00:00.000Z'),
        op('b3', '2026-07-19', '-40', 'CB BOULANGERIE', '2026-07-19T20:00:00.000Z'),
      ],
    );
    await w.service.runFor(await owner(w), NOW);
    expect(server.posted.map((p) => p.body)).toEqual([
      { topic: 'badlen-bill', title: 'Grosse dépense', message: 'CB GARAGE MARTIN' },
    ]);
  });

  it('announces a price charged for the first time this week, not one changed months ago', async () => {
    const server = await ntfy();
    const monthly = (name: string, day: string, prices: string[]) =>
      prices.map((amount, i) => {
        const month = new Date(Date.UTC(2026, 6 - prices.length + 1 + i, 1)).toISOString();
        return op(`${name}${i}`, `${month.slice(0, 7)}-${day}`, `-${amount}`, `PRLV ${name}`);
      });
    const w = await world(
      {
        active: true,
        target: server.url,
        since: '2026-07-19T07:00:00.000Z',
        events: { bank: false, sync: false, low: false, price: true, big: false, month: false },
      },
      [
        ...monthly('NETFLIX', '12', [
          '10.99',
          '10.99',
          '10.99',
          '13.49',
          '13.49',
          '13.49',
          '13.49',
        ]),
        ...monthly('SPOTIFY', '15', ['9.99', '9.99', '9.99', '9.99', '11.99']),
      ],
    );
    await w.service.runFor(await owner(w), NOW);
    expect(titles(server.posted)).toEqual(['Spotify change de prix']);
  });

  it('sends last month summary on the first days of a month, once', async () => {
    const server = await ntfy();
    const w = await world({
      active: true,
      target: server.url,
      events: { bank: false, sync: false, low: false, price: false, big: false, month: true },
    });
    await w.service.runFor(await owner(w), new Date('2026-07-02T07:00:00.000Z'));
    await w.service.runFor(await owner(w), new Date('2026-07-03T07:00:00.000Z'));
    await w.service.runFor(await owner(w), new Date('2026-07-20T07:00:00.000Z'));
    expect(titles(server.posted)).toEqual(['Le bilan de juin']);
  });

  it('writes to the account address on the e-mail channel', async () => {
    const w = await world({
      active: true,
      channel: 'email',
      events: { ...DEFAULTS.events, low: false },
    });
    await w.service.runFor(await owner(w), NOW);
    expect(w.mails).toEqual([
      {
        to: 'bill@example.test',
        subject: 'Accès à Banque du Toucan : fin dans 12 jours',
        text: "Renouvelez-le avant le 1 août dans Réglages, Synchronisations, ou la lecture s'arrêtera.",
      },
    ]);
  });
});

describe('saving and testing', () => {
  const form = (
    server: string,
    over: Partial<NotificationSettings> = {},
  ): NotificationSettings => ({
    ...DEFAULTS,
    active: true,
    target: server,
    ...over,
  });

  it('keeps the settings in the preferences, beside the others and with the job memory', async () => {
    const w = await world({
      active: true,
      target: 'http://192.168.1.10:8090/x',
      sent: { 'low:1': '2026-07-01' },
    } as never);
    await w.service.save('u1', form('http://192.168.1.10:8090/badlen-bill', { amounts: true }));
    const prefs = await w.prefs();
    expect(prefs.skin).toBe('sand');
    expect(await w.settings()).toMatchObject({
      active: true,
      amounts: true,
      target: 'http://192.168.1.10:8090/badlen-bill',
      sent: { 'low:1': '2026-07-01' },
    });
    expect(await w.service.get('u1')).toEqual(
      form('http://192.168.1.10:8090/badlen-bill', { amounts: true }),
    );
  });

  it('refuses an address that is not one, an empty one while on, and a metadata address', async () => {
    const w = await world({});
    await expect(w.service.save('u1', form('ftp://nas/x'))).rejects.toThrow(BadRequestException);
    await expect(w.service.save('u1', form(''))).rejects.toThrow("Saisissez l'adresse du service.");
    await expect(w.service.save('u1', form('http://169.254.169.254/latest'))).rejects.toThrow(
      BadRequestException,
    );
    expect((await w.settings()).target).toBe('');
  });

  it('sends a test through the channel as typed, and says what the service answered', async () => {
    const server = await ntfy();
    const w = await world({});
    await w.service.test('u1', 'ntfy', server.url);
    expect(server.posted[0]!.body).toEqual({
      topic: 'badlen-bill',
      title: 'Essai de Badlen',
      message: 'Si vous lisez ce message, ce canal fonctionne.',
    });
    server.state.status = 401;
    await expect(w.service.test('u1', 'ntfy', server.url)).rejects.toThrow(
      'Le service a répondu 401 : il a refusé le message.',
    );
    await expect(w.service.test('u1', 'webhook', 'http://127.0.0.1:1/none')).rejects.toThrow(
      BadGatewayException,
    );
  });

  it('sends a test e-mail to the account address', async () => {
    const w = await world({});
    await w.service.test('u1', 'email', '');
    expect(w.mails.map((m) => m.to)).toEqual(['bill@example.test']);
  });

  it('closes the demonstration account to saving and testing', async () => {
    const w = await world({}, [], { isDemo: true });
    await expect(w.service.test('u1', 'webhook', 'http://192.168.1.10/x')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(w.service.save('u1', form('http://192.168.1.10/x'))).rejects.toThrow(
      ForbiddenException,
    );
  });
});

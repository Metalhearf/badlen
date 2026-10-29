// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as argon2 from 'argon2';
import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import type { PrismaService } from '../prisma/prisma.service';
import { FakePrisma } from '../common/fake-prisma';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { MailService, type MailMessage } from '../mail/mail.service';
import { ValuationService } from '../accounts/valuation.service';
import type { AuthService } from '../auth/auth.service';
import { HandOverService } from './hand-over.service';
import { RelayService } from './relay.service';
import { recordLifeSign } from './life-sign';

const START = new Date('2026-01-01T10:00:00Z');
const day = (n: number) => new Date(START.getTime() + n * 86_400_000);
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await argon2.hash('correct horse', { type: argon2.argon2id });
});
afterEach(() => vi.useRealTimers());

function world(origin = 'https://wealth.example') {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  const db = new FakePrisma();
  db.seed('user', [
    {
      id: 'u1',
      email: 'bill@example.test',
      username: 'bill',
      firstName: 'Bill',
      lastName: 'Yonaire',
      passwordHash,
      isDemo: false,
      totpEnabled: false,
      preferences: { lang: 'fr' },
    },
  ]);
  const prisma = db.client() as PrismaService;
  const values: Record<string, unknown> = {
    SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    WEB_ORIGIN: origin,
  };
  const config = {
    get: (k: string) => values[k],
    getOrThrow: (k: string) => values[k],
  } as unknown as ConfigService<AppConfig, true>;
  const secrets = new SecretCryptoService(config);
  const mail = new MailService(prisma, secrets, config);
  const sent: MailMessage[] = [];
  let refusing = false;
  mail.status = async () =>
    ({ source: 'environment' }) as Awaited<ReturnType<MailService['status']>>;
  mail.send = async (m) => {
    if (refusing) return false;
    sent.push(m);
    return true;
  };
  const auth = {
    requireUser: async (id: string) => db.rows('user').find((u) => u.id === id),
    requireSecondFactor: async () => undefined,
  } as unknown as AuthService;
  const handOver = new HandOverService(prisma, new ValuationService(prisma));
  const relay = new RelayService(prisma, mail, secrets, auth, handOver, config);
  const linkIn = (m: MailMessage) => /jeton=([\w-]+)/.exec(m.text)![1]!;
  const events = () => db.rows('relayEvent').map((e) => e.kind);
  const at = async (n: number) => {
    vi.setSystemTime(day(n));
    await relay.run(day(n));
  };
  return {
    db,
    prisma,
    relay,
    sent,
    linkIn,
    events,
    at,
    refuse: (v: boolean) => (refusing = v),
  };
}

const SETUP = {
  relativeName: 'Claire Yonaire',
  relativeEmail: 'claire@example.test',
  useCode: true,
  password: 'correct horse',
};

async function armed(useCode = true) {
  const w = world();
  const { code } = await w.relay.setUp('u1', { ...SETUP, useCode }, {});
  await w.relay.confirm(w.linkIn(w.sent[0]!));
  w.sent.length = 0;
  return { ...w, code };
}

describe('setting up the relay', () => {
  it('asks for the password, writes to the relative once, and answers the code once', async () => {
    const w = world();
    await expect(w.relay.setUp('u1', { ...SETUP, password: 'wrong' }, {})).rejects.toThrow();
    await expect(
      w.relay.setUp('u1', { ...SETUP, relativeEmail: 'BILL@example.test' }, {}),
    ).rejects.toThrow();

    const { code } = await w.relay.setUp('u1', SETUP, {});
    expect(code).toMatch(/^([A-HJKMNP-Z2-9]{4}-){4}[A-HJKMNP-Z2-9]{4}$/);
    expect(w.sent.map((m) => m.to)).toEqual(['claire@example.test', 'bill@example.test']);
    expect(w.sent[0]!.subject).toBe('Bill Yonaire vous confie un rôle de proche dans Badlen');
    expect(w.sent[0]!.text).toContain('/proche/confirmer?jeton=');
    expect(w.sent[0]!.text).not.toContain(code!);
    expect(w.events()).toEqual(['armed']);
    expect((await w.relay.status('u1')).relay).toMatchObject({ confirmedAt: null, withCode: true });
  });

  it('is not offered on an instance whose links only open on this machine', async () => {
    const w = world('http://localhost:8080');
    await expect(w.relay.setUp('u1', SETUP, {})).rejects.toThrow(/cette machine/);
  });

  it('waits for the relative to confirm before counting anything', async () => {
    const w = world();
    await w.relay.setUp('u1', SETUP, {});
    w.sent.length = 0;
    await w.at(300);
    expect(w.sent).toEqual([]);
  });

  it('lets the relative decline, which stops the relay and tells its owner', async () => {
    const w = world();
    await w.relay.setUp('u1', SETUP, {});
    const link = w.linkIn(w.sent[0]!);
    w.sent.length = 0;
    await w.relay.decline(link);
    expect(w.db.rows('relay')).toEqual([]);
    expect(w.sent.map((m) => m.to)).toEqual(['bill@example.test']);
    expect(w.events()).toEqual(['armed', 'declined']);
  });
});

describe('the calendar, one step a night', () => {
  it('reminds on day 90, 93 and 97, warns on day 104 and sends the letter on day 111', async () => {
    const w = await armed();
    await w.at(82);
    expect((await w.relay.status('u1')).relay!.askAlive).toBe(false);
    await w.at(83);
    expect((await w.relay.status('u1')).relay!.askAlive).toBe(true);
    await w.at(89);
    expect(w.sent).toEqual([]);

    await w.at(90);
    expect(w.sent.map((m) => [m.to, m.subject])).toEqual([
      ['bill@example.test', "Badlen : un signe de vie, s'il vous plaît"],
    ]);
    expect(w.sent[0]!.text).toContain('/signe-de-vie?jeton=');
    expect(w.sent[0]!.text).toContain('le 22 avril 2026');
    await w.at(90);
    await w.at(92);
    expect(w.sent).toHaveLength(1);

    await w.at(93);
    await w.at(97);
    expect(w.sent).toHaveLength(3);
    // Asked in the app until the letter leaves, not only in the week before the first mail.
    expect((await w.relay.status('u1')).relay!.askAlive).toBe(true);
    await w.at(104);
    expect(w.sent[3]!.subject).toBe('Dans 7 jours, Claire Yonaire recevra votre dossier');

    await w.at(110);
    expect(w.sent).toHaveLength(4);
    await w.at(111);
    const [letter, notice] = w.sent.slice(4);
    expect(letter!.to).toBe('claire@example.test');
    expect(letter!.subject).toBe('Le dossier préparé pour vous par Bill Yonaire');
    const pdf = letter!.attachments![0]!.content;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('/Encrypt');
    expect(notice!.to).toBe('bill@example.test');
    expect(notice!.subject).toBe('Votre dossier a été ouvert à Claire Yonaire');
    expect(w.events().slice(-5)).toEqual([
      'reminder',
      'reminder',
      'reminder',
      'last_notice',
      'sent',
    ]);

    // Ninety days online, then the copy closes.
    const link = w.linkIn(letter!);
    expect(await w.relay.dossier(link)).toMatchObject({ holder: 'Bill Yonaire', needsCode: true });
    await w.at(200);
    expect(await w.relay.dossier(link)).toBeTruthy();
    await w.at(201);
    await expect(w.relay.dossier(link)).rejects.toThrow();
  });

  it('takes only the next step after a long stop, and gives it its delay', async () => {
    const w = await armed();
    await w.at(150);
    expect(w.sent).toHaveLength(1);
    await w.at(151);
    expect(w.sent).toHaveLength(1);
    await w.at(153);
    expect(w.sent).toHaveLength(2);
  });

  it('starts over on a sign of life, by a login or by the link of a reminder', async () => {
    const w = await armed();
    await w.at(90);
    await recordLifeSign(w.prisma, 'u1', 'login');
    await w.at(93);
    expect(w.sent).toHaveLength(1);

    await w.at(190);
    expect(w.sent).toHaveLength(2);
    const link = w.linkIn(w.sent[1]!);
    await w.relay.aliveByLink(link);
    await expect(w.relay.aliveByLink(link)).rejects.toThrow();
    await w.at(193);
    expect(w.sent).toHaveLength(2);
    expect(w.events().filter((e) => e === 'alive')).toEqual(['alive', 'alive']);
  });

  it('keeps the step to try again tomorrow when the mail server refuses the letter', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104]) await w.at(n);
    w.refuse(true);
    await w.at(111);
    expect(w.db.rows('relay')[0]!.stage).toBe(4);
    expect(w.events().at(-1)).toBe('send_failed');
    w.refuse(false);
    await w.at(112);
    expect(w.db.rows('relay')[0]!.stage).toBe(5);
  });

  it('no longer starts over once the letter has left', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    await recordLifeSign(w.prisma, 'u1', 'login');
    expect(w.db.rows('relay')[0]!.stage).toBe(5);
  });
});

describe("the relative's copy", () => {
  it('opens with the code only, and closes for a day after five wrong ones', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const link = w.linkIn(w.sent.find((m) => m.to === 'claire@example.test')!);
    w.sent.length = 0;

    const pdf = await w.relay.dossierLetter(link, w.code!.toLowerCase().replaceAll('-', ' '));
    expect(pdf.toString('latin1')).not.toContain('/Encrypt');
    expect(w.sent.map((m) => m.subject)).toEqual(['Badlen : votre dossier en ligne']);

    for (let i = 0; i < 5; i++)
      await expect(w.relay.dossierLetter(link, 'AAAA-AAAA-AAAA-AAAA-AAAA')).rejects.toThrow(
        /n'ouvre pas/,
      );
    await expect(w.relay.dossierLetter(link, w.code!)).rejects.toThrow(/Trop d'essais/);
    vi.setSystemTime(day(112.5));
    expect((await w.relay.dossierLetter(link, w.code!)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('opens with the link alone when the reader chose no code', async () => {
    const w = await armed(false);
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const letter = w.sent.find((m) => m.to === 'claire@example.test')!;
    expect(letter.attachments![0]!.content.toString('latin1')).not.toContain('/Encrypt');
    expect((await w.relay.dossier(w.linkIn(letter))).needsCode).toBe(false);
    expect(await w.relay.dossierLetter(w.linkIn(letter))).toBeInstanceOf(Buffer);
  });

  it('is closed by its owner stopping the relay', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const link = w.linkIn(w.sent.find((m) => m.to === 'claire@example.test')!);
    await w.relay.stop('u1', 'correct horse', {});
    await expect(w.relay.dossier(link)).rejects.toThrow();
  });
});

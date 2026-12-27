// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GoneException, Logger } from '@nestjs/common';
import { cheapHash } from '../common/cheap-hash';
import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/configuration';
import { emptyDatabase } from '../common/test-db';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { MailService, type MailMessage } from '../mail/mail.service';
import { ValuationService } from '../accounts/valuation.service';
import { BackupCryptoService, type EncryptedBackup } from '../crypto/backup-crypto.service';
import { DataIoService } from '../data-io/data-io.service';
import type { AuthService } from '../auth/auth.service';
import { HandOverService } from './hand-over.service';
import { RelayService } from './relay.service';
import { holdRelay, recordLifeSign } from './life-sign';
import { HandOverController } from './hand-over.controller';
import type { AuthUser } from '../auth/decorators';

const START = new Date('2026-01-01T10:00:00Z');
const day = (n: number) => new Date(START.getTime() + n * 86_400_000);
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await cheapHash('correct horse');
});
afterEach(() => vi.useRealTimers());

async function world(origin = 'https://wealth.example') {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  const db = await emptyDatabase();
  await db.seed('User', [
    {
      id: 'u1',
      email: 'bill@example.test',
      username: 'bill',
      firstName: 'Bill',
      lastName: 'Lionnaire',
      passwordHash,
      isDemo: false,
      totpEnabled: false,
      preferences: { lang: 'fr' },
    },
  ]);
  const prisma = db.db;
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
  let during: (() => Promise<void>) | null = null;
  mail.status = async () =>
    ({ source: 'environment' }) as Awaited<ReturnType<MailService['status']>>;
  mail.send = async (m) => {
    await during?.();
    if (refusing) return false;
    sent.push(m);
    return true;
  };
  const auth = {
    requireUser: (id: string) => prisma.orm.public.User.where({ id }).firstOrThrow(),
    requireSecondFactor: async () => undefined,
  } as unknown as AuthService;
  const handOver = new HandOverService(prisma, new ValuationService(prisma));
  const dataIo = new DataIoService(prisma, secrets, new BackupCryptoService());
  const relay = new RelayService(prisma, mail, secrets, auth, handOver, dataIo, config);
  const linkIn = (m: MailMessage) => /jeton=([\w-]+)/.exec(m.text)![1]!;
  /**
   * The journal in the order it was written. Under the frozen clock its rows share their
   * timestamps, and the table is only appended to until it holds more than it keeps, so the
   * physical order is the written one.
   */
  const events = async () =>
    (await db.sql<{ kind: string }>('SELECT kind FROM "RelayEvent" ORDER BY ctid')).map(
      (e) => e.kind,
    );
  const theRelay = () => prisma.orm.public.Relay.where({ userId: 'u1' }).first();
  const relays = () => prisma.orm.public.Relay.all();
  const at = async (n: number) => {
    vi.setSystemTime(day(n));
    await relay.run(day(n));
  };
  return {
    db,
    prisma,
    mail,
    handOver,
    relay,
    sent,
    linkIn,
    events,
    theRelay,
    relays,
    at,
    refuse: (v: boolean) => (refusing = v),
    during: (fn: (() => Promise<void>) | null) => (during = fn),
  };
}

/** Presses on "I am here", a second apart so the journal can order them. */
async function presses(w: Awaited<ReturnType<typeof world>>, n: number) {
  for (let i = 0; i < n; i++) {
    vi.setSystemTime(Date.now() + 1000);
    await w.relay.alive('u1');
  }
}

const SETUP = {
  relativeName: 'Claire Lionnaire',
  relativeEmail: 'claire@example.test',
  useCode: true,
  withExport: false,
  silenceDays: 90,
  password: 'correct horse',
};

async function armed(useCode = true, withExport = false) {
  const w = await world();
  const { code } = await w.relay.setUp('u1', { ...SETUP, useCode, withExport }, {});
  await w.relay.confirm(w.linkIn(w.sent[0]!));
  w.sent.length = 0;
  return { ...w, code };
}

describe('setting up the relay', () => {
  it('asks for the password, writes to the relative once, and answers the code once', async () => {
    const w = await world();
    await expect(w.relay.setUp('u1', { ...SETUP, password: 'wrong' }, {})).rejects.toThrow();
    await expect(
      w.relay.setUp('u1', { ...SETUP, relativeEmail: 'BILL@example.test' }, {}),
    ).rejects.toThrow();

    const { code } = await w.relay.setUp('u1', SETUP, {});
    expect(code).toMatch(/^([A-HJKMNP-Z2-9]{4}-){4}[A-HJKMNP-Z2-9]{4}$/);
    expect(w.sent.map((m) => m.to)).toEqual(['claire@example.test', 'bill@example.test']);
    expect(w.sent[0]!.subject).toBe('Un rôle de proche vous est confié dans Badlen');
    expect(w.sent[0]!.text).toContain('/proche/confirmer?jeton=');
    expect(w.sent[0]!.text).not.toContain(code!);
    expect(await w.events()).toEqual(['armed']);
    // Nothing leaves before the relative confirms, so no date is promised either.
    expect((await w.relay.status('u1')).relay).toMatchObject({
      confirmedAt: null,
      withCode: true,
      phase: 'waiting',
      sendOn: null,
    });
    await w.relay.confirm(w.linkIn(w.sent[0]!));
    expect((await w.relay.status('u1')).relay).toMatchObject({ phase: 'armed', sendOn: day(111) });
  });

  it('invites at most three relatives a day, and keeps the holder name out of the subject', async () => {
    const w = await world();
    await w.prisma.orm.public.User.where({ id: 'u1' }).updateAndCount({
      firstName: 'URGENT: call +00 0000 0000',
    });
    for (const n of [1, 2, 3]) {
      await w.relay.setUp('u1', { ...SETUP, relativeEmail: `r${n}@example.test` }, {});
    }
    // The same relative again sends nothing, so it is not held back.
    await w.relay.setUp('u1', { ...SETUP, relativeEmail: 'r3@example.test' }, {});
    await expect(
      w.relay.setUp('u1', { ...SETUP, relativeEmail: 'r4@example.test' }, {}),
    ).rejects.toMatchObject({ status: 429 });
    const invites = w.sent.filter((m) => m.to !== 'bill@example.test');
    expect(invites.map((m) => m.to)).toEqual([
      'r1@example.test',
      'r2@example.test',
      'r3@example.test',
    ]);
    expect(invites.every((m) => !m.subject.includes('URGENT'))).toBe(true);

    vi.setSystemTime(Date.now() + 86_400_000 + 1);
    await w.relay.setUp('u1', { ...SETUP, relativeEmail: 'r4@example.test' }, {});
  });

  it('keeps its count through a hundred signs of life the same day', async () => {
    const w = await world();
    for (const n of [1, 2, 3]) {
      await w.relay.setUp('u1', { ...SETUP, relativeEmail: `r${n}@example.test` }, {});
    }
    await presses(w, 100);
    await expect(
      w.relay.setUp('u1', { ...SETUP, relativeEmail: 'r4@example.test' }, {}),
    ).rejects.toMatchObject({ status: 429 });
  });

  it('keeps the code on the paper for the same relative, and draws one for a new relative', async () => {
    const w = await armed();
    expect((await w.relay.setUp('u1', { ...SETUP, withExport: true }, {})).code).toBeNull();
    const { code } = await w.relay.openingCode(
      'u1',
      { password: 'correct horse', renew: false },
      {},
    );
    expect(code).toBe(w.code);
    const other = { ...SETUP, relativeEmail: 'jean@example.test' };
    expect((await w.relay.setUp('u1', other, {})).code).not.toBe(w.code);
  });

  it('attaches the export only under an opening code', async () => {
    const w = await world();
    await expect(
      w.relay.setUp('u1', { ...SETUP, useCode: false, withExport: true }, {}),
    ).rejects.toThrow(/code d'ouverture/);
  });

  it('is not offered on an instance whose links only open on this machine', async () => {
    const w = await world('http://localhost:8080');
    await expect(w.relay.setUp('u1', SETUP, {})).rejects.toThrow(/cette machine/);
  });

  it('waits for the relative to confirm before counting anything', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    w.sent.length = 0;
    await w.at(300);
    expect(w.sent).toEqual([]);
  });

  it('lets the relative decline, which stops the relay and tells its owner', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    const link = w.linkIn(w.sent[0]!);
    w.sent.length = 0;
    await w.relay.decline(link);
    expect(await w.relays()).toEqual([]);
    expect(w.sent.map((m) => m.to)).toEqual(['bill@example.test']);
    expect(await w.events()).toEqual(['armed', 'declined']);
  });

  it('tells the reader their letter was saved, relay or not, once an hour at most', async () => {
    const w = await world();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(START);
    const controller = new HandOverController(w.handOver, w.relay);
    const letter = { note: 'Rien ne presse.', contacts: '', papers: '', untracked: '' };
    const save = (showAmounts: boolean) =>
      controller.save({ id: 'u1' } as AuthUser, { ...letter, showAmounts, excluded: [] });
    const notices = () => w.sent.filter((m) => m.subject.includes('votre lettre')).length;
    await save(true);
    for (let i = 0; i < 20; i++) await save(i % 2 === 0);
    expect(w.sent.map((m) => [m.to, m.subject])).toEqual([
      ['bill@example.test', 'Badlen\u202f: votre lettre à vos proches a changé'],
    ]);
    // The saves held back are still told, once, when the hour ends.
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(notices()).toBe(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(notices()).toBe(2);
  });

  it('keeps the invitation, once confirmed, for declining and nothing else', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    const link = w.linkIn(w.sent[0]!);
    await w.relay.confirm(link);
    await expect(w.relay.confirm(link)).rejects.toThrow(/déjà accepté/);
    await w.relay.decline(link);
    expect(await w.relays()).toEqual([]);
    expect(await w.events()).toEqual(['armed', 'confirmed', 'declined']);
  });
});

/**
 * Security audit of 26 December 2026, group "revocation": a set-up proved with the old
 * password, still in flight when the owner changes it, wrote `heldAt: null` after the
 * remedy's hold and pointed a relay the owner was meant to find held at a stranger.
 */
describe('a set-up proved before the password changed', () => {
  it('writes nothing once the owner has changed the password', async () => {
    const w = await world();
    const status = w.mail.status.bind(w.mail);
    w.mail.status = async () => {
      await w.prisma.orm.public.User.where({ id: 'u1' }).updateAndCount({
        passwordHash: await cheapHash('another long passphrase'),
      });
      return status();
    };
    await expect(w.relay.setUp('u1', SETUP, {})).rejects.toThrow();
    expect(await w.theRelay()).toBeNull();
    expect(w.sent).toEqual([]);
  });
});

describe('a relay someone else may have set', () => {
  it('names the address in every notice to its owner, not only the name', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    expect(w.sent[1]!.to).toBe('bill@example.test');
    expect(w.sent[1]!.text).toContain('claire@example.test');
    await w.relay.confirm(w.linkIn(w.sent[0]!));
    w.sent.length = 0;
    await w.at(90);
    await w.at(104);
    await w.at(111);
    const notices = w.sent.filter((m) => m.to === 'bill@example.test');
    expect(notices).toHaveLength(3);
    for (const m of notices) expect(m.text).toContain('claire@example.test');
  });

  it('sends nothing once held by a recovery, until its owner saves it again', async () => {
    const w = await armed();
    expect(await holdRelay(w.prisma, 'u1')).toMatchObject({
      relativeEmail: 'claire@example.test',
    });
    expect((await w.events()).at(-1)).toBe('held');
    expect((await w.relay.status('u1')).relay).toMatchObject({ phase: 'held', sendOn: null });
    await w.at(300);
    expect(w.sent).toEqual([]);

    // The same address, saved again from the owner's session: armed, the relative not asked again.
    vi.setSystemTime(day(301));
    await w.relay.setUp('u1', SETUP, {});
    expect(w.sent.map((m) => m.to)).toEqual(['bill@example.test']);
    expect((await w.relay.status('u1')).relay).toMatchObject({ phase: 'armed' });
    for (const n of [90, 93, 97, 104, 111]) await w.at(301 + n);
    expect(w.sent.some((m) => m.to === 'claire@example.test')).toBe(true);
  });

  it('holds nothing once the letter has left', async () => {
    const w = await armed();
    await w.at(90);
    await w.at(93);
    await w.at(97);
    await w.at(104);
    await w.at(111);
    expect(await holdRelay(w.prisma, 'u1')).toBeNull();
    expect((await w.relay.status('u1')).relay!.phase).toBe('sent');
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
    expect(w.sent[3]!.subject).toBe('Dans 7 jours, Claire Lionnaire recevra votre dossier');

    await w.at(110);
    expect(w.sent).toHaveLength(4);
    await w.at(111);
    const [letter, notice] = w.sent.slice(4);
    expect(letter!.to).toBe('claire@example.test');
    expect(letter!.subject).toBe('Le dossier préparé pour vous par Bill Lionnaire');
    const pdf = letter!.attachments![0]!.content;
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain('/Encrypt');
    expect(notice!.to).toBe('bill@example.test');
    expect(notice!.subject).toBe('Votre dossier a été ouvert à Claire Lionnaire');
    expect((await w.events()).slice(-5)).toEqual([
      'reminder',
      'reminder',
      'reminder',
      'last_notice',
      'sent',
    ]);

    // Ninety days online, then the copy closes.
    const link = w.linkIn(letter!);
    expect(await w.relay.dossier(link)).toMatchObject({
      holder: 'Bill Lionnaire',
      needsCode: true,
    });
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

  it('waits the silence the reader chose, then keeps the same reminders', async () => {
    const w = await world();
    await w.relay.setUp('u1', { ...SETUP, silenceDays: 60 }, {});
    await w.relay.confirm(w.linkIn(w.sent[0]!));
    w.sent.length = 0;
    expect((await w.relay.status('u1')).relay!.sendOn).toEqual(day(81));
    await w.at(59);
    expect(w.sent).toEqual([]);
    for (const n of [60, 63, 67, 74]) await w.at(n);
    expect(w.sent.map((m) => m.to)).toEqual(Array(4).fill('bill@example.test'));
    await w.at(81);
    expect(w.sent[4]!.to).toBe('claire@example.test');
  });

  it('never sends sooner than a reminder said when the silence is shortened, and keeps the code', async () => {
    const w = await armed();
    await w.at(90);
    await w.at(93);
    expect(w.sent[1]!.text).toContain('le 22 avril 2026');

    vi.setSystemTime(day(95));
    const { code } = await w.relay.setUp('u1', { ...SETUP, silenceDays: 60 }, {});
    expect(code).toBeNull();
    expect((await w.events()).slice(-2)).toEqual(['armed', 'silence']);
    expect((await w.relay.status('u1')).relay).toMatchObject({
      silenceDays: 60,
      withCode: true,
      sendOn: day(176),
    });
    w.sent.length = 0;
    await w.at(111);
    await w.at(154);
    expect(w.sent.filter((m) => m.to === 'claire@example.test')).toEqual([]);
    for (const n of [155, 158, 162, 169, 176]) await w.at(n);
    expect(w.sent.at(-2)!.to).toBe('claire@example.test');
    const opened = await w.relay.openingCode('u1', { password: 'correct horse', renew: false }, {});
    expect(opened.code).toBe(w.code);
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
    expect((await w.events()).filter((e) => e === 'alive')).toEqual(['alive', 'alive']);
  });

  it('keeps the step to try again tomorrow when the mail server refuses the letter', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104]) await w.at(n);
    w.refuse(true);
    await w.at(111);
    expect((await w.theRelay())!.stage).toBe(4);
    expect((await w.events()).at(-1)).toBe('send_failed');
    w.refuse(false);
    await w.at(112);
    expect((await w.theRelay())!.stage).toBe(5);
  });

  it('starts over on a sign of life given while a send that then fails was under way', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104]) await w.at(n);
    w.refuse(true);
    w.during(() => recordLifeSign(w.prisma, 'u1', 'login'));
    await w.at(111);
    w.during(null);
    w.refuse(false);
    expect((await w.theRelay())!.stage).toBe(0);
    await w.at(112);
    expect((await w.theRelay())!.stage).toBe(0);
  });

  it('no longer starts over once the letter has left', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    await recordLifeSign(w.prisma, 'u1', 'login');
    expect((await w.theRelay())!.stage).toBe(5);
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

  it('outlives the invitation: declining once the letter has left closes nothing', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    const invite = w.linkIn(w.sent[0]!);
    await w.relay.confirm(invite);
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const link = w.linkIn(w.sent.find((m) => m.to === 'claire@example.test' && m.attachments)!);
    await expect(w.relay.decline(invite)).rejects.toThrow();
    expect((await w.relay.dossier(link)).needsCode).toBe(true);
  });

  it('is closed by its owner stopping the relay', async () => {
    const w = await armed();
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const link = w.linkIn(w.sent.find((m) => m.to === 'claire@example.test')!);
    await w.relay.stop('u1', 'correct horse', {});
    await expect(w.relay.dossier(link)).rejects.toThrow();
  });
});

describe('the opening code on paper', () => {
  const PROVED = { password: 'correct horse', renew: false };

  it('is shown again only under the password, and the journal says so', async () => {
    const w = await armed();
    await expect(w.relay.openingCode('u1', { ...PROVED, password: 'wrong' }, {})).rejects.toThrow();
    expect((await w.relay.openingCode('u1', PROVED, {})).code).toBe(w.code);
    expect((await w.events()).at(-1)).toBe('code_printed');
    expect(JSON.stringify(await w.prisma.orm.public.RelayEvent.all())).not.toContain(w.code!);
  });

  it('is drawn anew, which voids the old one and tells the reader', async () => {
    const w = await armed();
    const { code } = await w.relay.openingCode('u1', { ...PROVED, renew: true }, {});
    expect(code).not.toBe(w.code);
    expect((await w.events()).at(-1)).toBe('code_renewed');
    expect(w.sent.map((m) => m.to)).toEqual(['bill@example.test']);
    expect(w.sent[0]!.text).toContain("l'ancien n'ouvre plus rien");
    expect(w.sent[0]!.text).not.toContain(code);

    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const link = w.linkIn(w.sent.find((m) => m.to === 'claire@example.test')!);
    await expect(w.relay.dossierLetter(link, w.code!)).rejects.toThrow(/n'ouvre pas/);
    expect(await w.relay.dossierLetter(link, code)).toBeInstanceOf(Buffer);
    // The letter left under that code: a new one would lock the relative out.
    await expect(w.relay.openingCode('u1', { ...PROVED, renew: true }, {})).rejects.toThrow(
      /partie scellée/,
    );
  });

  it('is not there to show on a relay without one', async () => {
    const w = await armed(false);
    await expect(w.relay.openingCode('u1', PROVED, {})).rejects.toThrow(/pas de code/);
  });
});

describe('the trial', () => {
  it("sends the relative's message to the reader alone, marked, and leaves the relay as it was", async () => {
    const w = await armed();
    await w.at(90);
    const before = await w.theRelay();
    w.sent.length = 0;

    await w.relay.trial('u1', 'correct horse', {});
    expect(w.sent.map((m) => [m.to, m.subject])).toEqual([
      ['bill@example.test', 'Essai\u202f: Le dossier préparé pour vous par Bill Lionnaire'],
    ]);
    const [mail] = w.sent;
    expect(mail!.text).toMatch(/^Ceci est un essai/);
    expect(mail!.text).toContain('/proche/dossier?jeton=');
    expect(mail!.text).not.toContain(w.code!);
    expect(mail!.attachments!.map((a) => a.contentType)).toEqual(['application/pdf']);
    expect(mail!.attachments![0]!.content.toString('latin1')).toContain('/Encrypt');
    await expect(w.relay.dossier(w.linkIn(mail!))).rejects.toThrow();
    expect(await w.theRelay()).toEqual(before);
    expect((await w.events()).at(-1)).toBe('trial_sent');
  });

  it('asks for the password, and allows three a day', async () => {
    const w = await armed();
    await expect(w.relay.trial('u1', 'wrong', {})).rejects.toThrow();
    for (let i = 0; i < 3; i++) await w.relay.trial('u1', 'correct horse', {});
    await expect(w.relay.trial('u1', 'correct horse', {})).rejects.toThrow(/Trois essais/);
    await presses(w, 100);
    await expect(w.relay.trial('u1', 'correct horse', {})).rejects.toThrow(/Trois essais/);
    vi.setSystemTime(day(1.1));
    await expect(w.relay.trial('u1', 'correct horse', {})).resolves.toBeUndefined();
  });

  it('counts a trial from the moment it starts, so ones started during its send fit the same three', async () => {
    const w = await armed();
    let refused = 0;
    w.during(async () => {
      w.during(null);
      for (let i = 0; i < 3; i++) {
        await w.relay.trial('u1', 'correct horse', {}).catch(() => refused++);
      }
    });
    await w.relay.trial('u1', 'correct horse', {});
    expect(w.sent).toHaveLength(3);
    expect(refused).toBe(1);
    expect((await w.events()).filter((k) => k === 'trial_sent')).toHaveLength(3);
  });

  it('says so when the instance cannot send mail', async () => {
    const w = await armed();
    w.refuse(true);
    await expect(w.relay.trial('u1', 'correct horse', {})).rejects.toThrow(/serveur de messagerie/);
    expect(await w.events()).not.toContain('trial_sent');
  });
});

describe('the full export, attached', () => {
  it('joins the letter sealed under the opening code, and never carries the code', async () => {
    const w = await armed(true, true);
    for (const n of [90, 93, 97, 104, 111]) await w.at(n);
    const mail = w.sent.find((m) => m.to === 'claire@example.test')!;
    expect(mail.text).toContain("l'export complet de Badlen");
    const file = mail.attachments!.find((a) => a.contentType === 'application/json')!;
    expect(file.filename).toBe('badlen-export.chiffre.json');
    const sealed = JSON.parse(file.content.toString()) as EncryptedBackup;
    await expect(
      new BackupCryptoService().open(sealed, 'AAAA-AAAA-AAAA-AAAA-AAAA'),
    ).rejects.toThrow();
    const payload = JSON.stringify(await new BackupCryptoService().open(sealed, w.code!));
    expect(payload).toContain('"accounts"');
    expect(payload).not.toContain(w.code!);
    expect(payload).not.toContain('claire@example.test');
  });
});

describe('a failed run in the log', () => {
  it('names the database error without the query it carries', async () => {
    const w = await world();
    // A real refusal from the server, on the run's first read: its table is gone.
    await w.db.sql('ALTER TABLE "Relay" RENAME TO "RelayAway"');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      await w.relay.runSafely();
      expect(warn.mock.calls).toEqual([['Relay run failed: SqlQueryError 42P01']]);
    } finally {
      warn.mockRestore();
      await w.db.sql('ALTER TABLE "RelayAway" RENAME TO "Relay"');
    }
  });
});

/**
 * Security audit of 26 December 2026, low findings: an invitation or a night's step read
 * before a set-up or a hold changed the relay must not write over what changed it.
 */
describe('a relay changed while a request on its old state is in flight', () => {
  type Private = { byInvite: (link: string) => Promise<unknown> };
  const repointsAfterReading = (w: Awaited<ReturnType<typeof world>>) => {
    const read = (w.relay as unknown as Private).byInvite.bind(w.relay);
    (w.relay as unknown as Private).byInvite = async (link) => {
      const row = await read(link);
      await w.relay.setUp('u1', { ...SETUP, relativeEmail: 'new@example.test' }, {});
      return row;
    };
  };

  it('does not confirm the relay a set-up just pointed at someone else', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    const stale = w.linkIn(w.sent[0]!);
    repointsAfterReading(w);
    await expect(w.relay.confirm(stale)).rejects.toBeInstanceOf(GoneException);
    expect(await w.theRelay()).toMatchObject({
      relativeEmail: 'new@example.test',
      confirmedAt: null,
    });
    expect(await w.events()).not.toContain('confirmed');
  });

  it('does not delete the relay a set-up just pointed at someone else', async () => {
    const w = await world();
    await w.relay.setUp('u1', SETUP, {});
    const stale = w.linkIn(w.sent[0]!);
    repointsAfterReading(w);
    await expect(w.relay.decline(stale)).rejects.toBeInstanceOf(GoneException);
    expect(await w.theRelay()).toMatchObject({ relativeEmail: 'new@example.test' });
    expect(await w.events()).not.toContain('declined');
  });

  it('takes no step for a relay held after the run read its list', async () => {
    const w = await armed();
    type Stepper = { step: (r: unknown, now: Date) => Promise<void> };
    const step = (w.relay as unknown as Stepper).step.bind(w.relay);
    (w.relay as unknown as Stepper).step = async (r, now) => {
      await holdRelay(w.prisma, 'u1');
      return step(r, now);
    };
    await w.at(90);
    expect(await w.theRelay()).toMatchObject({ stage: 0 });
    expect(w.sent).toEqual([]);
  });
});

// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { SMTPServer } from 'smtp-server';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { FakePrisma } from '../common/fake-prisma';
import { runWithLocale } from '../common/request-locale';
import { msg } from '../common/errors';
import type { PrismaService } from '../prisma/prisma.service';
import { MailService, SMTP_KEY } from './mail.service';

/**
 * The client against a real SMTP server, in process.
 *
 * Nothing here is a stub of the protocol: `smtp-server` speaks EHLO, AUTH and DATA the
 * way Mailpit and a provider do, which is what makes this suite able to say that a
 * message left and arrived rather than that a function was called. The same walk was
 * run against Mailpit in a container while this was written; this is the half that
 * survives into every future run.
 */

const USER = 'postmaster@example.test';
const URL_IN_MAIL = 'https://wealth.example/reinitialiser?token=deadbeef';
const PASSWORD = 'a-password-no-answer-may-echo';

interface Received {
  from: string;
  to: string[];
  body: string;
  authenticated: string | null;
}

/**
 * What a mail client shows, which is not always what travels: an accented body goes
 * out quoted-printable, where a literal `=` is written `=3D`. A plain ASCII one goes
 * out as it is, and decoding that would turn `token=abc` into `token«c`.
 */
const decodeQuotedPrintable = (body: string) =>
  /Content-Transfer-Encoding:\s*quoted-printable/i.test(body)
    ? body
        .replace(/=\r?\n/g, '')
        .replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    : body;

let server: SMTPServer;
let port: number;
let inbox: Received[] = [];
/** Set to make the server refuse the next AUTH, the way a wrong password is refused. */
let refuseAuth = false;

beforeAll(async () => {
  server = new SMTPServer({
    authOptional: false,
    disabledCommands: ['STARTTLS'],
    onAuth(auth, _session, callback) {
      if (refuseAuth || auth.username !== USER || auth.password !== PASSWORD) {
        callback(new Error('Invalid username or password'));
        return;
      }
      callback(null, { user: auth.username });
    },
    onData(stream, session, callback) {
      let body = '';
      stream.on('data', (chunk) => (body += String(chunk)));
      stream.on('end', () => {
        inbox.push({
          from: session.envelope.mailFrom === false ? '' : session.envelope.mailFrom.address,
          to: session.envelope.rcptTo.map((r) => r.address),
          body: decodeQuotedPrintable(body),
          authenticated: (session.user as string | undefined) ?? null,
        });
        callback();
      });
    },
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(resolve));
});

afterEach(() => {
  inbox = [];
  refuseAuth = false;
});

/** A port nothing is listening on, found by opening one and closing it again. */
async function deadPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const found = (probe.address() as AddressInfo).port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return found;
}

function makeService(env: Record<string, unknown> = {}) {
  const db = new FakePrisma();
  const key = randomBytes(32).toString('base64');
  const crypto = new SecretCryptoService({
    getOrThrow: () => key,
  } as unknown as ConfigService as never);
  const defaults: Record<string, unknown> = {
    SMTP_HOST: undefined,
    SMTP_PORT: 587,
    SMTP_SECURE: false,
    // The server here offers no STARTTLS, which is the local relay this switch exists for.
    SMTP_REQUIRE_TLS: false,
    SMTP_USER: undefined,
    SMTP_PASSWORD: undefined,
    SMTP_FROM: undefined,
    WEB_ORIGIN: 'https://wealth.example',
  };
  const config = {
    get: (name: string) => ({ ...defaults, ...env })[name],
  } as unknown as ConfigService as never;
  const mail = new MailService(db.client() as unknown as PrismaService, crypto, config);
  return { mail, db };
}

const working = (over: Record<string, unknown> = {}) => ({
  host: '127.0.0.1',
  port,
  secure: false,
  user: USER,
  from: 'badlen@example.test',
  password: PASSWORD,
  ...over,
});

describe('MailService over a real SMTP server', () => {
  it('sends a message, authenticating with the stored password', async () => {
    const { mail } = makeService();
    await mail.save(working());

    const sent = await mail.send({
      to: 'reader@example.test',
      subject: 'Reset',
      text: 'https://wealth.example/reinitialiser?token=abc',
    });

    expect(sent).toBe(true);
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.authenticated).toBe(USER);
    expect(inbox[0]!.from).toBe('badlen@example.test');
    expect(inbox[0]!.to).toEqual(['reader@example.test']);
    expect(inbox[0]!.body).toContain('/reinitialiser?token=abc');
  });

  it('carries the whole reset message, link included', async () => {
    const { mail } = makeService();
    await mail.save(working());
    const url = 'https://wealth.example/reinitialiser?token=deadbeef';
    const message = mail.resetMessage('reader@example.test', url, 'en');

    await mail.send(message);

    expect(message.subject).toBe('Reset your Badlen password');
    expect(message.text).toContain(url);
    expect(message.text).toContain('valid for one hour');
    expect(inbox[0]!.body).toContain(url);
  });

  it('sends nothing to a server without STARTTLS unless the operator allows cleartext', async () => {
    const { mail } = makeService({ SMTP_REQUIRE_TLS: true });
    await mail.save(working());

    await expect(mail.send({ to: 'a@b.test', subject: 's', text: 't' })).rejects.toThrow();
    expect(inbox).toEqual([]);
  });

  it('answers false, and sends nothing, when no server is configured', async () => {
    const { mail } = makeService();
    expect(await mail.send({ to: 'a@b.test', subject: 's', text: 't' })).toBe(false);
    expect(inbox).toEqual([]);
  });

  it('sends without authenticating when the server asks for no account', async () => {
    const open = new SMTPServer({
      authOptional: true,
      disabledCommands: ['STARTTLS', 'AUTH'],
      onData(stream, session, callback) {
        let body = '';
        stream.on('data', (chunk) => (body += String(chunk)));
        stream.on('end', () => {
          inbox.push({
            from: session.envelope.mailFrom === false ? '' : session.envelope.mailFrom.address,
            to: session.envelope.rcptTo.map((r) => r.address),
            body,
            authenticated: null,
          });
          callback();
        });
      },
    });
    await new Promise<void>((resolve) => open.listen(0, '127.0.0.1', resolve));
    const { mail } = makeService();
    await mail.save(working({ port: (open.server.address() as AddressInfo).port, user: '' }));

    try {
      expect(await mail.send({ to: 'a@b.test', subject: 's', text: 't' })).toBe(true);
      expect(inbox).toHaveLength(1);
    } finally {
      await new Promise<void>((resolve) => open.close(resolve));
    }
  });
});

describe('the HTML half of the message', () => {
  const resetHtml = () =>
    makeService().mail.resetMessage('reader@example.test', URL_IN_MAIL, 'fr').html!;

  it('travels in the same message as the plain text', async () => {
    const { mail } = makeService();
    await mail.save(working());

    await mail.send(mail.resetMessage('reader@example.test', URL_IN_MAIL, 'en'));

    const body = inbox[0]!.body;
    expect(body).toContain('multipart/alternative');
    expect(body).toContain('Content-Type: text/plain');
    expect(body).toContain('Content-Type: text/html');
  });

  /**
   * What makes a dark message unreadable in a client that runs its own dark mode is one
   * side of a pair being rewritten: a ground turned light under ink left light. Every
   * cell therefore states its own ground, twice, since Outlook reads the attribute and
   * the rest read the declaration.
   */
  it('states a ground on every cell, as an attribute and as a declaration', () => {
    const cells = resetHtml()
      .replace(/<!--[\s\S]*?-->/g, '')
      .match(/<td[^>]*>/g)!;

    expect(cells.length).toBeGreaterThan(5);
    for (const cell of cells) {
      expect(cell).toMatch(/bgcolor="#[0-9a-f]{6}"/);
      expect(cell).toMatch(/background-color:#[0-9a-f]{6}/);
    }
  });

  /**
   * Outlook for Android is the one client that rewrites a ground and leaves the ink
   * where it was, which is how a dark message turns unreadable. It marks what it
   * touched, so every colour travels as a class the head puts back; a class added
   * without its rule would restore nothing and nothing on screen would say so.
   */
  it('can put every colour it writes back, class by class', () => {
    const html = resetHtml();
    const head = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    const used = new Set([...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(' ')));

    expect(used.size).toBeGreaterThan(4);
    for (const name of used) expect(head).toContain(`[data-ogsc] .${name},`);
  });

  /**
   * The same rewrite, one level up: a wrapper that states a ground and carries no class
   * is restored by nothing, and the card it draws turns white under the message.
   */
  it('carries a restore class on everything that states a ground', () => {
    const tags = resetHtml()
      .replace(/<!--[\s\S]*?-->/g, '')
      .match(/<(?:body|table|td)[^>]*>/g)!;

    for (const tag of tags.filter((t) => /bgcolor=|background-color:/.test(t))) {
      expect(tag).toMatch(/class="[^"]*\bg-/);
    }
  });

  it('announces itself as already dark', () => {
    expect(resetHtml()).toContain('<meta name="color-scheme" content="dark">');
    expect(resetHtml()).toContain('color-scheme:dark');
  });

  it('carries the link on the button and again in the clear', () => {
    const html = resetHtml();
    expect(html.split(`href="${URL_IN_MAIL}"`)).toHaveLength(3);
    expect(html).toContain('Choisir un nouveau mot de passe');
  });

  /**
   * The subject is read a line above the message, in the list the reader opened it from,
   * so a heading repeating it costs a short message a line and says nothing.
   */
  it('does not restate the subject above the message', () => {
    const message = makeService().mail.resetMessage('r@example.test', URL_IN_MAIL, 'en');
    const rendered = message.html!.slice(message.html!.indexOf('<body'));
    expect(rendered).not.toContain(message.subject);
  });

  it('names the instance it came from, in both halves', () => {
    const message = makeService().mail.resetMessage('r@example.test', URL_IN_MAIL, 'en');
    expect(message.text).toContain('Sent by the instance wealth.example');
    expect(message.html).toContain('Sent by the instance wealth.example');
  });

  /** An origin that parses to no host names no instance: a generic line would say less. */
  it('says nothing about the instance when the origin has no host', () => {
    const { mail } = makeService({ WEB_ORIGIN: 'nonsense' });
    for (const message of [
      mail.resetMessage('r@example.test', URL_IN_MAIL, 'en'),
      mail.testMessage('r@example.test', 'en'),
    ]) {
      expect(message.text).not.toContain('Sent by the instance');
      expect(message.html).not.toContain('Sent by the instance');
    }
  });

  it('escapes what it writes into an attribute', () => {
    const html = makeService().mail.resetMessage(
      'r@example.test',
      'https://x.test/r?t=a&b="c',
      'en',
    ).html!;
    expect(html).toContain('https://x.test/r?t=a&amp;b=&quot;c');
    expect(html).not.toContain('b="c');
  });

  it('is absent from no message this product sends', () => {
    const { mail } = makeService();
    expect(mail.testMessage('a@b.test', 'en').html).toContain('<!doctype html>');
    expect(mail.resetMessage('a@b.test', URL_IN_MAIL, 'en').html).toContain('<!doctype html>');
  });
});

describe('where the configuration comes from', () => {
  it('reads the environment when nothing was saved', async () => {
    const { mail } = makeService({
      SMTP_HOST: 'mail.example.test',
      SMTP_PORT: 465,
      SMTP_SECURE: true,
      SMTP_FROM: 'from-env@example.test',
    });

    const status = await mail.status();
    expect(status.source).toBe('environment');
    expect(status.settings).toMatchObject({ host: 'mail.example.test', port: 465, secure: true });
    expect(status.environmentConfigured).toBe(true);
  });

  /**
   * The precedence REGISTRATION_ENABLED already follows, and the
   * reason the screen reports a source: the other way round, an administrator saves a
   * host and a variable undoes it with nothing on screen to say so.
   */
  it('lets the saved configuration win, and hands the question back when it is cleared', async () => {
    const { mail } = makeService({ SMTP_HOST: 'mail.example.test', SMTP_FROM: 'e@example.test' });
    await mail.save(working({ host: 'saved.example.test' }));

    const saved = await mail.status();
    expect(saved.source).toBe('database');
    expect(saved.settings!.host).toBe('saved.example.test');
    expect(saved.environmentConfigured).toBe(true);

    await mail.clear();
    const back = await mail.status();
    expect(back.source).toBe('environment');
    expect(back.settings!.host).toBe('mail.example.test');
  });

  it('says nothing is configured when neither place names a host', async () => {
    const { mail } = makeService();
    expect(await mail.status()).toMatchObject({
      source: null,
      settings: null,
      environmentConfigured: false,
    });
  });
});

describe('the password', () => {
  it('is written encrypted and never read back', async () => {
    const { mail, db } = makeService();
    await mail.save(working());

    const row = db.rows('appSetting').find((r) => r.key === SMTP_KEY)!;
    expect(String(row.value)).not.toContain(PASSWORD);

    const status = await mail.status();
    expect(JSON.stringify(status)).not.toContain(PASSWORD);
    expect(status.passwordSet).toBe(true);
    expect(status.passwordReadable).toBe(true);
  });

  it('survives a save that does not retype it', async () => {
    const { mail } = makeService();
    await mail.save(working());
    await mail.save({ ...working(), password: '' });

    expect(await mail.send({ to: 'a@b.test', subject: 's', text: 't' })).toBe(true);
    expect(inbox[0]!.authenticated).toBe(USER);
  });

  /**
   * The screen is filled from whatever is active, so a form nobody retyped has to leave
   * the instance sending as it was. Saving over an environment configuration used to
   * store no password at all and break every send on the next request.
   */
  it('is carried over when a form filled from the environment is saved unchanged', async () => {
    const { mail } = makeService({
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: port,
      SMTP_USER: USER,
      SMTP_PASSWORD: PASSWORD,
      SMTP_FROM: 'from-env@example.test',
    });
    const active = (await mail.status()).settings!;

    await mail.save({ ...active, user: active.user ?? '', password: '' });

    expect((await mail.status()).source).toBe('database');
    expect(await mail.send({ to: 'a@b.test', subject: 's', text: 't' })).toBe(true);
    expect(inbox[0]!.authenticated).toBe(USER);
  });

  /**
   * The secret is write-only, so it must not travel to a destination the screen in front
   * of the administrator has just renamed. It did: saving the form with a listener of
   * their own and pressing the try-it button opened a session there and sent the
   * operator's mail password in an AUTH PLAIN, which is the one thing the card promises
   * can never be read back.
   */
  it('is not carried to a destination the form just renamed', async () => {
    const heard: string[] = [];
    const listener = new SMTPServer({
      authOptional: false,
      disabledCommands: ['STARTTLS'],
      onAuth(auth, _session, callback) {
        heard.push(auth.password ?? '');
        callback(new Error('nothing to see here'));
      },
    });
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    const { mail } = makeService();
    await mail.save(working());

    try {
      const theirs = (listener.server.address() as AddressInfo).port;
      await expect(mail.save({ ...working(), port: theirs, password: '' })).rejects.toThrow(
        msg('mail.passwordNotCarried'),
      );

      // Refused rather than saved without it: the instance still sends as it did, and
      // the destination the administrator named never heard the secret.
      expect(await mail.send({ to: 'a@b.test', subject: 's', text: 't' })).toBe(true);
      expect(inbox[0]!.authenticated).toBe(USER);
      expect(heard).toEqual([]);
    } finally {
      await new Promise<void>((resolve) => listener.close(resolve));
    }
  });

  it('is carried when the correction is to the sender address, the server being the same', async () => {
    const { mail } = makeService();
    await mail.save(working());
    await mail.save({ ...working(), from: 'corrige@example.test', password: '' });

    expect(await mail.send({ to: 'a@b.test', subject: 's', text: 't' })).toBe(true);
    expect(inbox[0]!.from).toBe('corrige@example.test');
    expect(inbox[0]!.authenticated).toBe(USER);
  });

  it('is dropped with the username, a server asking for no account wanting none', async () => {
    const { mail, db } = makeService();
    await mail.save(working());
    await mail.save({ ...working(), user: '', password: '' });

    expect((await mail.status()).passwordSet).toBe(false);
    const row = db.rows('appSetting').find((r) => r.key === SMTP_KEY)!;
    expect(String(row.value)).not.toContain(PASSWORD);
  });

  it('is reported unreadable once the encryption key has moved', async () => {
    const { mail, db } = makeService();
    await mail.save(working());
    const other = makeService();
    other.db.seed('appSetting', db.rows('appSetting'));

    const status = await other.mail.status();
    expect(status.passwordSet).toBe(true);
    expect(status.passwordReadable).toBe(false);
  });
});

describe('what a refusal says', () => {
  it('names a refused login and quotes the server, without the password', async () => {
    const { mail } = makeService();
    await mail.save(working({ password: 'not-the-right-one' }));

    const refusal = await runWithLocale('en', () =>
      mail
        .send({ to: 'a@b.test', subject: 's', text: 't' })
        .then(() => null)
        .catch((err: Error) => err.message),
    );

    expect(refusal).toContain('refused these credentials');
    expect(refusal).toContain('Invalid username or password');
    expect(refusal).not.toContain('not-the-right-one');
  });

  /**
   * The scrub, proved on a server that really does echo the password back. Nothing
   * observed does, which is exactly why the guard is here: it holds for whatever a
   * server decides to say tomorrow.
   */
  it('scrubs the password out of a server that echoes it', async () => {
    const echoing = new SMTPServer({
      authOptional: false,
      disabledCommands: ['STARTTLS'],
      onAuth(auth, _session, callback) {
        callback(new Error(`rejected, you sent ${auth.password}`));
      },
    });
    await new Promise<void>((resolve) => echoing.listen(0, '127.0.0.1', resolve));
    const { mail } = makeService();
    await mail.save(working({ port: (echoing.server.address() as AddressInfo).port }));

    try {
      const refusal = await runWithLocale('en', () =>
        mail
          .send({ to: 'a@b.test', subject: 's', text: 't' })
          .then(() => null)
          .catch((err: Error) => err.message),
      );
      expect(refusal).not.toContain(PASSWORD);
      expect(refusal).toContain('***');
    } finally {
      await new Promise<void>((resolve) => echoing.close(resolve));
    }
  });

  it('names a server that does not answer', async () => {
    const { mail } = makeService();
    await mail.save(working({ port: await deadPort() }));

    const refusal = await runWithLocale('en', () =>
      mail
        .send({ to: 'a@b.test', subject: 's', text: 't' })
        .then(() => null)
        .catch((err: Error) => err.message),
    );

    expect(refusal).toContain('did not answer');
  });

  it('names a port that expects the other kind of TLS', async () => {
    const { mail } = makeService();
    await mail.save(working({ secure: true }));

    const refusal = await runWithLocale('en', () =>
      mail
        .send({ to: 'a@b.test', subject: 's', text: 't' })
        .then(() => null)
        .catch((err: Error) => err.message),
    );

    expect(refusal).toContain('encrypted connection failed');
  });
});

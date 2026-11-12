import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import type { Locale } from '@badlen/shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  SecretCryptoService,
  secretContext,
  type EncryptedSecret,
} from '../crypto/secret-crypto.service';
import type { AppConfig } from '../config/configuration';
import { msg, msgWith } from '../common/errors';
import { emailHtml } from './layout';

/** The single AppSetting row holding whatever the administration screen saved. */
export const SMTP_KEY = 'smtp_config';

/** Where the active configuration was read from, and what the screen reports. */
type SmtpSource = 'environment' | 'database';

/** What an administrator types, minus the password, which is written and never read back. */
export interface SmtpFields {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  from: string;
}

export interface SmtpStatus {
  /** Null when this instance sends nothing, which is the default. */
  source: SmtpSource | null;
  settings: SmtpFields | null;
  passwordSet: boolean;
  /** Whether the stored password still opens under this instance's SECRET_ENCRYPTION_KEY. */
  passwordReadable: boolean;
  /** Whether SMTP_HOST is set, so the screen can offer to fall back to it. */
  environmentConfigured: boolean;
}

interface StoredSmtp extends SmtpFields {
  password: EncryptedSecret | null;
}

/**
 * The session a password opens, which is not the envelope it fills: `from` is left out
 * on purpose, so correcting a typo in the sender address asks for nothing to be retyped.
 */
type SmtpDestination = Pick<SmtpFields, 'host' | 'port' | 'secure' | 'user'>;

/** The configuration a send runs on: the fields plus the password in the clear. */
type ActiveSmtp = SmtpFields & { password: string | null; source: SmtpSource };

export interface MailMessage {
  to: string;
  subject: string;
  /** Always set: a client that blocks HTML still has to be able to read the message. */
  text: string;
  html?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

/**
 * The one way out of this application: a forgotten password, a new address, and the relay
 * that sends the letter to the reader's relative.
 *
 * Two places configure it and the stored one wins, which is the precedence
 * REGISTRATION_ENABLED already follows: the environment proposes a
 * value at boot, the administration screen overrides it without a restart. The screen
 * names the source of what is active, because the opposite precedence would let an
 * administrator save a host and watch a variable silently undo it.
 *
 * The password is held the way a Credential is held, encrypted by SecretCryptoService,
 * and leaves this file only as the `pass` handed to the transport. `status()` never
 * carries it, no log line carries it, and `refusalText` scrubs it out of a server's refusal
 * before that refusal is shown.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async status(): Promise<SmtpStatus> {
    const env = this.fromEnvironment();
    const row = await this.stored();
    if (!row) {
      return {
        source: env ? 'environment' : null,
        settings: env ? fieldsOf(env) : null,
        passwordSet: Boolean(env?.password),
        passwordReadable: true,
        environmentConfigured: env !== null,
      };
    }
    return {
      source: 'database',
      settings: fieldsOf(row),
      passwordSet: row.password !== null,
      passwordReadable: row.password === null || this.opens(row.password),
      environmentConfigured: env !== null,
    };
  }

  /**
   * Saves what the screen sent. An empty password keeps the active one, so an
   * administrator can correct a port without retyping a secret they cannot read back;
   * clearing the user name drops it, a server asking for no account wanting no password.
   */
  async save(
    input: Omit<SmtpFields, 'user'> & { user?: string | null; password?: string },
  ): Promise<void> {
    const user = input.user?.trim() || null;
    const typed = input.password?.trim();
    const to: SmtpDestination = {
      host: input.host.trim(),
      port: input.port,
      secure: input.secure,
      user,
    };
    const password = !user
      ? null
      : typed
        ? this.secrets.encrypt(typed, secretContext.smtpPassword)
        : await this.carriedPassword(to);
    const value = JSON.stringify({
      ...to,
      from: input.from.trim(),
      password,
    } satisfies StoredSmtp);
    await this.prisma.appSetting.upsert({
      where: { key: SMTP_KEY },
      create: { key: SMTP_KEY, value },
      update: { value },
    });
  }

  /** Forgets the saved configuration, so the environment speaks again. */
  async clear(): Promise<void> {
    await this.prisma.appSetting.deleteMany({ where: { key: SMTP_KEY } });
  }

  /**
   * Sends one message, and answers false when this instance has no mail server at all.
   * A configured server that refuses throws instead, carrying its own words.
   */
  async send(message: MailMessage): Promise<boolean> {
    const active = await this.active();
    if (!active) return false;
    const transport = createTransport({
      host: active.host,
      port: active.port,
      secure: active.secure,
      requireTLS: this.config.get('SMTP_REQUIRE_TLS', { infer: true }),
      auth: active.user ? { user: active.user, pass: active.password ?? '' } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    try {
      await transport.sendMail({
        from: active.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments: message.attachments,
      });
      return true;
    } catch (err) {
      throw new ServiceUnavailableException(refusalText(err, active.password));
    } finally {
      transport.close();
    }
  }

  /** The password reset link, in the reader's language. */
  resetMessage(to: string, url: string, locale: Locale): MailMessage {
    return this.linkMessage('reset', to, url, locale);
  }

  /** The link that proves a new address reaches its owner, in the reader's language. */
  emailChangeMessage(to: string, url: string, locale: Locale): MailMessage {
    return this.linkMessage('email', to, url, locale);
  }

  private linkMessage(kind: 'reset' | 'email', to: string, url: string, locale: Locale) {
    const subject = msg(`mail.${kind}Subject` as const, locale);
    const before = msg(`mail.${kind}BodyBefore` as const, locale);
    const after = msg(`mail.${kind}BodyAfter` as const, locale);
    const instance = this.instanceLine(locale);
    return {
      to,
      subject,
      text: [`${before}\n\n${url}\n\n${after}`, instance].filter(Boolean).join('\n\n'),
      html: emailHtml(locale, subject, {
        paragraphs: [before],
        action: {
          label: msg(`mail.${kind}Button` as const, locale),
          url,
          caption: msg('mail.resetFallback', locale),
        },
        footer: after,
        instance,
      }),
    };
  }

  /** The message the administration screen's try-it button sends. */
  /** A message in the house shell, for a caller that has its own sentences. */
  compose(
    to: string,
    locale: Locale,
    subject: string,
    paragraphs: string[],
    action?: { label: string; url: string },
  ): MailMessage {
    const instance = this.instanceLine(locale);
    return {
      to,
      subject,
      text: [...paragraphs, action?.url, instance].filter(Boolean).join('\n\n'),
      html: emailHtml(locale, subject, {
        paragraphs,
        action: action && { ...action, caption: msg('mail.resetFallback', locale) },
        instance,
      }),
    };
  }

  testMessage(to: string, locale: Locale): MailMessage {
    const subject = msg('mail.testSubject', locale);
    const body = msg('mail.testBody', locale);
    const instance = this.instanceLine(locale);
    return {
      to,
      subject,
      text: [body, instance].filter(Boolean).join('\n\n'),
      html: emailHtml(locale, subject, { paragraphs: [body], instance }),
    };
  }

  /**
   * Which instance a message came from, for a reader who runs more than one.
   *
   * It reads the origin the reset link itself is built on, so the footer and the link
   * can never name two different instances, and says nothing at all when that origin
   * parses to no host.
   */
  private instanceLine(locale: Locale): string | undefined {
    const host = URL.parse(this.config.get('WEB_ORIGIN', { infer: true }))?.host;
    return host ? msgWith('mail.instance', host, locale) : undefined;
  }

  private async active(): Promise<ActiveSmtp | null> {
    const row = await this.stored();
    if (row) {
      return {
        ...fieldsOf(row),
        password: row.password && this.open(row.password),
        source: 'database',
      };
    }
    const env = this.fromEnvironment();
    return env ? { ...fieldsOf(env), password: env.password, source: 'environment' } : null;
  }

  /**
   * The password the form in front of the administrator was filled against, which is
   * the environment's when nothing is saved yet. Saving a form nobody retyped has to
   * leave the instance sending exactly as it was sending a moment earlier, and the
   * screen offers no way to read the secret back and put it in again.
   *
   * It is carried to that destination and to no other. A secret this screen promises
   * never to read back was otherwise handed to whatever host the same screen named
   * next: save the form with another host, press the try-it button, and the instance
   * opened a session there and sent the operator's mail password in an AUTH PLAIN.
   */
  private async carriedPassword(to: SmtpDestination): Promise<EncryptedSecret | null> {
    const from = (await this.stored()) ?? this.fromEnvironment();
    if (!from?.password) return null;
    if (!sameDestination(from, to)) {
      throw new BadRequestException(msg('mail.passwordNotCarried'));
    }
    return typeof from.password === 'string'
      ? this.secrets.encrypt(from.password, secretContext.smtpPassword)
      : from.password;
  }

  private async stored(): Promise<StoredSmtp | null> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: SMTP_KEY } });
    return row ? (JSON.parse(row.value) as StoredSmtp) : null;
  }

  private fromEnvironment(): (SmtpFields & { password: string | null }) | null {
    const host = this.config.get('SMTP_HOST', { infer: true })?.trim();
    if (!host) return null;
    const user = this.config.get('SMTP_USER', { infer: true })?.trim() || null;
    const from = this.config.get('SMTP_FROM', { infer: true })?.trim() || user;
    // validateEnv refuses a boot where neither is set, so this only guards the type.
    if (!from) return null;
    return {
      host,
      port: this.config.get('SMTP_PORT', { infer: true }),
      secure: this.config.get('SMTP_SECURE', { infer: true }),
      user,
      from,
      password: this.config.get('SMTP_PASSWORD', { infer: true })?.trim() || null,
    };
  }

  private opens(secret: EncryptedSecret): boolean {
    try {
      this.secrets.decrypt(secret, secretContext.smtpPassword);
      return true;
    } catch {
      return false;
    }
  }

  private open(secret: EncryptedSecret): string {
    try {
      return this.secrets.decrypt(secret, secretContext.smtpPassword);
    } catch {
      this.logger.error('Stored SMTP password does not open under this SECRET_ENCRYPTION_KEY');
      throw new ServiceUnavailableException(msg('mail.passwordUnreadable'));
    }
  }
}

function fieldsOf(row: SmtpFields): SmtpFields {
  return { host: row.host, port: row.port, secure: row.secure, user: row.user, from: row.from };
}

function sameDestination(a: SmtpDestination, b: SmtpDestination): boolean {
  return a.host === b.host && a.port === b.port && a.secure === b.secure && a.user === b.user;
}

/**
 * What went wrong, as an operator who typed the wrong port has to read it: a sentence
 * naming the kind of failure, then the server's own refusal verbatim, which is the half
 * that says 535 or 550 and which no translation of ours should stand in for.
 *
 * The password is scrubbed out of that verbatim half. Nothing observed puts it there,
 * and that is exactly why the guard is cheap: it costs one split and it holds whatever a
 * server decides to echo back tomorrow.
 */
function refusalText(err: unknown, password: string | null): string {
  const e = err as { code?: string; response?: string; message?: string };
  const detail = (e.response ?? e.message ?? '').trim();
  // The socket's own code and not nodemailer's: a refused connection and a TLS
  // mismatch both arrive as ESOCKET, and they send an operator to opposite lines of
  // the form. The one that got here first wrote "check your encryption" over a
  // server that was simply not listening.
  const unreachable =
    /\b(ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|EAI_AGAIN)\b/.test(
      `${e.code ?? ''} ${detail}`,
    );
  const headline = unreachable
    ? msg('mail.unreachable')
    : e.code === 'EAUTH'
      ? msg('mail.authRefused')
      : e.code === 'ESOCKET'
        ? msg('mail.tlsRefused')
        : msg('mail.sendFailed');
  const safe = password ? detail.split(password).join('***') : detail;
  return safe ? `${headline} ${safe}` : headline;
}

import {
  BadRequestException,
  GoneException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import * as argon2 from 'argon2';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { BCP47, type Locale } from '@badlen/shared';
import { all } from '@prisma/orm-postgres/orm-client';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../prisma/contract';
import { DB, type Db, type Queryable } from '../prisma/db';
import { MailService, type MailMessage } from '../mail/mail.service';
import { DataIoService } from '../data-io/data-io.service';
import {
  SecretCryptoService,
  secretContext,
  type EncryptedSecret,
} from '../crypto/secret-crypto.service';
import {
  AuthService,
  hashToken,
  readerCanOpen,
  type SecondFactorProof,
} from '../auth/auth.service';
import type { AppConfig } from '../config/configuration';
import { msg, msgWith } from '../common/errors';
import { storedLocale } from '../common/request-locale';
import { failureLine } from '../common/unexpected-failure.filter';
import { HandOverService, holderName } from './hand-over.service';
import { lockCredentials, passwordStillHeld } from '../auth/credential-lock';
import { SENT, journal, recordLifeSign, underRelayLock } from './life-sign';

// What each stage waits, in days after the one before: with the default silence of 90,
// reminders on day 90, 93 and 97, the last notice on day 104, the letter on day 111, and its
// online copy for 90 days more.
const ONLINE_DAYS = 90;
const waits = (r: { silenceDays: number }) => [r.silenceDays, 3, 4, 7, 7, ONLINE_DAYS];
const CLOSED = 6;
// The banner asks in the app a week before the first message does.
const BANNER_DAYS = 7;
const DAY = 86_400_000;
const LETTER_NOTICE_GAP_MS = 3_600_000;
const TRIES_PER_DAY = 5;
const TRIALS_PER_DAY = 3;
const INVITES_PER_DAY = 3;
// The sealed file is base64 again in the message, and most mailboxes stop near 25 MB.
const EXPORT_MAX_BYTES = 10 * 1024 * 1024;
const EXPORT_FILENAME = 'badlen-export.chiffre.json';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

type RelayRow = Scalars<Models.public_Relay>;
type UserRow = Scalars<Models.public_User>;

const after = (from: Date, days: number) => new Date(from.getTime() + days * DAY);
const spell = (d: Date, locale: Locale) =>
  new Intl.DateTimeFormat(BCP47[locale], { day: 'numeric', month: 'long', year: 'numeric' }).format(
    d,
  );
/** When the letter leaves, if nothing comes, seen from a stage before it. */
const sendOn = (r: { stage: number; stageAt: Date; silenceDays: number }) =>
  after(
    r.stageAt,
    waits(r)
      .slice(r.stage, SENT)
      .reduce((a, b) => a + b, 0),
  );
// The address too: a relay redirected under the same name must not read like the owner's own.
const named = (r: { relativeName: string; relativeEmail: string }) =>
  `${r.relativeName} (${r.relativeEmail})`;
const token = () => randomBytes(32).toString('base64url');
const plainCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Twenty characters no one misreads, about 99 bits, in five groups of four. */
function newOpeningCode(): string {
  const chars = Array.from({ length: 20 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]);
  return chars.join('').replace(/(.{4})(?!$)/g, '$1-');
}

@Injectable()
export class RelayService implements OnModuleInit {
  private readonly logger = new Logger(RelayService.name);
  /** By reader: when the last letter notice left, and the one held back for the end of its hour. */
  private readonly letterNotices = new Map<string, { at: number; held?: NodeJS.Timeout }>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
    private readonly secrets: SecretCryptoService,
    private readonly auth: AuthService,
    private readonly handOver: HandOverService,
    private readonly dataIo: DataIoService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  // At boot too: a machine switched off at night would otherwise never take a step.
  onModuleInit(): void {
    void this.runSafely();
  }

  @Cron(CronExpression.EVERY_DAY_AT_5AM)
  async handleCron(): Promise<void> {
    await this.runSafely();
  }

  private get origin(): string {
    return this.config.get('WEB_ORIGIN', { infer: true });
  }

  async status(userId: string) {
    const [relay, events, mail] = await Promise.all([
      this.db.orm.public.Relay.where({ userId }).first(),
      this.db.orm.public.RelayEvent.where({ userId })
        .orderBy((e) => e.at.desc())
        .limit(20)
        .select('at', 'kind', 'detail')
        .all(),
      this.mail.status(),
    ]);
    const now = Date.now();
    // The nightly read skips an unconfirmed relay, so it has no date to promise.
    const phase = !relay
      ? null
      : relay.stage >= CLOSED
        ? 'closed'
        : relay.stage >= SENT
          ? 'sent'
          : relay.heldAt
            ? 'held'
            : relay.confirmedAt
              ? 'armed'
              : 'waiting';
    return {
      available: { mail: mail.source !== null, link: readerCanOpen(this.origin) },
      relay: relay && {
        relativeName: relay.relativeName,
        relativeEmail: relay.relativeEmail,
        confirmedAt: relay.confirmedAt,
        withCode: relay.code !== null,
        withExport: relay.withExport,
        silenceDays: relay.silenceDays,
        codeReadable: relay.code === null || this.opens(relay.code, userId),
        stage: relay.stage,
        phase,
        lastAliveAt: relay.lastAliveAt,
        checkedAt: relay.checkedAt,
        sendOn: phase === 'armed' ? sendOn(relay) : null,
        onlineUntil: relay.stage === SENT ? after(relay.stageAt, ONLINE_DAYS) : null,
        askAlive:
          relay.confirmedAt !== null &&
          relay.stage < SENT &&
          (relay.stage > 0 ||
            now >= after(relay.stageAt, relay.silenceDays - BANNER_DAYS).getTime()),
      },
      events,
    };
  }

  /**
   * Names the relative, and draws an opening code when a new one is needed: a new relative,
   * or none yet. The same relative keeps the code already on their paper.
   */
  async setUp(
    userId: string,
    dto: {
      relativeName: string;
      relativeEmail: string;
      useCode: boolean;
      withExport: boolean;
      silenceDays: number;
      password: string;
    },
    proof: SecondFactorProof,
  ): Promise<{ code: string | null }> {
    const user = await this.provedBy(userId, dto.password, proof);
    const email = dto.relativeEmail.trim().toLowerCase();
    if (email === user.email) throw new BadRequestException(msg('relay.ownEmail'));
    if (dto.withExport && !dto.useCode) throw new BadRequestException(msg('relay.exportNeedsCode'));
    if ((await this.mail.status()).source === null)
      throw new BadRequestException(msg('relay.noMail'));
    if (!readerCanOpen(this.origin)) throw new BadRequestException(msg('relay.localOnly'));

    const prior = await this.db.orm.public.Relay.where({ userId }).first();
    const same = prior?.relativeEmail === email;
    const invite = same ? null : token();
    const kept = same && prior?.code && this.opens(prior.code, userId) ? prior.code : null;
    const code = dto.useCode && !kept ? newOpeningCode() : null;
    const now = new Date();
    // Proved like a sign of life, so the count starts again from now: a shorter silence chosen
    // mid-reminders still lands at least 81 days out, never before a date a reminder announced.
    const fields = {
      relativeName: dto.relativeName.trim(),
      relativeEmail: email,
      code: dto.useCode ? (kept ?? this.seal(code!, userId)) : null,
      withExport: dto.withExport,
      silenceDays: dto.silenceDays,
      stage: 0,
      stageAt: now,
      lastAliveAt: now,
      aliveTokenHash: null,
      dossierTokenHash: null,
      heldAt: null,
      ...(invite && { confirmedAt: null, inviteTokenHash: hashToken(invite) }),
    };
    await underRelayLock(this.db, userId, async (tx) => {
      // After the relay lock, which a remedy never takes while it holds this one. The password
      // was proved before the lock: a change since has held the relay, and this write would
      // clear that hold.
      await lockCredentials(tx, userId);
      if (!(await passwordStillHeld(tx, userId, user.passwordHash))) {
        throw new UnauthorizedException(msg('auth.wrongPassword'));
      }
      if (invite) {
        const armed = await countToday(tx, userId, 'armed');
        if (armed >= INVITES_PER_DAY)
          throw new HttpException(msg('relay.inviteLocked'), HttpStatus.TOO_MANY_REQUESTS);
      }
      await tx.orm.public.Relay.upsert({
        create: { userId, inviteTokenHash: hashToken(invite ?? token()), ...fields },
        update: fields,
        conflictOn: ['userId'],
      });
      await journal(tx, userId, 'armed', email);
    });
    if (prior && prior.silenceDays !== dto.silenceDays)
      await journal(this.db, userId, 'silence', String(dto.silenceDays));

    const locale = storedLocale(user);
    const holder = holderName(user);
    if (invite)
      await this.sendOrFail(
        this.mail.compose(
          email,
          locale,
          msg('relay.inviteSubject', locale),
          [
            msgWith('relay.inviteBody', holder, locale),
            ...(code ? [msgWith('relay.inviteCode', holder, locale)] : []),
          ],
          {
            label: msg('relay.inviteButton', locale),
            url: `${this.origin}/proche/confirmer?jeton=${invite}`,
          },
        ),
      );
    await this.tell(user, msg('relay.changedSubject', locale), [
      msgWith('relay.armedBody', named(fields), locale),
    ]);
    return { code };
  }

  /**
   * The opening code again, for its paper, or a new one that voids the old. Never after the
   * letter has left: it is sealed under the code the relative already holds.
   */
  async openingCode(
    userId: string,
    dto: { password: string; renew: boolean },
    proof: SecondFactorProof,
  ): Promise<{ code: string }> {
    const user = await this.provedBy(userId, dto.password, proof);
    const relay = await this.db.orm.public.Relay.where({ userId }).first();
    if (!relay?.code) throw new NotFoundException(msg('relay.noCode'));
    if (!dto.renew) {
      if (!this.opens(relay.code, userId))
        throw new BadRequestException(msg('relay.codeUnreadable'));
      await journal(this.db, userId, 'code_printed');
      return { code: this.open(relay.code, userId) };
    }
    if (relay.stage >= SENT) throw new BadRequestException(msg('relay.codeAlreadySent'));
    const code = newOpeningCode();
    const renewed = await this.db.orm.public.Relay.where({ id: relay.id }).updateAndCount({
      code: this.seal(code, userId),
    });
    // Stopped by another request since it was read.
    if (!renewed) throw new NotFoundException(msg('relay.noCode'));
    await journal(this.db, userId, 'code_renewed');
    await this.tell(user, msg('relay.changedSubject', storedLocale(user)), [
      msgWith('relay.renewedBody', relay.relativeName, storedLocale(user)),
    ]);
    return { code };
  }

  /**
   * What the relative would receive, sent to the reader alone and marked as a trial. The
   * relay's stage and dates are left as they are, and its link opens nothing.
   */
  async trial(userId: string, password: string, proof: SecondFactorProof): Promise<void> {
    const user = await this.provedBy(userId, password, proof);
    const relay = await this.db.orm.public.Relay.where({ userId }).first();
    if (!relay) throw new NotFoundException(msg('relay.notFound'));
    // Booked under the lock before the costly export and send, so a burst cannot all read the
    // same count; a send that fails gives the slot back.
    const slot = await underRelayLock(this.db, userId, async (tx) => {
      if ((await countToday(tx, userId, 'trial_sent')) >= TRIALS_PER_DAY)
        throw new HttpException(msg('relay.trialLocked'), HttpStatus.TOO_MANY_REQUESTS);
      return tx.orm.public.RelayEvent.create({
        userId,
        kind: 'trial_sent',
        detail: null,
        at: new Date(),
      });
    });
    try {
      await this.sendOrFail(await this.dossierMail(relay, user, token(), true));
    } catch (err) {
      await this.db.orm.public.RelayEvent.where({ id: slot.id }).deleteAll();
      throw err;
    }
  }

  async stop(userId: string, password: string, proof: SecondFactorProof): Promise<void> {
    const user = await this.provedBy(userId, password, proof);
    const count = await this.db.orm.public.Relay.where({ userId }).deleteAndCount();
    if (!count) throw new NotFoundException(msg('relay.notFound'));
    await journal(this.db, userId, 'stopped');
    await this.tell(user, msg('relay.changedSubject', storedLocale(user)), [
      msg('relay.stoppedBody', storedLocale(user)),
    ]);
  }

  async alive(userId: string): Promise<void> {
    await recordLifeSign(this.db, userId, 'button');
  }

  async aliveByLink(link: string): Promise<void> {
    const relay = await this.db.orm.public.Relay.where({ aliveTokenHash: hashToken(link) })
      .where((r) => r.stage.lt(SENT))
      .first();
    if (!relay) throw new GoneException(msg('relay.linkInvalid'));
    await recordLifeSign(this.db, relay.userId, 'link');
  }

  async confirm(link: string): Promise<void> {
    const relay = await this.byInvite(link);
    // Once confirmed, the invitation is only good for declining.
    if (relay.confirmedAt) throw new GoneException(msg('relay.inviteSpent'));
    // Bound to the invitation read, which a set-up pointing the relay elsewhere replaces.
    const confirmed = await this.db.orm.public.Relay.where({
      id: relay.id,
      inviteTokenHash: relay.inviteTokenHash,
      confirmedAt: null,
    }).updateAndCount({
      confirmedAt: new Date(),
    });
    // Declined or stopped since the link was read.
    if (!confirmed) throw new GoneException(msg('relay.linkInvalid'));
    await journal(this.db, relay.userId, 'confirmed', relay.relativeEmail);
  }

  async decline(link: string): Promise<void> {
    const relay = await this.byInvite(link);
    // Once the letter has left, the role was held: declining would only close the relative's copy.
    const count = await this.db.orm.public.Relay.where({
      id: relay.id,
      inviteTokenHash: relay.inviteTokenHash,
    })
      .where((r) => r.stage.lt(SENT))
      .deleteAndCount();
    if (count === 0) throw new GoneException(msg('relay.linkInvalid'));
    await journal(this.db, relay.userId, 'declined', relay.relativeEmail);
    const user = await this.auth.requireUser(relay.userId);
    await this.tell(user, msg('relay.changedSubject', storedLocale(user)), [
      msgWith('relay.declinedBody', relay.relativeName, storedLocale(user)),
    ]);
  }

  /** What the relative's page shows before the code is typed. */
  async dossier(link: string) {
    const relay = await this.byDossier(link);
    const user = await this.auth.requireUser(relay.userId);
    return {
      holder: holderName(user),
      until: after(relay.stageAt, ONLINE_DAYS),
      needsCode: relay.code !== null,
    };
  }

  /** The letter itself, once the code is right; five wrong ones close the page for a day. */
  async dossierLetter(link: string, typed?: string): Promise<Buffer> {
    const relay = await this.byDossier(link);
    const user = await this.auth.requireUser(relay.userId);
    const locale = storedLocale(user);
    const stored = relay.code;
    if (stored !== null) {
      const failures = await underRelayLock(this.db, relay.userId, async (tx) => {
        const before = await countToday(tx, relay.userId, 'code_failed');
        if (before >= TRIES_PER_DAY)
          throw new HttpException(msg('relay.locked'), HttpStatus.TOO_MANY_REQUESTS);
        if (sameCode(this.open(stored, relay.userId), typed ?? '')) return null;
        await journal(tx, relay.userId, 'code_failed');
        return before + 1;
      });
      if (failures !== null) {
        if (failures === TRIES_PER_DAY)
          await this.tell(user, msg('relay.viewedSubject', locale), [
            msg('relay.lockedBody', locale),
          ]);
        throw new UnauthorizedException(msg('relay.codeWrong'));
      }
    }
    await journal(this.db, relay.userId, 'viewed');
    await this.tell(user, msg('relay.viewedSubject', locale), [
      msgWith('relay.viewedBody', relay.relativeName, locale),
    ]);
    return this.handOver.letter(relay.userId, locale);
  }

  async runSafely(): Promise<void> {
    try {
      await this.run();
    } catch (err) {
      this.logger.warn(`Relay run failed: ${failureLine(err)}`);
    }
  }

  /**
   * One step per relay per run, each due a set number of days after the one before it
   * actually happened: an instance that was off for three weeks takes the next step and
   * gives it its delay, rather than every missed step in one night.
   */
  async run(now: Date = new Date()): Promise<void> {
    const relays = await this.db.orm.public.Relay.where({ heldAt: null })
      .where((r) => r.confirmedAt.isNotNull())
      .where((r) => r.stage.lt(CLOSED))
      .all();
    for (const relay of relays) {
      if (now < after(relay.stageAt, waits(relay)[relay.stage]!)) continue;
      try {
        await this.step(relay, now);
      } catch (err) {
        this.logger.warn(`Relay step for ${relay.userId} failed: ${failureLine(err)}`);
      }
    }
    await this.db.orm.public.Relay.where(all()).updateAndCount({ checkedAt: now });
  }

  private async step(relay: RelayRow, now: Date): Promise<void> {
    const next = relay.stage + 1;
    const link = token();
    // Claimed before anything is sent, so two processes never send the same step twice. Not
    // held: a hold that landed after this run read its list still stops the step.
    const count = await this.db.orm.public.Relay.where({
      id: relay.id,
      heldAt: null,
      stage: relay.stage,
      stageAt: relay.stageAt,
    }).updateAndCount({
      stage: next,
      stageAt: now,
      ...(next < SENT && { aliveTokenHash: hashToken(link) }),
      ...(next === SENT && { aliveTokenHash: null, dossierTokenHash: hashToken(link) }),
      ...(next === CLOSED && { dossierTokenHash: null }),
    });
    if (!count) return;
    try {
      await this.sendStep({ ...relay, stage: next, stageAt: now }, link);
    } catch (err) {
      // Put back, so tomorrow's run tries the same step again.
      const claimed = { id: relay.id, stage: next, stageAt: now };
      const putBack = await this.db.orm.public.Relay.where({
        ...claimed,
        ...(next === SENT ? { lastAliveAt: relay.lastAliveAt } : {}),
      }).updateAndCount({
        stage: relay.stage,
        stageAt: relay.stageAt,
        aliveTokenHash: relay.aliveTokenHash,
        dossierTokenHash: relay.dossierTokenHash,
      });
      // The reader showed a sign of life while the letter that never left was being sent.
      if (!putBack && next === SENT) {
        await this.db.orm.public.Relay.where(claimed).updateAndCount({
          stage: 0,
          stageAt: new Date(),
          aliveTokenHash: null,
          dossierTokenHash: null,
        });
      }
      await journal(this.db, relay.userId, 'send_failed', String(next));
      throw err;
    }
    const kind = next < 4 ? 'reminder' : (['last_notice', 'sent', 'closed'] as const)[next - 4];
    await journal(this.db, relay.userId, kind!, next < 4 ? String(next) : undefined);
  }

  private async sendStep(relay: RelayRow, link: string): Promise<void> {
    if (relay.stage === CLOSED) return;
    const user = await this.auth.requireUser(relay.userId);
    const locale = storedLocale(user);
    const day = (d: Date) => spell(d, locale);

    if (relay.stage < SENT) {
      const alive = {
        label: msg('relay.aliveButton', locale),
        url: `${this.origin}/signe-de-vie?jeton=${link}`,
      };
      const last = relay.stage === 4;
      await this.sendOrFail(
        this.mail.compose(
          user.email,
          locale,
          last
            ? msgWith('relay.lastSubject', relay.relativeName, locale)
            : msg('relay.remindSubject', locale),
          [
            last
              ? msgWith('relay.lastBody', [named(relay), day(sendOn(relay))], locale)
              : msgWith(
                  'relay.remindBody',
                  [day(relay.lastAliveAt), named(relay), day(sendOn(relay))],
                  locale,
                ),
          ],
          alive,
        ),
      );
      return;
    }

    await this.sendOrFail(await this.dossierMail(relay, user, link, false));
    const until = day(after(relay.stageAt, ONLINE_DAYS));
    await this.tell(user, msgWith('relay.openedSubject', relay.relativeName, locale), [
      msgWith('relay.openedBody', [named(relay), until], locale),
    ]);
  }

  /**
   * The relative's message: the letter as a PDF and, when the reader asked, the full export,
   * both sealed under the opening code. A trial goes to the reader and says so.
   */
  private async dossierMail(
    relay: RelayRow,
    user: UserRow,
    link: string,
    trial: boolean,
  ): Promise<MailMessage> {
    const locale = storedLocale(user);
    const holder = holderName(user);
    const code = relay.code === null ? undefined : this.open(relay.code, relay.userId);
    const until = spell(after(trial ? new Date() : relay.stageAt, ONLINE_DAYS), locale);
    const attachments: NonNullable<MailMessage['attachments']> = [
      {
        filename: msg('letter.filename', locale),
        content: await this.handOver.letter(relay.userId, locale, code),
        contentType: 'application/pdf',
      },
    ];
    let exportSays: string[] = [];
    if (relay.withExport && code) {
      const file = Buffer.from(
        JSON.stringify(await this.dataIo.exportFile(relay.userId, 'full', code)),
      );
      exportSays = [
        msg(
          file.length > EXPORT_MAX_BYTES ? 'relay.exportTooLarge' : 'relay.dossierExport',
          locale,
        ),
      ];
      if (file.length <= EXPORT_MAX_BYTES)
        attachments.push({
          filename: EXPORT_FILENAME,
          content: file,
          contentType: 'application/json',
        });
    }
    const subject = msgWith('relay.dossierSubject', holder, locale);
    return {
      ...this.mail.compose(
        trial ? user.email : relay.relativeEmail,
        locale,
        trial ? msgWith('relay.trialSubject', subject, locale) : subject,
        [
          ...(trial ? [msgWith('relay.trialBody', relay.relativeName, locale)] : []),
          msgWith('relay.dossierBody', [holder, until], locale),
          ...(code ? [msgWith('relay.dossierCode', holder, locale)] : []),
          ...exportSays,
          msg('relay.dossierNot', locale),
        ],
        {
          label: msg('relay.dossierButton', locale),
          url: `${this.origin}/proche/dossier?jeton=${link}`,
        },
      ),
      attachments,
    };
  }

  private async provedBy(userId: string, password: string, proof: SecondFactorProof) {
    const user = await this.auth.requireUser(userId);
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) throw new UnauthorizedException(msg('auth.wrongPassword'));
    await this.auth.requireSecondFactor(user, proof);
    return user;
  }

  private async byInvite(link: string) {
    const relay = await this.db.orm.public.Relay.where({
      inviteTokenHash: hashToken(link),
    }).first();
    if (!relay) throw new GoneException(msg('relay.linkInvalid'));
    return relay;
  }

  private async byDossier(link: string) {
    const relay = await this.db.orm.public.Relay.where({
      dossierTokenHash: hashToken(link),
      stage: SENT,
    }).first();
    if (!relay) throw new GoneException(msg('relay.linkInvalid'));
    return relay;
  }

  private async sendOrFail(message: MailMessage): Promise<void> {
    if (!(await this.mail.send(message))) throw new BadRequestException(msg('relay.noMail'));
  }

  /**
   * Said of every save, since the letter is edited with the session alone, but once an hour
   * at most: the saves within an hour of a notice share one more, sent when that hour ends.
   */
  async letterChanged(userId: string): Promise<void> {
    const last = this.letterNotices.get(userId);
    const wait = last ? last.at + LETTER_NOTICE_GAP_MS - Date.now() : 0;
    if (last && wait > 0) {
      last.held ??= setTimeout(() => {
        this.letterNotice(userId).catch((err: unknown) =>
          this.logger.warn(`Held letter notice failed: ${failureLine(err)}`),
        );
      }, wait).unref();
      return;
    }
    await this.letterNotice(userId);
  }

  private async letterNotice(userId: string): Promise<void> {
    this.letterNotices.set(userId, { at: Date.now() });
    const user = await this.auth.requireUser(userId);
    const locale = storedLocale(user);
    await this.tell(user, msg('relay.letterSubject', locale), [msg('relay.letterBody', locale)]);
  }

  /** A word to the reader about their own relay: never worth failing what it reports. */
  private async tell(
    user: { email: string; preferences: unknown },
    subject: string,
    paragraphs: string[],
  ): Promise<void> {
    const locale = storedLocale(user);
    await this.mail
      .send(
        this.mail.compose(user.email, locale, subject, paragraphs, {
          label: msg('relay.openApp', locale),
          url: `${this.origin}/reglages/transmission`,
        }),
      )
      .catch((err: unknown) =>
        this.logger.warn(`Relay notice to the reader failed: ${failureLine(err)}`),
      );
  }

  private seal(code: string, userId: string): string {
    return JSON.stringify(this.secrets.encrypt(code, secretContext.relayCode(userId)));
  }

  private open(stored: string, userId: string): string {
    return this.secrets.decrypt(
      JSON.parse(stored) as EncryptedSecret,
      secretContext.relayCode(userId),
    );
  }

  private opens(stored: string, userId: string): boolean {
    try {
      this.open(stored, userId);
      return true;
    } catch {
      return false;
    }
  }
}

/** The events of `kind` in the day behind now: what a daily cap counts. */
async function countToday(db: Queryable, userId: string, kind: string): Promise<number> {
  const since = new Date(Date.now() - DAY);
  const { n } = await db.orm.public.RelayEvent.where({ userId, kind })
    .where((e) => e.at.gt(since))
    .aggregate((a) => ({ n: a.count() }));
  return n;
}

function sameCode(stored: string, typed: string): boolean {
  const a = Buffer.from(plainCode(stored));
  const b = Buffer.from(plainCode(typed));
  return a.length === b.length && timingSafeEqual(a, b);
}

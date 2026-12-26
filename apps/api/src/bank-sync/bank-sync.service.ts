import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { ModelAccessor, ModelCallbackTools } from '@prisma/orm-postgres/orm-client';
import { Decimal } from 'decimal.js';
import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  canonicalTransactionSchema,
  clip,
  TRANSACTION_LABEL_MAX_LENGTH,
  type CanonicalTransaction,
} from '@badlen/shared';
import type { AppConfig } from '../config/configuration';
import { toBig, toDecimal } from '../prisma/columns';
import type { Contract, Models } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { ImportService } from '../import/import.service';
import { msg, msgWith } from '../common/errors';
import { writableAccount } from '../common/writable-account';
import { toJson } from '../common/json';
import { utcToday, ymd } from '../common/date-utc';
import { SnapshotsService } from '../accounts/snapshots.service';
import { SettingsService, BANK_SYNC_KEY } from '../settings/settings.service';
import { bankSessionsOf, closeBankSessions } from './close-sessions';
import {
  EnableBankingClient,
  EnableBankingError,
  type EbSessionAccount,
  type EbTransaction,
  type Psu,
} from './enable-banking.client';

type Account = Scalars<Models.public_Account>;

const PROVIDER = 'enablebanking';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[\w-]{1,256}$/;
const HOUR = 3_600_000;
const DAY = 86_400_000;
// Four slots a day: without the reader present, the bank allows four reads of an account.
const READ_HOURS = [1, 7, 13, 19];

/** The scheduled slot after `now`, in the server's clock as the cron reads it. */
export function nextReadAfter(now: Date): Date {
  for (let day = 0; ; day++) {
    for (const h of READ_HOURS) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, h);
      if (at > now) return at;
    }
  }
}

/** The scheduled slots still ahead today, out of the four. */
export const readsLeftToday = (now: Date) =>
  READ_HOURS.filter((h) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h) > now)
    .length;

// One per authorisation started, keyed by the hash of the cookie that carries it.
const NONCE = 'bank_sync_nonce:';
const hash = (s: string) => createHash('sha256').update(s).digest('base64url');

/** A refusal the reader's key is the cause of, and the one failure the screens send to it. */
class KeyProblem extends BadRequestException {}

/** What a failure is logged as: its status, never a message that may quote a bank value. */
const statusOf = (err: unknown) =>
  err instanceof HttpException ? err.getStatus() : (err as Error).name;

interface Grant {
  sessionId: string;
  authorizedAt: string;
  validUntil?: string;
  /** The bank the reader chose, so a renewal goes straight back to it. */
  bank?: { name: string; country: string };
}

interface BankMeta extends Grant {
  provider: typeof PROVIDER;
  accountUid: string;
  /** The bank's own name for the account, which a renewed authorisation keeps. */
  identificationHash: string;
  /** The first day read, fixed by the first read. */
  from?: string;
  /** Pending until a read has started on `from`; past the authorisation's hour, only a renewal can. */
  history?: 'pending' | 'complete';
  /** When the last read ended; the next one resumes a week before it. */
  lastRead?: string;
  /** The bank's booked balance while it differs from Badlen's, and since when it has. */
  gap?: { bank: string; expected: string; since: string };
  /** The bank refused the session before its end. */
  reconnect?: boolean;
  /** How many operations the last successful read wrote. */
  imported?: number;
  /** The last read that failed for another reason, until a read succeeds. */
  failed?: { at: string; reason: 'busy' | 'key' | 'unavailable' };
}

interface Offer {
  uid: string;
  identification_hash: string;
  name: string | null;
}

/** A session that offered several accounts, kept on the target for the hour a choice can use it. */
interface Pending extends Grant {
  accounts: Offer[];
}

const pendingOf = (json: unknown) => {
  const p = (json as { provider?: string; pending?: Pending } | null)?.pending;
  return p && Date.now() - Date.parse(p.authorizedAt) <= HOUR ? p : null;
};

/** Where the return sends the browser, read by the account's page: `?banque=<outcome>`. */
type Outcome = 'reliee' | 'lecture-echouee' | 'refusee' | 'plusieurs' | 'aucun' | 'echec';

// Some banks fill `name` with the holder, which is the same on every account of a household.
function pickerLabel(b: EbSessionAccount) {
  const iban = b.account_id?.iban;
  const label = [b.details ?? b.product, iban && `•••• ${iban.slice(-4)}`]
    .filter(Boolean)
    .join(' ');
  return label || (b.name ?? null);
}

// The identifiers end up in a path of the provider's API, so only their exact shape passes.
function readMeta(json: unknown): BankMeta | null {
  const m = json as Partial<BankMeta> | null;
  return m?.provider === PROVIDER && UUID.test(m.sessionId ?? '') && UUID.test(m.accountUid ?? '')
    ? (m as BankMeta)
    : null;
}

/** A booked bank line as the statement import takes it. */
export function toCanonical(t: EbTransaction, fallbackCurrency: string): CanonicalTransaction {
  const amount = t.transaction_amount.amount.replace(/^-/, '');
  const currency = t.transaction_amount.currency;
  const label =
    t.remittance_information?.join(' ').trim() ||
    (t.credit_debit_indicator === 'DBIT' ? t.creditor?.name : t.debtor?.name)?.trim() ||
    t.bank_transaction_code?.description?.trim() ||
    '-';
  return {
    date: (t.booking_date ?? t.value_date ?? t.transaction_date)!,
    amount: t.credit_debit_indicator === 'DBIT' ? `-${amount}` : amount,
    currency: /^[A-Z]{3}$/.test(currency) && currency !== 'XXX' ? currency : fallbackCurrency,
    label: clip(label, TRANSACTION_LABEL_MAX_LENGTH),
  };
}

@Injectable()
export class BankSyncService {
  private readonly logger = new Logger(BankSyncService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly secrets: SecretCryptoService,
    private readonly imports: ImportService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly settings: SettingsService,
    private readonly snapshots: SnapshotsService,
  ) {}

  /** The operator's switch, then the administrator's. */
  async enabled() {
    return (
      this.config.get('BANK_SYNC_ENABLED', { infer: true }) &&
      this.settings.getBool(BANK_SYNC_KEY, true)
    );
  }

  /** What the screens draw: each account a bank reads or offers, and its consent's end. */
  async status(userId: string) {
    if (!(await this.enabled())) return { enabled: false, accounts: [] };
    const owned = await this.db.orm.public.Account.where({ userId }).all();
    return {
      enabled: true,
      accounts: owned.flatMap((a) => {
        const m = a.connectorMeta as Partial<BankMeta> | null;
        if (m?.provider !== PROVIDER) return [];
        const linked = readMeta(m) !== null;
        const pending = pendingOf(m);
        const gap = linked && m.gap;
        const reading = linked && !m.reconnect && !(Date.parse(m.validUntil ?? '') <= Date.now());
        return [
          {
            id: a.id,
            linked,
            bank: m.bank ?? pending?.bank ?? null,
            validUntil: (linked && m.validUntil) || null,
            choices: pending?.accounts.map(({ uid, name }) => ({ uid, name })) ?? [],
            lastRead: (linked && m.lastRead) || null,
            reconnect: linked && m.reconnect === true,
            nextRead: reading ? nextReadAfter(new Date()).toISOString() : null,
            readsLeftToday: reading ? readsLeftToday(new Date()) : null,
            imported: linked ? (m.imported ?? null) : null,
            failure:
              linked && m.failed
                ? { at: m.failed.at, reason: m.failed.reason ?? 'unavailable' }
                : null,
            historyOwed:
              linked &&
              m.history === 'pending' &&
              !(Date.now() - Date.parse(m.authorizedAt!) <= HOUR),
            gap: gap
              ? {
                  bank: gap.bank,
                  difference: new Decimal(gap.bank).minus(gap.expected).toFixed(2),
                  since: gap.since,
                  // The bank once listed its lines hours after counting them: only a gap
                  // that outlasts a day of reads is worth calling a divergence.
                  lasting: Date.now() - Date.parse(gap.since) > DAY,
                }
              : null,
          },
        ];
      }),
    };
  }

  /** The banks of a country, by the name `start` takes. */
  async banks(userId: string, country: unknown, psu: Psu) {
    if (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country)) {
      throw new BadRequestException(msg('bankSync.countryFormat'));
    }
    const client = await this.client(userId, psu);
    const { aspsps } = await this.call(() => client.aspsps(country));
    return aspsps.map((a) => a.name);
  }

  /**
   * The reader's pick among the accounts a session offered, within the hour it allows. A read
   * that fails leaves it linked, and answers so rather than refusing.
   */
  async choose(userId: string, accountId: string, uid: string, psu: Psu) {
    const account = await this.ownedAccount(userId, accountId);
    const pending = pendingOf(account.connectorMeta);
    const offer = pending?.accounts.find((a) => a.uid === uid);
    if (!pending || !offer) throw new ConflictException(msg('bankSync.choiceExpired'));
    const client = await this.client(userId, psu);
    const failure = await this.bind(userId, new Map([[account, offer]]), pending, client);
    if (failure) this.logger.warn(`bank read on choice failed: ${statusOf(failure)}`);
    return { read: !failure };
  }

  /** The bank's page the reader's browser opens to authorise reading this account. */
  async start(
    userId: string,
    accountId: string,
    bank: { name: string; country: string },
    psu: Psu,
  ) {
    const account = await writableAccount(this.db, userId, accountId);
    // A current account starts one, or any account a bank already reads, to renew it.
    if (account.type !== 'checking' && !readMeta(account.connectorMeta))
      throw new BadRequestException(msg('bankSync.notCurrent'));
    const client = await this.client(userId, psu);
    const { aspsps } = await this.call(() => client.aspsps(bank.country));
    const aspsp = aspsps.find((a) => a.name === bank.name);
    if (!aspsp) throw new BadRequestException(msg('bankSync.unknownBank'));
    // An hour short of the bank's maximum, so a clock ahead of the bank's is not refused.
    const seconds = (aspsp.maximum_consent_validity ?? 90 * 86_400) - 3_600;
    // The browser keeps the nonce in a cookie; the state and the database only its hash.
    const nonce = randomBytes(32).toString('base64url');
    // Here too, or starts left unfinished pile up between two reading slots.
    await this.dropStaleNonces();
    await this.db.orm.public.AppSetting.create({
      key: NONCE + hash(nonce),
      value: new Date().toISOString(),
    });
    const { url } = await this.call(() =>
      client.auth({
        access: { valid_until: new Date(Date.now() + seconds * 1000).toISOString() },
        aspsp: { name: aspsp.name, country: bank.country },
        state: this.signState(userId, account.id, hash(nonce)),
        redirect_url: this.config.get('BANK_SYNC_RELAY_URL', { infer: true }),
        psu_type: 'personal',
      }),
    );
    return { url, nonce };
  }

  /**
   * The bank's answer, carried back by the relay page: open the session, tie each account
   * it holds to the Badlen account it belongs to, and read their history while the bank
   * still serves all of it. Answers the page to send the browser to.
   */
  async finish(
    query: { code?: unknown; state?: unknown; error?: unknown },
    psu: Psu,
    nonce: unknown,
  ) {
    const origin = this.config.get('WEB_ORIGIN', { infer: true });
    const state = this.readState(query.state);
    // Once, and in the browser that started it: the cookie holds what the state hashes.
    const used =
      state &&
      typeof nonce === 'string' &&
      hash(nonce) === state.h &&
      (await this.db.orm.public.AppSetting.where({ key: NONCE + state.h }).deleteAndCount()) === 1;
    const account =
      used && (await this.db.orm.public.Account.where({ id: state.a, userId: state.u }).first());
    if (!state || !account) return `${origin}/reglages/synchronisations?banque=echec`;
    let outcome: Outcome = 'refusee';
    if (!query.error) {
      try {
        outcome = await this.link(state.u, account.id, query.code, psu);
      } catch (err) {
        this.logger.warn(`bank authorisation return failed: ${statusOf(err)}`);
        outcome = 'echec';
      }
    }
    return `${origin}/reglages/synchronisations?banque=${outcome}`;
  }

  /** Read the booked lines and write them through the statement import. */
  async sync(userId: string, accountId: string, psu: Psu) {
    const account = await writableAccount(this.db, userId, accountId);
    const meta = readMeta(account.connectorMeta);
    if (!meta) throw new BadRequestException(msg('bankSync.notLinked'));
    return this.readLinked(account, meta, psu);
  }

  // A slot that outlasts the gap to the next one is not joined by a second run.
  @Cron(`0 ${READ_HOURS.join(',')} * * *`, { waitForCompletion: true })
  async readAll() {
    await this.dropStaleNonces();
    if (!(await this.enabled())) return;
    // A 429 or a refused key speaks for one reader's application: their other accounts wait
    // for the next slot.
    const busy = new Set<string>();
    for (const account of await this.db.orm.public.Account.where({ archivedAt: null })
      .where((a) => a.user.some({ isDemo: false }))
      .all()) {
      const m = account.connectorMeta as { provider?: string; pending?: Pending } | null;
      if (m?.provider !== PROVIDER) continue;
      if (m.pending && !pendingOf(m)) {
        const { pending: _, ...rest } = m;
        // Only over the value read: a disconnect since then must not be undone from this copy.
        await this.db.orm.public.Account.where({ id: account.id })
          .where((a) => a.connectorMeta.eq(toJson(m)))
          .updateAndCount({ connectorMeta: toJson(rest) });
      }
      const meta = readMeta(m);
      if (!meta || meta.reconnect || Date.parse(meta.validUntil ?? '') <= Date.now()) continue;
      if (busy.has(account.userId)) continue;
      try {
        await this.readLinked(account, meta, {});
      } catch (err) {
        this.logger.warn(`scheduled bank read failed: ${statusOf(err)}`);
        if (statusOf(err) === HttpStatus.TOO_MANY_REQUESTS || err instanceof KeyProblem) {
          busy.add(account.userId);
        }
      }
    }
  }

  private async link(userId: string, accountId: string, code: unknown, psu: Psu) {
    if (typeof code !== 'string' || !CODE.test(code)) return 'echec';
    const client = await this.client(userId, psu);
    const session = await this.call(() => client.createSession(code));
    if (!UUID.test(session.session_id)) throw new BadGatewayException(msg('bankSync.unavailable'));
    const grant: Grant = {
      sessionId: session.session_id,
      authorizedAt: new Date().toISOString(),
      validUntil: session.access?.valid_until,
      bank: session.aspsp && { name: session.aspsp.name, country: session.aspsp.country },
    };
    // An immediate-debit card repeats every purchase on its current account, so a card is
    // never read as an account of its own.
    const offered = session.accounts.filter(
      (b) => UUID.test(b.uid) && b.identification_hash && b.cash_account_type !== 'CARD',
    );

    // A renewed authorisation gives new identifiers, but the hash of an account stays.
    const owned = await this.db.orm.public.Account.where({ userId }).all();
    const links = new Map<Account, Offer | EbSessionAccount>();
    for (const account of owned) {
      const hash = readMeta(account.connectorMeta)?.identificationHash;
      const hit = offered.find((b) =>
        [b.identification_hash, ...(b.identification_hashes ?? [])].includes(hash ?? ''),
      );
      if (hit) links.set(account, hit);
    }
    const target = owned.find((a) => a.id === accountId)!;
    if (!links.has(target)) {
      const taken = new Set(links.values());
      const free = offered.filter((b) => !taken.has(b));
      const current = free.filter((b) => b.cash_account_type === 'CACC');
      const pick = free.length === 1 ? free[0] : current.length === 1 ? current[0] : undefined;
      if (!free.length) return 'aucun';
      if (!pick) {
        const accounts = free.map((b) => ({
          uid: b.uid,
          identification_hash: b.identification_hash,
          name: pickerLabel(b),
        }));
        const written = await this.db.orm.public.Account.where({ id: target.id }).updateFirst({
          connectorMeta: toJson({
            ...(target.connectorMeta as object | null),
            provider: PROVIDER,
            pending: { ...grant, accounts },
          }),
        });
        if (!written) throw new NotFoundException(msg('account.notFound'));
        return 'plusieurs';
      }
      links.set(target, pick);
    }
    const failure = await this.bind(userId, links, grant, client);
    if (!failure) return 'reliee';
    this.logger.warn(`bank read on return failed: ${statusOf(failure)}`);
    return 'lecture-echouee';
  }

  private async bind(
    userId: string,
    links: Map<Account, Pick<Offer, 'uid' | 'identification_hash'>>,
    grant: Grant,
    client: EnableBankingClient,
  ) {
    let failure: unknown;
    for (const [account, bank] of links) {
      const prior = readMeta(account.connectorMeta);
      const meta: BankMeta = {
        provider: PROVIDER,
        sessionId: grant.sessionId,
        authorizedAt: grant.authorizedAt,
        validUntil: grant.validUntil,
        bank: grant.bank,
        accountUid: bank.uid,
        identificationHash: bank.identification_hash,
        from: prior?.from,
        history: prior?.from ? prior.history : 'pending',
      };
      const written = await this.db.orm.public.Account.where({ id: account.id }).updateFirst({
        syncMode: 'connector',
        connectorMeta: toJson(meta),
      });
      if (!written) throw new NotFoundException(msg('account.notFound'));
      // Every account is linked whatever one read does, and each failure is kept for the screens.
      await this.recorded(account, meta, () => this.read(userId, account, meta, client)).catch(
        (err: unknown) => (failure ??= err),
      );
    }
    return failure;
  }

  private readLinked(account: Account, meta: BankMeta, psu: Psu) {
    return this.recorded(account, meta, async () => {
      const client = await this.client(account.userId, psu);
      const session = await this.call(() => client.session(meta.sessionId));
      if (session.status !== 'AUTHORIZED') throw new ConflictException(msg('bankSync.reconnect'));
      return this.read(account.userId, account, meta, client);
    });
  }

  private async recorded<T>(account: Account, meta: BankMeta, read: () => Promise<T>) {
    try {
      return await read();
    } catch (err) {
      // Kept so the screens say it: a refused session as one to reconnect, the consent's
      // end date being still ahead, anything else as the reason the last read failed.
      const status = statusOf(err);
      const reason =
        status === HttpStatus.TOO_MANY_REQUESTS
          ? 'busy'
          : err instanceof KeyProblem
            ? 'key'
            : 'unavailable';
      await this.db.orm.public.Account.where({ id: account.id })
        .where(stillReading(meta))
        .updateAndCount({
          connectorMeta: toJson(
            status === HttpStatus.CONFLICT
              ? { ...meta, reconnect: true }
              : { ...meta, failed: { at: new Date().toISOString(), reason } },
          ),
        });
      throw err;
    }
  }

  private async read(
    userId: string,
    account: Account,
    meta: BankMeta,
    client: EnableBankingClient,
  ) {
    let from = meta.from;
    if (!from) {
      // Statements already cover up to their last line; the bank words the same line
      // differently, so starting on that day would write it twice.
      const last = await this.db.orm.public.Transaction.where({ accountId: account.id })
        .orderBy((t) => t.date.desc())
        .select('date')
        .first();
      from = last ? ymd(new Date(last.date.getTime() + DAY)) : '2000-01-01';
    }
    const first = from;
    // A week of overlap, because the bank lists some lines days after their booking date.
    const resume = meta.lastRead && ymd(new Date(Date.parse(meta.lastRead) - 7 * DAY));
    if (resume && resume > from) from = resume;
    // The bank serves the whole history only in the hour after the authorisation, then
    // refuses any read starting more than 90 days back.
    if (!(Date.now() - Date.parse(meta.authorizedAt) <= HOUR)) {
      const floor = ymd(new Date(Date.now() - 89 * DAY));
      if (from < floor) from = floor;
    }
    // The balance before the lines, so the lines are at least as recent as it.
    const { balances } = await this.call(() => client.balances(meta.accountUid));
    // Pending lines change their wording when they book, so only booked lines come in.
    const booked = (await this.call(() => client.transactions(meta.accountUid, from))).filter(
      (t) => (t.status ?? 'BOOK') === 'BOOK',
    );
    // One line the import would refuse must not hold back every other one.
    const lines = booked.flatMap((t) => {
      try {
        const line = toCanonical(t, account.currency);
        return canonicalTransactionSchema.safeParse(line).success ? [line] : [];
      } catch {
        return [];
      }
    });
    const rejected = booked.length - lines.length;
    if (rejected)
      this.logger.warn(`${rejected} bank lines skipped: not a transaction the import takes`);
    // A disconnect during the read stays one: nothing it brought back is written.
    const linked =
      (
        await this.db.orm.public.Account.where({ id: account.id })
          .where(stillReading(meta))
          .aggregate((a) => ({ n: a.count() }))
      ).n > 0;
    const result = await this.imports.importCanonical(
      userId,
      account.id,
      linked ? await this.withoutRelabeled(account.id, lines, from) : [],
    );
    // Booked only: the expected balance (XPCD) counts the pending lines left out above.
    const closing =
      linked &&
      balances.find(
        (b) => b.balance_type === 'CLBD' && b.balance_amount.currency === account.currency,
      );
    const gap =
      closing && (await this.settle(userId, account, closing.balance_amount.amount, meta));
    const { reconnect: _, failed: __, ...kept } = meta;
    const owed = meta.history === 'pending' || !meta.from;
    await this.db.orm.public.Account.where({ id: account.id })
      .where(stillReading(meta))
      .updateAndCount({
        connectorMeta: toJson({
          ...kept,
          from: first,
          history: owed && from !== first ? 'pending' : 'complete',
          lastRead: new Date().toISOString(),
          imported: result.imported,
          gap,
        }),
      });
    return { from, ...result, rejected };
  }

  /**
   * The bank lists a booked line again with a shortened label, which would be a new line
   * to the import's fingerprint. Within the read's window, a line with the date and amount
   * of a stored one whose label starts with its own is that line, and is left out.
   */
  private async withoutRelabeled(accountId: string, lines: CanonicalTransaction[], from: string) {
    if (!lines.length) return lines;
    const stored = await this.db.orm.public.Transaction.where({ accountId })
      .where((t) => t.date.gte(new Date(from)))
      .select('date', 'amount', 'label')
      .all();
    const key = (date: string, amount: Decimal) => `${date}|${amount.toFixed(2)}`;
    const free = new Map<string, string[]>();
    for (const t of stored) {
      const k = key(ymd(t.date), toDecimal(t.amount));
      free.set(k, [...(free.get(k) ?? []), t.label]);
    }
    // A stored line the read lists under its own label is not the long form of another.
    for (const l of lines) {
      const labels = free.get(key(l.date, new Decimal(l.amount)));
      const at = labels?.indexOf(l.label) ?? -1;
      if (at >= 0) labels!.splice(at, 1);
    }
    return lines.filter((l) => {
      const labels = free.get(key(l.date, new Decimal(l.amount)));
      const at = labels?.findIndex((s) => s.length > l.label.length && s.startsWith(l.label)) ?? -1;
      if (at < 0) return true;
      labels!.splice(at, 1);
      return false;
    });
  }

  /**
   * The bank's booked balance becomes today's point only when it equals Badlen's last one
   * plus every line since, to the cent. Otherwise nothing is written and the gap is kept:
   * no field of the bank's says which lines its balance already counts.
   */
  private async settle(userId: string, account: Account, amount: string, meta: BankMeta) {
    const today = utcToday();
    const base = await this.db.orm.public.ManualBalance.where({ accountId: account.id })
      .where((b) => b.date.lt(today))
      .orderBy((b) => b.date.desc())
      .first();
    const since = await this.db.orm.public.Transaction.where({ accountId: account.id })
      .with((q) => base !== null && q.where((t) => t.date.gt(base.date)))
      .select('amount')
      .all();
    // The bank lists some lines days after their date, so after the point of that day was
    // written. A line stored after the point and after its day ended is not in it; the week
    // is the read's own overlap. A point keeps the createdAt of its day's first write while
    // later reads that day rewrite it, so only a line stored after its day ended is surely outside it.
    const late = base
      ? await this.db.orm.public.Transaction.where({ accountId: account.id })
          .where((t) => t.date.gte(new Date(base.date.getTime() - 7 * DAY)))
          .where((t) => t.date.lte(base.date))
          .where((t) =>
            t.createdAt.gt(new Date(Math.max(base.createdAt.getTime(), base.date.getTime() + DAY))),
          )
          .select('amount')
          .all()
      : [];
    const expected = [...since, ...late].reduce(
      (sum, t) => sum.plus(toDecimal(t.amount)),
      base ? toDecimal(base.balance) : new Decimal(0),
    );
    const bank = new Decimal(amount);
    if (!bank.eq(expected)) {
      return {
        bank: bank.toFixed(2),
        expected: expected.toFixed(2),
        since: meta.gap?.since ?? new Date().toISOString(),
      };
    }
    await this.db.orm.public.ManualBalance.upsert({
      create: {
        accountId: account.id,
        date: today,
        balance: toBig(bank.toFixed(2)),
        currency: account.currency,
      },
      update: { balance: toBig(bank.toFixed(2)) },
      conflictOn: ['accountId', 'date'],
    });
    await this.snapshots.rewriteFrom(userId, today);
    await this.snapshots.runForUser(userId);
    return undefined;
  }

  /**
   * Stops reading the account. Its operations stay; the bank is told to close the session
   * once no other account reads through it, and a bank that does not answer changes nothing.
   */
  async disconnect(userId: string, accountId: string) {
    const account = await this.ownedAccount(userId, accountId);
    const meta = readMeta(account.connectorMeta);
    if (!meta) throw new BadRequestException(msg('bankSync.notLinked'));
    const written = await this.db.orm.public.Account.where({ id: account.id }).updateFirst({
      syncMode: 'manual',
      connectorMeta: null,
    });
    if (!written) throw new NotFoundException(msg('account.notFound'));
    const owned = await this.db.orm.public.Account.where({ userId }).all();
    if (bankSessionsOf(owned).has(meta.sessionId)) return;
    await closeBankSessions(this.db, this.secrets, userId, [meta.sessionId]);
  }

  // The state travels through the bank and the relay page, which reads `o` to find this
  // instance; the signature is what makes the rest of it believable on the way back.
  private async dropStaleNonces() {
    // ISO stamps sort as the instants they spell.
    const before = new Date(Date.now() - HOUR).toISOString();
    await this.db.orm.public.AppSetting.where((s) => s.key.like(startingWith(NONCE)))
      .where((s) => s.value.lt(before))
      .deleteAndCount();
  }

  private signState(userId: string, accountId: string, nonceHash: string): string {
    const body = Buffer.from(
      JSON.stringify({
        o: this.config.get('WEB_ORIGIN', { infer: true }),
        u: userId,
        a: accountId,
        t: Date.now(),
        h: nonceHash,
      }),
    ).toString('base64url');
    return `${body}.${this.mac(body)}`;
  }

  private readState(state: unknown): { u: string; a: string; h: string } | null {
    if (typeof state !== 'string') return null;
    const [body, sig = ''] = state.split('.');
    const want = Buffer.from(this.mac(body!));
    const got = Buffer.from(sig);
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const s = JSON.parse(Buffer.from(body!, 'base64url').toString()) as {
      u: string;
      a: string;
      t: number;
      h: string;
    };
    return Date.now() - s.t <= HOUR && typeof s.h === 'string' ? s : null;
  }

  private mac(body: string): string {
    // A key of its own, derived from the session secret rather than that secret itself.
    const key = Buffer.from(
      hkdfSync(
        'sha256',
        this.config.get('JWT_ACCESS_SECRET', { infer: true }),
        '',
        'badlen bank-sync state',
        32,
      ),
    );
    return createHmac('sha256', key).update(`bank-sync-state:${body}`).digest('base64url');
  }

  private async client(userId: string, psu: Psu): Promise<EnableBankingClient> {
    if (!(await this.enabled())) {
      throw new ForbiddenException(msg('bankSync.disabled'));
    }
    const cred = await this.db.orm.public.Credential.where({ userId, provider: PROVIDER }).first();
    if (!cred?.label) throw new KeyProblem(msg('bankSync.noKey'));
    let pem: string;
    try {
      pem = this.secrets.decrypt(cred, secretContext.credential(userId, PROVIDER));
    } catch {
      throw new KeyProblem(msg('credential.unreadable'));
    }
    return new EnableBankingClient(cred.label, pem, psu);
  }

  /** The provider's refusals, as the things a reader can act on. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof EnableBankingError)) throw err;
      this.logger.warn(`bank refused: ${err.status} ${err.code ?? ''}`.trim());
      if (err.status === 429) {
        throw new HttpException(msg('bankSync.rateLimited'), HttpStatus.TOO_MANY_REQUESTS);
      }
      if (err.status === 401) throw new KeyProblem(msg('bankSync.keyRefused'));
      // The one refusal a reader meets while setting the application up, said with its cure.
      if (err.code === 'REDIRECT_URI_NOT_ALLOWED') {
        throw new BadRequestException(
          msgWith(
            'bankSync.redirectNotAllowed',
            this.config.get('BANK_SYNC_RELAY_URL', { infer: true }),
          ),
        );
      }
      if (/SESSION|CONSENT/.test(err.code ?? '') || err.status === 404) {
        throw new ConflictException(msg('bankSync.reconnect'));
      }
      throw new BadGatewayException(msg('bankSync.unavailable'));
    }
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.db.orm.public.Account.where({ id, userId }).first();
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }
}

/** Only while the account still reads through this session: a disconnect may have come. */
function stillReading(meta: BankMeta) {
  return (
    a: ModelAccessor<Contract, 'Account', 'public'>,
    { fns }: ModelCallbackTools<Contract, 'Account', 'public'>,
  ) => fns.eq(fns.raw`${a.connectorMeta} ->> 'sessionId'`.returns('pg/text@1'), meta.sessionId);
}

/**
 * A `LIKE` pattern matching what begins with `text`, its own `%`, `_` and `\` taken
 * literally: the nonce prefix holds two `_`, which `LIKE` would read as any character.
 */
function startingWith(text: string): string {
  return `${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

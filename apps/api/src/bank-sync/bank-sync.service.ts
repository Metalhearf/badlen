import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { accountCategoryOf, type CanonicalTransaction } from '@badlen/shared';
import type { AppConfig } from '../config/configuration';
import type { Account } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { ImportService } from '../import/import.service';
import { msg } from '../common/errors';
import { toJson } from '../common/json';
import { ymd } from '../common/date-utc';
import {
  EnableBankingClient,
  EnableBankingError,
  type EbSessionAccount,
  type EbTransaction,
  type Psu,
} from './enable-banking.client';

const PROVIDER = 'enablebanking';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[\w-]{1,256}$/;
const HOUR = 3_600_000;
const DAY = 86_400_000;

interface BankMeta {
  provider: typeof PROVIDER;
  sessionId: string;
  accountUid: string;
  /** The bank's own name for the account, which a renewed authorisation keeps. */
  identificationHash: string;
  authorizedAt: string;
  validUntil?: string;
  /** The first day read, fixed by the first read; later reads start from it and dedup. */
  from?: string;
}

/** Where the return sends the browser, read by the account's page: `?banque=<outcome>`. */
type Outcome = 'reliee' | 'refusee' | 'plusieurs' | 'aucun' | 'echec';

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
    label,
  };
}

@Injectable()
export class BankSyncService {
  private readonly logger = new Logger(BankSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
    private readonly imports: ImportService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** The bank's page the reader's browser opens to authorise reading this account. */
  async start(
    userId: string,
    accountId: string,
    bank: { name: string; country: string },
    psu: Psu,
  ) {
    const account = await this.ownedAccount(userId, accountId);
    const client = await this.client(userId, psu);
    const { aspsps } = await this.call(() => client.aspsps(bank.country));
    const aspsp = aspsps.find((a) => a.name === bank.name);
    if (!aspsp) throw new BadRequestException(msg('bankSync.unknownBank'));
    // An hour short of the bank's maximum, so a clock ahead of the bank's is not refused.
    const seconds = (aspsp.maximum_consent_validity ?? 90 * 86_400) - 3_600;
    return this.call(() =>
      client.auth({
        access: { valid_until: new Date(Date.now() + seconds * 1000).toISOString() },
        aspsp: { name: aspsp.name, country: bank.country },
        state: this.signState(userId, account.id),
        redirect_url: this.config.get('BANK_SYNC_RELAY_URL', { infer: true }),
        psu_type: 'personal',
      }),
    );
  }

  /**
   * The bank's answer, carried back by the relay page: open the session, tie each account
   * it holds to the Badlen account it belongs to, and read their history while the bank
   * still serves all of it. Answers the page to send the browser to.
   */
  async finish(query: { code?: unknown; state?: unknown; error?: unknown }, psu: Psu) {
    const origin = this.config.get('WEB_ORIGIN', { infer: true });
    const state = this.readState(query.state);
    const account =
      state && (await this.prisma.account.findFirst({ where: { id: state.a, userId: state.u } }));
    if (!state || !account) return `${origin}/patrimoine?banque=echec`;
    let outcome: Outcome = 'refusee';
    if (!query.error) {
      try {
        outcome = await this.link(state.u, account.id, query.code, psu);
      } catch (err) {
        this.logger.warn(`bank authorisation return failed: ${(err as Error).message}`);
        outcome = 'echec';
      }
    }
    return `${origin}/${accountCategoryOf(account)}/compte/${account.id}?banque=${outcome}`;
  }

  /** Read the booked lines and write them through the statement import. */
  async sync(userId: string, accountId: string, psu: Psu) {
    const account = await this.ownedAccount(userId, accountId);
    const meta = readMeta(account.connectorMeta);
    if (!meta) throw new BadRequestException(msg('bankSync.notLinked'));
    const client = await this.client(userId, psu);
    const session = await this.call(() => client.session(meta.sessionId));
    if (session.status !== 'AUTHORIZED') throw new ConflictException(msg('bankSync.reconnect'));
    return this.read(userId, account, meta, client);
  }

  private async link(userId: string, accountId: string, code: unknown, psu: Psu) {
    if (typeof code !== 'string' || !CODE.test(code)) return 'echec';
    const client = await this.client(userId, psu);
    const session = await this.call(() => client.createSession(code));
    if (!UUID.test(session.session_id)) throw new BadGatewayException(msg('bankSync.unavailable'));
    // An immediate-debit card repeats every purchase on its current account, so a card is
    // never read as an account of its own.
    const offered = session.accounts.filter(
      (b) => UUID.test(b.uid) && b.identification_hash && b.cash_account_type !== 'CARD',
    );

    // A renewed authorisation gives new identifiers, but the hash of an account stays.
    const owned = await this.prisma.account.findMany({ where: { userId } });
    const links = new Map<Account, EbSessionAccount>();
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
      // shortcut: several accounts and no current one to prefer; the settings screen asks.
      if (!pick) return free.length ? 'plusieurs' : 'aucun';
      links.set(target, pick);
    }

    const authorizedAt = new Date().toISOString();
    for (const [account, bank] of links) {
      const meta: BankMeta = {
        provider: PROVIDER,
        sessionId: session.session_id,
        accountUid: bank.uid,
        identificationHash: bank.identification_hash,
        authorizedAt,
        validUntil: session.access?.valid_until,
        from: readMeta(account.connectorMeta)?.from,
      };
      await this.prisma.account.update({
        where: { id: account.id },
        data: { syncMode: 'connector', connectorMeta: toJson(meta) },
      });
      await this.read(userId, account, meta, client);
    }
    return 'reliee';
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
      const last = await this.prisma.transaction.findFirst({
        where: { accountId: account.id },
        orderBy: { date: 'desc' },
        select: { date: true },
      });
      from = last ? ymd(new Date(last.date.getTime() + DAY)) : '2000-01-01';
    }
    // The bank serves the whole history only in the hour after the authorisation, then
    // refuses any read starting more than 90 days back.
    if (!(Date.now() - Date.parse(meta.authorizedAt) <= HOUR)) {
      const floor = ymd(new Date(Date.now() - 89 * DAY));
      if (from < floor) from = floor;
    }
    // Pending lines change their wording when they book, so only booked lines come in.
    const lines = (await this.call(() => client.transactions(meta.accountUid, from)))
      .filter((t) => (t.status ?? 'BOOK') === 'BOOK')
      .map((t) => toCanonical(t, account.currency));
    const result = await this.imports.importCanonical(userId, account.id, lines);
    if (!meta.from) {
      await this.prisma.account.update({
        where: { id: account.id },
        data: { connectorMeta: toJson({ ...meta, from }) },
      });
    }
    return { from, ...result };
  }

  // The state travels through the bank and the relay page, which reads `o` to find this
  // instance; the signature is what makes the rest of it believable on the way back.
  private signState(userId: string, accountId: string): string {
    const body = Buffer.from(
      JSON.stringify({
        o: this.config.get('WEB_ORIGIN', { infer: true }),
        u: userId,
        a: accountId,
        t: Date.now(),
      }),
    ).toString('base64url');
    return `${body}.${this.mac(body)}`;
  }

  private readState(state: unknown): { u: string; a: string } | null {
    if (typeof state !== 'string') return null;
    const [body, sig = ''] = state.split('.');
    const want = Buffer.from(this.mac(body!));
    const got = Buffer.from(sig);
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    const s = JSON.parse(Buffer.from(body!, 'base64url').toString()) as {
      u: string;
      a: string;
      t: number;
    };
    return Date.now() - s.t <= HOUR ? s : null;
  }

  private mac(body: string): string {
    return createHmac('sha256', this.config.get('JWT_ACCESS_SECRET', { infer: true }))
      .update(`bank-sync-state:${body}`)
      .digest('base64url');
  }

  private async client(userId: string, psu: Psu): Promise<EnableBankingClient> {
    if (!this.config.get('BANK_SYNC_ENABLED', { infer: true })) {
      throw new ForbiddenException(msg('bankSync.disabled'));
    }
    const cred = await this.prisma.credential.findFirst({ where: { userId, provider: PROVIDER } });
    if (!cred?.label) throw new BadRequestException(msg('bankSync.noKey'));
    let pem: string;
    try {
      pem = this.secrets.decrypt(cred);
    } catch {
      throw new BadRequestException(msg('credential.unreadable'));
    }
    return new EnableBankingClient(cred.label, pem, psu);
  }

  /** The provider's refusals, as the things a reader can act on. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (!(err instanceof EnableBankingError)) throw err;
      this.logger.warn(err.message);
      if (err.status === 429) {
        throw new HttpException(msg('bankSync.rateLimited'), HttpStatus.TOO_MANY_REQUESTS);
      }
      if (err.status === 401) throw new BadRequestException(msg('bankSync.keyRefused'));
      if (/SESSION|CONSENT/.test(err.code ?? '') || err.status === 404) {
        throw new ConflictException(msg('bankSync.reconnect'));
      }
      throw new BadGatewayException(msg('bankSync.unavailable'));
    }
  }

  private async ownedAccount(userId: string, id: string) {
    const account = await this.prisma.account.findFirst({ where: { id, userId } });
    if (!account) throw new NotFoundException(msg('account.notFound'));
    return account;
  }
}

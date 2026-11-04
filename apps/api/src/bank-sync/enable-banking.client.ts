import { createSign } from 'node:crypto';

const API = 'https://api.enablebanking.com';
const TIMEOUT_MS = 30_000;
// Far past any real history: a read past it is a service that does not stop.
const PAGE_CAP = 300;

export interface EbTransaction {
  transaction_amount: { amount: string; currency: string };
  credit_debit_indicator: 'CRDT' | 'DBIT';
  status?: string;
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  remittance_information?: string[] | null;
  creditor?: { name?: string | null } | null;
  debtor?: { name?: string | null } | null;
  bank_transaction_code?: { description?: string | null } | null;
}

export interface EbSessionAccount {
  uid: string;
  identification_hash: string;
  identification_hashes?: string[];
  cash_account_type?: string;
  name?: string | null;
  product?: string | null;
}

/** Sent on every call so the bank counts it as one the account holder is present for. */
export interface Psu {
  ip?: string;
  userAgent?: string;
}

export class EnableBankingError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    detail?: string,
  ) {
    super(`Enable Banking answered HTTP ${status} ${code ?? ''} ${detail ?? ''}`.trim());
  }
}

/** The calls an authorisation and a read need, signed with the reader's own application key. */
export class EnableBankingClient {
  constructor(
    private readonly appId: string,
    private readonly pem: string,
    private readonly psu: Psu = {},
  ) {}

  private signed?: { token: string; iat: number };

  // Valid an hour, so one signature serves a whole read; renewed past half of it.
  private jwt(): string {
    const iat = Math.floor(Date.now() / 1000);
    if (this.signed && iat - this.signed.iat < 1800) return this.signed.token;
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = b64({ typ: 'JWT', alg: 'RS256', kid: this.appId });
    const body = b64({
      iss: 'enablebanking.com',
      aud: 'api.enablebanking.com',
      iat,
      exp: iat + 3600,
    });
    const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(this.pem, 'base64url');
    this.signed = { token: `${head}.${body}.${sig}`, iat };
    return this.signed.token;
  }

  private async call<T>(path: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(API + path, {
        method,
        headers: {
          Authorization: `Bearer ${this.jwt()}`,
          ...(body && { 'Content-Type': 'application/json' }),
          ...(this.psu.ip && { 'Psu-Ip-Address': this.psu.ip }),
          ...(this.psu.userAgent && { 'Psu-User-Agent': this.psu.userAgent }),
        },
        body: body && JSON.stringify(body),
        signal,
      });
    } catch (err) {
      throw new EnableBankingError(504, (err as Error).name);
    }
    const data = (await res.json().catch((err: Error) => {
      // A body cut by the deadline is not an empty answer.
      if (signal.aborted) throw new EnableBankingError(504, err.name);
      return {};
    })) as T & {
      error?: string;
      message?: string;
    };
    if (!res.ok) throw new EnableBankingError(res.status, data.error, data.message);
    return data;
  }

  aspsps(country: string) {
    return this.call<{ aspsps: { name: string; maximum_consent_validity?: number }[] }>(
      `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal`,
    );
  }

  /** Where the reader's browser goes to authorise the bank. */
  auth(body: {
    access: { valid_until: string };
    aspsp: { name: string; country: string };
    state: string;
    redirect_url: string;
    psu_type: 'personal';
  }) {
    return this.call<{ url: string }>('/auth', body);
  }

  /** Trades the code the bank sent back for a session and the accounts it opens. */
  createSession(code: string) {
    return this.call<{
      session_id: string;
      accounts: EbSessionAccount[];
      access?: { valid_until?: string };
      aspsp?: { name: string; country: string };
    }>('/sessions', { code });
  }

  session(id: string) {
    return this.call<{ status: string; accounts: string[] }>(`/sessions/${encodeURIComponent(id)}`);
  }

  /** Ends the reader's consent at the bank. */
  deleteSession(id: string) {
    return this.call(`/sessions/${encodeURIComponent(id)}`, undefined, 'DELETE');
  }

  balances(uid: string) {
    return this.call<{
      balances: { balance_amount: { amount: string; currency: string }; balance_type: string }[];
    }>(`/accounts/${encodeURIComponent(uid)}/balances`);
  }

  /** Every page from `dateFrom` on, following `continuation_key` to the end. */
  async transactions(uid: string, dateFrom: string): Promise<EbTransaction[]> {
    const all: EbTransaction[] = [];
    const seen = new Set<string>();
    let key: string | undefined;
    let pages = 0;
    do {
      const q = new URLSearchParams({ date_from: dateFrom, ...(key && { continuation_key: key }) });
      const page = await this.call<{
        transactions?: EbTransaction[];
        continuation_key?: string | null;
      }>(`/accounts/${encodeURIComponent(uid)}/transactions?${q}`);
      all.push(...(page.transactions ?? []));
      key = page.continuation_key ?? undefined;
      if (key && (seen.has(key) || ++pages >= PAGE_CAP)) {
        throw new EnableBankingError(502, 'PAGINATION');
      }
      if (key) seen.add(key);
    } while (key);
    return all;
  }
}

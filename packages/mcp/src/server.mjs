#!/usr/bin/env node
/**
 * Badlen MCP server (stdio).
 *
 * Exposes read + import tools backed by the Badlen scoped-API-key surface
 * (/api/v1). Runs entirely under your own Claude client (Claude Code / Desktop),
 * so the model inference is billed to your subscription, not the Anthropic API.
 * The server never sees the model: your Claude reads the statements and calls
 * these tools; Badlen only receives the extracted, canonical data.
 *
 * Env:
 *   BADLEN_URL      base URL of the API (default http://localhost:8080). The default is the
 *                    address a self-hosted stack answers on: docker-compose.yml publishes the
 *                    container's 3001 on WEB_PORT, which .env.example sets to 8080. A reader
 *                    who moved WEB_PORT, put the stack behind a proxy, or runs the API from a
 *                    development checkout on 3001 sets this.
 *   BADLEN_API_KEY  a Badlen API key (Settings > Access & keys) carrying every scope the
 *                    tools below reach for: `accounts:read`, `dashboard:read`,
 *                    `positions:read`, `accounts:write` and `transactions:write`. A key
 *                    short of one is accepted at creation and answers 403 when the tool
 *                    that needs it is called, so the set is derived from the routes and
 *                    held against this list in
 *                    apps/api/src/api-keys/mcp-surface.test.ts.
 *
 * Register with Claude Code:
 *   claude mcp add badlen -e BADLEN_API_KEY=sk_... -- node /abs/path/packages/mcp/src/server.mjs
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE = (process.env.BADLEN_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = process.env.BADLEN_API_KEY;

/**
 * The language the API answers in.
 *
 * Every refusal the routes send is written for a person and translated for them, and the
 * controller gained an `Accept-Language` header precisely because a key holder "sets a
 * header far more readily than they remember a parameter". This client sent neither, so
 * the one key holder the feature was built for was the only one not getting it, and an
 * English reader's assistant relayed French sentences. Taken from the environment the
 * client runs in, English when it says nothing.
 */
const LANG = /^fr/i.test(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '')
  ? 'fr'
  : 'en';

/**
 * The first thing in a chain of causes that actually says something.
 *
 * `fetch` throws a bare TypeError reading "fetch failed", whose cause is an AggregateError
 * whose own message is empty, and the refusal is two levels further down as a `code`. So
 * both obvious reads — the error's message and its cause's — say nothing at all, which is
 * how "fetch failed" came to be the whole of what a model was told.
 */
function why(err) {
  const seen = new Set();
  const queue = [err];
  while (queue.length) {
    const e = queue.shift();
    if (!e || typeof e !== 'object' || seen.has(e)) continue;
    seen.add(e);
    if (e.code) return e.syscall ? `${e.code} on ${e.syscall}` : e.code;
    if (e.cause) queue.push(e.cause);
    if (Array.isArray(e.errors)) queue.push(...e.errors);
  }
  return err?.message || 'no reason given';
}

async function call(method, path, body) {
  if (!API_KEY) throw new Error('BADLEN_API_KEY is not set');
  const url = `${BASE}/api${path}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Accept-Language': LANG,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    // Say WHERE it tried. `fetch` answers "fetch failed" and nothing else, which is the
    // least useful sentence this server can hand a model: the commonest failure of the
    // whole path is a BADLEN_URL pointing at a port nobody is listening on — the
    // documentation itself named the wrong one for a while — and a reader told only
    // "fetch failed" has no reason to suspect the address.
    const source = process.env.BADLEN_URL ? 'BADLEN_URL' : 'the default, BADLEN_URL being unset';
    throw new Error(
      `Cannot reach Badlen at ${BASE} (${method} ${url}): ${why(err)}.` +
        ` That address comes from ${source}. Check the instance is running and answers there.`,
      { cause: err },
    );
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });

// Account types Badlen accepts (kept in sync with packages/shared ACCOUNT_TYPES).
// This list is a z.enum below, so a name missing here is a name create_account refuses
// before the request is even made: a model asking for an account of that type gets a
// schema error from this process, while the same body posted by hand to POST /v1/accounts
// goes through. Held equal to the shared list twice: as text in
// packages/shared/src/account-type-copies.test.ts, and as the enum this server publishes
// in src/server.test.mjs beside it.
const ACCOUNT_TYPES = [
  'checking',
  'savings',
  'cto',
  'pea',
  'av',
  'crypto_wallet',
  'crowdlending',
  'real_estate',
  'loan',
  'object',
  'other',
];

// What an operation can be filed as (kept in sync with packages/shared TRANSACTION_TYPES).
// A z.enum like the list above, and reachable at last: the canonical schema has always
// taken `type` and `counterparty`, and this server declared neither, so a model that sent
// them watched both evaporate on the way through. Held equal to the shared list by the
// suite in this package, which reads the enum off the schema the server publishes.
const TRANSACTION_TYPES = [
  'debit',
  'credit',
  'buy',
  'sell',
  'dividend',
  'interest',
  'fee',
  'transfer',
];

// Every amount this server sends is a decimal string, never a JSON number: a number
// is a double by the time the API reads it, and a quantity of coins loses its last
// digits on the way in. The API refuses a JSON number outright, so this is not merely
// the better of two accepted forms: it is the only accepted form.
const DECIMAL = 'Decimal string, dot decimal separator, no thousands separator';

/**
 * An account id, as the API writes them: a cuid or a ULID, so letters and digits.
 *
 * A shape and not a bare string because the two balance and holding tools interpolate it
 * into the request path, and the value comes from a model this server exists to point at
 * untrusted statements. `../../auth/demo#` resolved the path to POST /api/auth/demo and
 * answered with the demonstration profile, so an argument was choosing the route the key
 * was sent to. Held twice: refused here, and percent-encoded where it is interpolated, so
 * no accepted value can carry a path separator into the URL either.
 */
const ACCOUNT_ID = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'accountId must be a plain account id: letters, digits, - and _');

/**
 * Every schema here is strict: a key this server does not declare is an error handed back
 * to the model rather than a key quietly dropped.
 *
 * zod's default is to strip what it does not know, and the stripping was silent all the
 * way down. `create_account {currency: "USD"}` lost the currency and answered with a
 * healthy account in euros — where the same body posted by hand is refused with a
 * sentence explaining that no conversion is done and a USD balance would be counted as
 * euros. A model that mistypes a parameter name has to learn it from the answer; there is
 * nowhere else it can learn it.
 */
const transactionSchema = z.strictObject({
  date: z.string().describe('ISO date YYYY-MM-DD. A day that exists, 1900 to tomorrow.'),
  amount: z.string().describe('Signed decimal string, negative = money out, dot decimal'),
  label: z.string(),
  currency: z.string().length(3).optional().describe('Three letters, EUR by default'),
  type: z
    .enum(TRANSACTION_TYPES)
    .optional()
    .describe('What kind of operation it is, when the source says'),
  counterparty: z
    .string()
    .optional()
    .describe('Merchant or counterparty, when distinct from the label'),
  fee: z.string().optional().describe('Non-negative decimal string'),
  tax: z.string().optional().describe('Non-negative decimal string'),
});

// What a batch of operations is, said once: both import tools take the same one, and the
// rule that costs a line is the batch boundary.
const BATCH =
  ' ONE STATEMENT IS ONE CALL. Duplicate detection does not cross calls: two identical' +
  ' operations on one day (two card payments to the same merchant) are told apart by' +
  ' their rank within the batch, so splitting a long statement over several calls loses' +
  ' one of each identical pair, and the answer calls it a duplicate it skipped. Send a' +
  ' statement whole.' +
  ' A batch refused is a batch written in full or not at all: the answer names the lines' +
  ' at fault, by their rank in the batch and by what is wrong with them, and nothing was' +
  ' written — correct those lines and send the same batch again.' +
  " There is no `category` field: how an operation is filed is the application's own" +
  ' work, over every operation however it arrived. The import does it as it writes, by the' +
  " reader's own rules and then the built-in keywords, and `categorized` says how many" +
  ' lines that filed; the rest are filed nowhere until the reader says where.';

const server = new McpServer({ name: 'badlen', version: '0.0.0' });

// Appended to every tool that returns a money total. A line whose price could not be
// fetched (Yahoo, CoinGecko or the chain explorer unreachable) weighs zero in these
// figures, so an outage looks exactly like a portfolio that shrank. The payload says
// which case it is; a caller that ignores it would state a wrong number as a fact.
const FRESHNESS =
  ' The payload carries a `pricing` block: pricedHoldings, unpricedHoldings,' +
  ' worthlessHoldings (lines the reader declared worth nothing, which weigh zero on' +
  ' purpose) and asOf (the OLDEST price date the figures rest on, null when no line is' +
  ' priced at all). When unpricedHoldings > 0 the totals are understated by those lines' +
  ' and must be reported as incomplete, not as the current value. Say how old asOf is' +
  ' when it is not today. The block also carries foreignCurrency: currencies some of the' +
  ' missing lines are quoted in. Nothing here converts money, so those lines can never be' +
  ' valued and no refresh will change it; say so rather than suggesting a retry.';

server.registerTool(
  'list_accounts',
  {
    description: 'List the accounts (id, name, type, value) to know where to import.' + FRESHNESS,
    inputSchema: z.strictObject({}),
  },
  async () => ok(await call('GET', '/v1/accounts')),
);

server.registerTool(
  'get_net_worth',
  {
    description: 'Net worth and allocation by asset class.' + FRESHNESS,
    inputSchema: z.strictObject({}),
  },
  async () => ok(await call('GET', '/v1/net-worth')),
);

// Appended to the tools whose figures are computed from dated buy/sell lots. Nothing
// in the product writes a lot, so a reader who typed their lines by hand has none and
// the server answers null rather than zero: a zero would state that nothing was ever
// paid in, which turns the whole value of the portfolio into a gain.
const LOTS =
  ' Money-in figures rest on dated buy/sell lots. When they are null, the amount is' +
  ' UNKNOWN and must never be reported as zero or inferred from the value.';

server.registerTool(
  'get_positions',
  {
    description:
      'Held lines with latent/realized gains. ONE ENTRY PER LINE HELD, not per security: an' +
      ' account holding the same ISIN twice answers twice, and a total per security is the' +
      " caller's own sum." +
      FRESHNESS +
      LOTS,
    inputSchema: z.strictObject({}),
  },
  async () => ok(await call('GET', '/v1/positions')),
);

server.registerTool(
  'create_account',
  {
    description:
      'Create an account to import into. For a crypto_wallet, pass chain + address to track' +
      ' the balance live. Returns the created account (with its id).' +
      ' NO IDEMPOTENCE AND NO NAME CHECK: called twice, it makes two accounts of the same' +
      ' name, indistinguishable afterwards in an export, which names accounts by their name.' +
      ' Call list_accounts first and reuse the id when the account is already there.' +
      ' Accounts are in euros and in no other currency: nothing converts money here, and a' +
      ' balance in another currency would be counted as euros.',
    inputSchema: z.strictObject({
      name: z.string(),
      type: z.enum(ACCOUNT_TYPES),
      institution: z.string().optional(),
      chain: z.enum(['BTC', 'ETH']).optional().describe('For crypto_wallet accounts'),
      address: z.string().optional().describe('Crypto address, with chain'),
    }),
  },
  async (args) => ok(await call('POST', '/v1/accounts', args)),
);

server.registerTool(
  'set_balance',
  {
    description:
      'Set the balance of a manual account (checking, savings, real_estate value, loan' +
      ' outstanding) on one day. Dated; defaults to today.' +
      ' IT REPLACES, it does not add: one balance per account per day, so a second call for' +
      ' the same day overwrites the first and the earlier figure is gone.' +
      ' The account is valued at its NEWEST dated balance, which is why the date is refused' +
      ' unless it is a day of the calendar between 1900 and tomorrow: a balance dated years' +
      ' ahead would stay the newest for ever and the account would show that figure.',
    inputSchema: z.strictObject({
      accountId: ACCOUNT_ID,
      balance: z.string().describe(`Balance in euros (a loan outstanding is positive). ${DECIMAL}`),
      date: z.string().optional().describe('ISO date YYYY-MM-DD, defaults to today'),
    }),
  },
  async ({ accountId, balance, date }) =>
    ok(
      await call('POST', `/v1/accounts/${encodeURIComponent(accountId)}/balance`, {
        balance,
        date,
      }),
    ),
);

server.registerTool(
  'add_holding',
  {
    description:
      'Add a purchase of an ETF/fund to an account by ISIN (price resolved automatically).' +
      ' Optional cost basis and fees. Buying more of a security the account already holds' +
      ' is written as a further line, which is what a portfolio that lives does.' +
      ' SEND entryDate: a purchase is named by its entry day, quantity, cost and fees, and' +
      ' that is what makes this call safe to retry, since the same one arriving twice' +
      ' writes the line once and answers with the line already there. Without entryDate,' +
      ' on a security the account already holds, it REFUSES and writes nothing, naming the' +
      ' lines in place: nothing then tells a second purchase from a call made again after' +
      ' a dropped connection. For a real second identical purchase on one day, send' +
      ' occurrence: 2 (then 3, and so on), never the same call again; that needs a key' +
      ' with positions:read.' +
      " It also writes the fund's ongoing charge (TER) onto the security itself, which every" +
      ' line of that fund then reads, in this account and in any other.',
    inputSchema: z.strictObject({
      accountId: ACCOUNT_ID,
      isin: z.string().length(12),
      quantity: z.string().describe(`Units held, up to 18 decimals. ${DECIMAL}`),
      costBasis: z.string().optional().describe(`Total amount invested. ${DECIMAL}`),
      feesTotal: z.string().optional().describe(`Total fees paid on the line. ${DECIMAL}`),
      entryDate: z
        .string()
        .optional()
        .describe('Day the purchase entered the portfolio, YYYY-MM-DD. Send it.'),
      occurrence: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe('Rank among identical purchases of that day. 1 by default.'),
    }),
  },
  async ({ accountId, ...body }) =>
    ok(await call('POST', `/v1/accounts/${encodeURIComponent(accountId)}/holdings`, body)),
);

server.registerTool(
  'reconcile_transactions',
  {
    description:
      'Dry run before importing: compares a batch of canonical transactions against the' +
      ' account WITHOUT writing. Returns new/duplicate/deleted/relabeled counts, date range,' +
      ' inflow/outflow totals and suggested questions to ask the user. Call this first,' +
      ' resolve the questions with the user, then call import_transactions.' +
      ' It answers about the batch you sent and never about what the account already holds:' +
      ' no stored label, no stored amount, no count of what is in there. `flagged` names at' +
      ' most 20 of YOUR lines this account already holds or holds a gravestone for, and' +
      ' `fuzzy` at most 20 of YOUR lines matching an existing entry on date and amount under' +
      ' a different label. The counters beside them are the totals. A key without' +
      ' transactions:read gets neither `fuzzy`, `relabeled` nor the overlap question.' +
      BATCH,
    inputSchema: z.strictObject({
      accountId: ACCOUNT_ID,
      transactions: z.array(transactionSchema),
    }),
  },
  async ({ accountId, transactions }) =>
    ok(await call('POST', '/v1/import/reconcile', { accountId, transactions })),
);

server.registerTool(
  'import_transactions',
  {
    description:
      'Import canonical transactions into an account. Deduplicated automatically; returns' +
      ' imported/skipped/duplicates counts. Prefer calling reconcile_transactions first to' +
      ' surface duplicates and questions for the user.' +
      ' Deduplication is exact: same day, same amount, same label folded for case and' +
      ' spacing. A line the user reworded between two extractions of the same statement is' +
      ' NOT recognised and lands twice — reconcile_transactions is what sees those, under' +
      ' `fuzzy`.' +
      BATCH,
    inputSchema: z.strictObject({
      accountId: ACCOUNT_ID,
      transactions: z.array(transactionSchema),
    }),
  },
  async ({ accountId, transactions }) =>
    ok(await call('POST', '/v1/import', { accountId, transactions })),
);

await server.connect(new StdioServerTransport());

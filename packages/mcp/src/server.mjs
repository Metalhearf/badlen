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
 *   claude mcp add badlen -e BADLEN_API_KEY=sk_..., node /abs/path/packages/mcp/src/server.mjs
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const BASE = (process.env.BADLEN_URL || 'http://localhost:8080').replace(/\/$/, '');
const API_KEY = process.env.BADLEN_API_KEY;

async function call(method, path, body) {
  if (!API_KEY) throw new Error('BADLEN_API_KEY is not set');
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${text}`);
  return text ? JSON.parse(text) : null;
}

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });

// Account types Badlen accepts (kept in sync with packages/shared ACCOUNT_TYPES).
// This list is a z.enum below, so a name missing here is a name create_account refuses
// before the request is even made: a model asking for an account of that type gets a
// schema error from this process, while the same body posted by hand to POST /v1/accounts
// goes through. This package carries no test of its own, so the two lists are held equal
// from the other end, in packages/shared/src/account-type-copies.test.ts.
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

// Every amount this server sends is a decimal string, never a JSON number: a number
// is a double by the time the API reads it, and a quantity of coins loses its last
// digits on the way in. The API refuses a JSON number outright, so this is not merely
// the better of two accepted forms: it is the only accepted form.
const DECIMAL = 'Decimal string, dot decimal separator, no thousands separator';

const transactionSchema = z.object({
  date: z.string().describe('ISO date YYYY-MM-DD'),
  amount: z.string().describe('Signed decimal string, negative = money out, dot decimal'),
  label: z.string(),
  currency: z.string().length(3).optional(),
  fee: z.string().optional().describe('Non-negative decimal string'),
  tax: z.string().optional().describe('Non-negative decimal string'),
  category: z.string().optional(),
});

const server = new McpServer({ name: 'badlen', version: '0.0.0' });

// Appended to every tool that returns a money total. A line whose price could not be
// fetched (Yahoo, CoinGecko or the chain explorer unreachable) weighs zero in these
// figures, so an outage looks exactly like a portfolio that shrank. The payload says
// which case it is; a caller that ignores it would state a wrong number as a fact.
const FRESHNESS =
  ' The payload carries a `pricing` block: pricedHoldings, unpricedHoldings and asOf' +
  ' (the OLDEST price date the figures rest on). When unpricedHoldings > 0 the totals' +
  ' are understated by those lines and must be reported as incomplete, not as the' +
  ' current value. Say how old asOf is when it is not today. The block also carries' +
  ' foreignCurrency: currencies some of the missing lines are quoted in. Nothing here' +
  ' converts money, so those lines can never be valued and no refresh will change it;' +
  ' say so rather than suggesting a retry.';

server.tool(
  'list_accounts',
  'List the accounts (id, name, type, value) to know where to import.' + FRESHNESS,
  {},
  async () => ok(await call('GET', '/v1/accounts')),
);

server.tool('get_net_worth', 'Net worth and allocation by asset class.' + FRESHNESS, {}, async () =>
  ok(await call('GET', '/v1/net-worth')),
);

// Appended to the tools whose figures are computed from dated buy/sell lots. Nothing
// in the product writes a lot, so a reader who typed their lines by hand has none and
// the server answers null rather than zero: a zero would state that nothing was ever
// paid in, which turns the whole value of the portfolio into a gain.
const LOTS =
  ' Money-in figures rest on dated buy/sell lots. When they are null, the amount is' +
  ' UNKNOWN and must never be reported as zero or inferred from the value.';

server.tool(
  'get_positions',
  'Holdings by security with latent/realized gains.' + FRESHNESS + LOTS,
  {},
  async () => ok(await call('GET', '/v1/positions')),
);

server.tool(
  'create_account',
  'Create an account to import into. For a crypto_wallet, pass chain + address to track the balance live. Returns the created account (with its id).',
  {
    name: z.string(),
    type: z.enum(ACCOUNT_TYPES),
    institution: z.string().optional(),
    chain: z.enum(['BTC', 'ETH']).optional().describe('For crypto_wallet accounts'),
    address: z.string().optional().describe('Crypto address, with chain'),
  },
  async (args) => ok(await call('POST', '/v1/accounts', args)),
);

server.tool(
  'set_balance',
  'Set the balance of a manual account (checking, savings, real_estate value, loan outstanding). Dated; defaults to today.',
  {
    accountId: z.string(),
    balance: z.string().describe(`Balance in euros (a loan outstanding is positive). ${DECIMAL}`),
    date: z.string().optional().describe('ISO date YYYY-MM-DD, defaults to today'),
  },
  async ({ accountId, balance, date }) =>
    ok(await call('POST', `/v1/accounts/${accountId}/balance`, { balance, date })),
);

server.tool(
  'add_holding',
  'Add an ETF/fund line to an account by ISIN (price resolved automatically). Optional cost basis and fees.',
  {
    accountId: z.string(),
    isin: z.string().length(12),
    quantity: z.string().describe(`Units held, up to 18 decimals. ${DECIMAL}`),
    costBasis: z.string().optional().describe(`Total amount invested. ${DECIMAL}`),
    feesTotal: z.string().optional().describe(`Total fees paid on the line. ${DECIMAL}`),
  },
  async ({ accountId, ...body }) =>
    ok(await call('POST', `/v1/accounts/${accountId}/holdings`, body)),
);

server.tool(
  'reconcile_transactions',
  'Dry run before importing: compares a batch of canonical transactions against the account WITHOUT writing. Returns new/duplicate/relabeled counts, date range, inflow/outflow totals, the account context (existing count, last date) and suggested questions to ask the user. Call this first, resolve the questions with the user, then call import_transactions.',
  {
    accountId: z.string(),
    transactions: z.array(transactionSchema),
  },
  async ({ accountId, transactions }) =>
    ok(await call('POST', '/v1/import/reconcile', { accountId, transactions })),
);

server.tool(
  'import_transactions',
  'Import canonical transactions into an account. Deduplicated automatically; returns imported/skipped/duplicates counts. Prefer calling reconcile_transactions first to surface duplicates and questions for the user.',
  {
    accountId: z.string(),
    transactions: z.array(transactionSchema),
  },
  async ({ accountId, transactions }) =>
    ok(await call('POST', '/v1/import', { accountId, transactions })),
);

await server.connect(new StdioServerTransport());

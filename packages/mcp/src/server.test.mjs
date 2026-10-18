import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { ACCOUNT_TYPES, TRANSACTION_TYPES } from '@badlen/shared';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

/**
 * The first suite this package has ever had, and the reason it needs one is in what it
 * found: a `claude mcp add` line with a comma where `--` belongs, a wrong address
 * answering "fetch failed" and nothing else, an `Accept-Language` the API grew for key
 * holders and this one key holder never sent, and schemas so loose that a mistyped
 * argument vanished on the way through.
 *
 * None of that is reachable by reading the file as text, which is what the two existing
 * checks elsewhere do (`mcp-surface.test.ts` holds the routes and scopes,
 * `account-type-copies.test.ts` holds one enum). So this one STARTS the server, over
 * stdio, exactly as a Claude client does, and points it at a stand-in API of a dozen
 * lines that records what arrives. What it proves is behaviour: what the model is told,
 * and what Badlen receives.
 */

/** The stand-in Badlen: answers 200 with an echo, and keeps every request it was sent. */
function stubApi() {
  const received = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  return { server, received };
}

/**
 * What a call answers, as the model reads it: the text of the result, whether the result
 * is a success or a refusal. The SDK hands a refusal back as content with `isError` set
 * rather than throwing, which is the whole point — the model is meant to read it.
 */
async function answer(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  return { text: result.content.map((part) => part.text).join('\n'), isError: result.isError };
}

/** A client talking to a freshly spawned server.mjs, the way Claude Code talks to it. */
async function connect(env) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [new URL('./server.mjs', import.meta.url).pathname],
    env: { PATH: process.env.PATH, ...env },
  });
  const client = new Client({ name: 'badlen-tests', version: '0' });
  await client.connect(transport);
  return client;
}

/**
 * The registration line at the top of the file, which is the first thing anyone opening
 * it reads and the one claim here no running server can check.
 *
 * It carried a comma where `--` belongs. Pasted as printed, the shell hands the API key a
 * trailing comma and every tool answers 401 — whose documented meaning, "the key is
 * absent, unknown, revoked or expired", sends the reader looking in the wrong place
 * entirely. The README and the documentation site both print it correctly; only the
 * source did not, and nothing read the source.
 */
describe('the registration line this file prints', () => {
  const header = readFileSync(new URL('./server.mjs', import.meta.url), 'utf8').slice(
    0,
    /** The docblock, which is where the line lives. */ 2000,
  );
  const line = /claude mcp add badlen .*/.exec(header)?.[0];

  it('separates the options from the command with --, never a comma', () => {
    expect(line, 'the `claude mcp add` line moved or was reworded').toBeTruthy();
    expect(line).toContain(' -- node ');
    expect(line).not.toMatch(/,\s*node /);
  });
});

describe('the Badlen MCP server, started and driven over stdio', () => {
  let api;
  let client;
  let base;

  beforeAll(async () => {
    api = stubApi();
    await new Promise((resolve) => api.server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${api.server.address().port}`;
    client = await connect({ BADLEN_URL: base, BADLEN_API_KEY: 'sk_test', LANG: 'en_US.UTF-8' });
  });

  afterAll(async () => {
    await client?.close();
    await new Promise((resolve) => api.server.close(resolve));
  });

  it('offers the eight tools the README names, each with a strict schema', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'list_accounts',
      'get_net_worth',
      'get_positions',
      'create_account',
      'set_balance',
      'add_holding',
      'reconcile_transactions',
      'import_transactions',
    ]);
    // Strict, every one: an argument this server does not declare has to come back as an
    // error the model can read. The published schema is where a client sees that.
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
    }
  });

  it('holds its two copied enums equal to the shared lists', async () => {
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(byName.create_account.inputSchema.properties.type.enum).toEqual([...ACCOUNT_TYPES]);
    const line = byName.import_transactions.inputSchema.properties.transactions.items;
    expect(line.properties.type.enum).toEqual([...TRANSACTION_TYPES]);
    // And the two fields the canonical schema has always taken are reachable at last.
    expect(Object.keys(line.properties)).toContain('counterparty');
    // The field the schema no longer carries is not offered either: how an operation is
    // filed is the application's own work, and a tool that took a category and wrote none
    // told its caller it had done something it had not.
    expect(Object.keys(line.properties)).not.toContain('category');
  });

  it('offers the two fields that make a purchase replayable', async () => {
    const { tools } = await client.listTools();
    const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
    // The route names a purchase by its entry day and, for a real second identical one
    // on that day, by its rank. A schema that omitted either would leave a client
    // refused on the second call for a security the account already holds, with no way
    // of its own to say which case it is in.
    const holding = Object.keys(byName.add_holding.inputSchema.properties);
    expect(holding).toContain('entryDate');
    expect(holding).toContain('occurrence');
  });

  it('forwards the call with the bearer key and the reader language', async () => {
    api.received.length = 0;
    await answer(client, 'set_balance', {
      accountId: 'acc-1',
      balance: '1234.56',
      date: '2026-01-02',
    });
    expect(api.received).toHaveLength(1);
    const [req] = api.received;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/api/v1/accounts/acc-1/balance');
    expect(req.headers.authorization).toBe('Bearer sk_test');
    // The header the controller grew for key holders, which this one never sent: without
    // it an English reader's assistant relays French refusals.
    expect(req.headers['accept-language']).toBe('en');
    expect(JSON.parse(req.body)).toEqual({ balance: '1234.56', date: '2026-01-02' });
  });

  /**
   * The argument that used to choose the route.
   *
   * `accountId` is interpolated into the path, and it comes from a model this server
   * exists to point at untrusted statements: with `../../auth/demo#` the request left for
   * POST /api/auth/demo, which is public, ignored the key entirely and answered with the
   * demonstration profile and a session. The four payloads below are the ones that were
   * reproduced; what the case really holds is that nothing left this process at all.
   */
  it('refuses an accountId that would pick the route, before anything is sent', async () => {
    api.received.length = 0;
    const reshapes = [
      '../../auth/demo#',
      '../..',
      '../../import#',
      '../../../../internal/metrics#',
    ];
    for (const accountId of reshapes) {
      const balance = await answer(client, 'set_balance', { accountId, balance: '1.00' });
      expect(balance.isError, accountId).toBe(true);
      expect(balance.text, accountId).toContain('accountId');
      const holding = await answer(client, 'add_holding', {
        accountId,
        isin: 'ZZTESTETF018',
        quantity: '1',
      });
      expect(holding.isError, accountId).toBe(true);
      // The two import tools carry the id in the body rather than in the path, and are
      // held to the same shape: a value no route can be built from is not a value to
      // send on either.
      const batch = await answer(client, 'reconcile_transactions', { accountId, transactions: [] });
      expect(batch.isError, accountId).toBe(true);
    }
    expect(api.received).toHaveLength(0);
  });

  it('refuses an argument it does not declare, in words the model can act on', async () => {
    api.received.length = 0;
    const refusal = await answer(client, 'create_account', {
      name: 'Compte',
      type: 'checking',
      currency: 'USD',
    });
    expect(refusal.isError).toBe(true);
    expect(refusal.text).toContain('currency');
    // And nothing was forwarded: the refusal is this process's, before the wire. The
    // route would have turned that account down with a sentence of its own; the bridge
    // used to turn the refusal into a silent success, in euros.
    expect(api.received).toHaveLength(0);
  });

  it('names the address it tried when nothing answers there', async () => {
    // A port nobody listens on, which is the first failure of the whole path: a reader
    // following the documentation when it named the wrong one met exactly this.
    const lost = await connect({ BADLEN_URL: 'http://127.0.0.1:1', BADLEN_API_KEY: 'sk_test' });
    const refusal = await answer(lost, 'list_accounts', {});
    expect(refusal.isError).toBe(true);
    expect(refusal.text).toContain('http://127.0.0.1:1');
    expect(refusal.text).toContain('BADLEN_URL');
    await lost.close();
  });

  it('says so when the key is missing, rather than failing at the wire', async () => {
    const keyless = await connect({ BADLEN_URL: base });
    const refusal = await answer(keyless, 'list_accounts', {});
    expect(refusal.isError).toBe(true);
    expect(refusal.text).toContain('BADLEN_API_KEY');
    await keyless.close();
  });
});

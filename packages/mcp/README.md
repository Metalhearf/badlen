# @badlen/mcp

An MCP server that exposes Badlen read + import tools. Drive it from **Claude Code**
or **Claude Desktop**: your Claude client reads your statements and calls these tools,
so the model inference runs on your Claude subscription. Badlen itself never calls the
Anthropic API (no API key needed on the server side).

## How it works

```
Your statements ──▶ Claude Code / Desktop (your subscription) ──▶ MCP tools ──▶ Badlen /api/v1
                     reads + extracts                              import_transactions      dedup + store
```

The server is a thin stdio bridge over the scoped-API-key surface (`/api/v1`). It holds
no model; it just forwards calls to your running Badlen instance.

Every route it forwards to is written down in the documentation site's
[REST API reference](https://docs.badlen.fr/automation/api-reference/),
generated from the controller rather than typed by hand, so a tool that stops working
can be checked against what the route actually accepts today.

## Prerequisites

1. A running Badlen instance, and the address you reach it on. A stack installed from the
   repository's `docker-compose.yml` publishes the app on `WEB_PORT`, `8080` by default, which
   is where this server looks when `BADLEN_URL` is unset. A development checkout started with
   `pnpm dev` serves the API on `3001` instead, so that one needs `BADLEN_URL` set.
2. A Badlen API key from **Settings > Access**, with the scopes the eight tools below need:
   `accounts:read`, `dashboard:read`, `positions:read`, `accounts:write`, `transactions:write`.
   A key short of one of them does not fail at registration: the tool that needs it answers `403`
   when Claude calls it, and the others keep working.
3. `pnpm install` at the repo root (pulls the MCP SDK).

## Environment

| Var              | Default                 | Meaning                    |
| ---------------- | ----------------------- | -------------------------- |
| `BADLEN_URL`     | `http://localhost:8080` | Base URL of the Badlen API |
| `BADLEN_API_KEY` | (required)              | The scoped API key         |

## Register with Claude Code

```bash
claude mcp add badlen \
  -e BADLEN_URL=http://localhost:8080 \
  -e BADLEN_API_KEY=sk_your_key \
  -- node /absolute/path/to/packages/mcp/src/server.mjs
```

## Register with Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "badlen": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp/src/server.mjs"],
      "env": {
        "BADLEN_URL": "http://localhost:8080",
        "BADLEN_API_KEY": "sk_your_key"
      }
    }
  }
}
```

## Tools

- `list_accounts`: accounts (id, name, type, value) so Claude knows where to import.
- `get_net_worth`: net worth + allocation.
- `get_positions`: holdings by security.
- `create_account`: create an account to import into (crypto_wallet: pass chain + address).
- `set_balance`: set a manual account balance (checking, savings, real-estate value, loan outstanding), dated. One balance per account per day: a second call for the same day replaces the first.
- `add_holding`: add a purchase of an ETF/fund by ISIN (price resolved automatically), with optional cost basis. Buying more of a security the account already holds is written as a further line. Send `entryDate`: a purchase is named by its entry day, quantity, cost and fees, so the same call arriving twice writes one line and answers with the line already there. Without it, on a security the account already holds, the call is refused and names the lines in place. A real second identical purchase on one day is declared with `occurrence: 2`, which needs a key with `positions:read`.
- `reconcile_transactions`: dry run before importing: compares a batch against the account without writing, and returns new/duplicate/relabeled counts, date range, totals and questions to raise with you (the relabeled lines and the overlap with what is stored only to a key that can read operations). It answers about the batch it was sent: it neither echoes it back nor says what the account already holds.
- `import_transactions`: import canonical transactions into an account (deduplicated).

## Usage

`get_positions` carries names nobody on your side wrote: a token sent to a watched wallet names
itself, and that name reaches the model, cut to 64 characters. Leave the four write tools
(`create_account`, `set_balance`, `add_holding`, `import_transactions`) asking for approval on each
call.

In your Claude client: point it at your statement files and ask, for example, "import
these bank statements into Badlen". Claude reads them, normalizes the operations,
calls `reconcile_transactions` to preview duplicates and raise any questions with you,
then calls `import_transactions`. Duplicates are skipped automatically, so re-running is safe,
for operations and, as long as it carries `entryDate`, for a purchase too.

Send a statement as **one call**. Duplicate detection does not cross calls: two identical
operations on one day are told apart by their rank inside the batch, so a statement split over
several calls loses one of each identical pair. A batch with a bad line is refused whole, and the
refusal names the line by its rank and says what is wrong with it; nothing is written, so the lines
can be corrected and the same batch sent again.

## Tests

`pnpm --filter @badlen/mcp test` starts this server over stdio against a stand-in API and reads
what the model is told: the eight tools, their strict schemas, the headers a call carries, and the
sentences a refusal and an unreachable address answer with.

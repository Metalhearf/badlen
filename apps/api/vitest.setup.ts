/**
 * Placeholder environment for the API's test suite, applied before any test file is
 * imported.
 *
 * A few modules validate the environment while they are being *loaded* rather than
 * when something calls them. `app.module.ts` is the one that matters:
 * `ConfigModule.forRoot({ validate: validateEnv })` runs as the decorator is
 * evaluated, so a bare `import { AppModule }` at the top of a test file is enough to
 * make `configuration.ts` throw when DATABASE_URL, JWT_ACCESS_SECRET or
 * SECRET_ENCRYPTION_KEY are absent. `throttling.test.ts` imports it for exactly one
 * reason — to read the module's provider list off its metadata. It opens no
 * connection and needs no database; it just cannot be imported unless one is *named*.
 *
 * Those three variables live in `apps/api/.env`, which is gitignored. They exist on
 * every development machine and nowhere else, which is how the suite stayed green
 * everywhere it was run by hand while every GitHub run was red: the `check` job has
 * no `.env`, and being unit tests it has no business carrying database credentials
 * either. A fresh clone is the same machine as the runner in this respect.
 *
 * Hence the values here rather than three lines of `env:` in the workflow. The CI
 * file goes on saying something true — the unit suite needs no database — and the
 * suite runs on a clone that has not been configured yet.
 *
 * `??=` throughout, never `=`: a value already in the environment wins. Nothing below
 * overwrites what a developer has exported, so the `*.live.test.ts` family (which
 * reads LIVE_DB_URL) and any hand-run command behave exactly as before.
 */

// Port 1 is IANA-reserved and below 1024, so binding it needs root: nothing is
// listening there, here or on any other machine. That is the whole point of picking
// it. The port a real PostgreSQL uses must never appear in this file — a placeholder
// that happens to be reachable turns "these tests need no database" into "these tests
// quietly wrote to yours".
process.env.DATABASE_URL ??= 'postgresql://nobody:nobody@127.0.0.1:1/nowhere?schema=public';

// Sixteen characters minimum, per the schema, and it says what it is.
process.env.JWT_ACCESS_SECRET ??= 'test-only-jwt-secret-not-a-real-one';

// Thirty-two zero bytes, base64-encoded: the shape AES-256-GCM demands, and a value
// nobody can mistake for a key worth keeping.
process.env.SECRET_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

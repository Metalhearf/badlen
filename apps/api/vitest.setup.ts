/**
 * Placeholder environment for the API's test suite, applied before any test file is
 * imported.
 *
 * A few modules validate the environment while they are being loaded rather than when
 * something calls them: `ConfigModule.forRoot({ validate: validateEnv })` runs as the
 * decorator is evaluated, so a bare `import { AppModule }` is enough to make
 * `configuration.ts` throw when the three variables below are absent. A test reading the
 * module's provider list off its metadata opens no connection and needs no database; it
 * just cannot import the module unless one is named.
 *
 * Those variables live in `apps/api/.env`, which is gitignored, so they exist on a
 * development machine and on no runner. A unit suite has no business carrying database
 * credentials either, which is why the placeholders are here rather than in the workflow.
 *
 * `??=` throughout, never `=`: a value already in the environment wins, so the
 * `*.live.test.ts` family and any hand-run command behave as before.
 */

// Port 1 is IANA-reserved and below 1024, so nothing is listening there on any machine.
// The port a real PostgreSQL uses must never appear in this file: a placeholder that
// happens to be reachable turns "these tests need no database" into "these tests quietly
// wrote to yours".
process.env.DATABASE_URL ??= 'postgresql://nobody:nobody@127.0.0.1:1/nowhere?schema=public';

// Sixteen characters minimum, per the schema, and it says what it is.
process.env.JWT_ACCESS_SECRET ??= 'test-only-jwt-secret-not-a-real-one';

// Thirty-two zero bytes, base64-encoded: the shape AES-256-GCM demands, and a value
// nobody can mistake for a key worth keeping.
process.env.SECRET_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

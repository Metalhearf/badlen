/**
 * Placeholder environment for the API's test suite, applied before any test file is
 * imported: `ConfigModule.forRoot({ validate: validateEnv })` runs at import, so a bare
 * `import { AppModule }` throws without these. `??=` so a real value (live suites) wins.
 */

// Port 1: nothing listens there, so a test that touches the database fails instead of
// writing to a real one.
process.env.DATABASE_URL ??= 'postgresql://nobody:nobody@127.0.0.1:1/nowhere?schema=public';

process.env.JWT_ACCESS_SECRET ??= 'test-only-jwt-secret-not-a-real-one';

// Thirty-two zero bytes, the shape AES-256-GCM demands.
process.env.SECRET_ENCRYPTION_KEY ??= 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

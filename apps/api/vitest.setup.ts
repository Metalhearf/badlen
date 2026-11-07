/**
 * Placeholder environment for the API's test suite, applied before any test file is
 * imported: `ConfigModule.forRoot({ validate: validateEnv })` runs at import, so a bare
 * `import { AppModule }` throws without these. `??=` so a real value (live suites) wins.
 */

// Port 1: nothing listens there, so a test that touches the database fails instead of
// writing to a real one.
process.env.DATABASE_URL ??= 'postgresql://nobody:nobody@127.0.0.1:1/nowhere?schema=public';

process.env.JWT_ACCESS_SECRET ??= 'test-only-jwt-secret-not-a-real-one';

// Thirty-two bytes, the shape AES-256-GCM demands; one byte repeated is refused at boot.
process.env.SECRET_ENCRYPTION_KEY ??= Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString(
  'base64',
);

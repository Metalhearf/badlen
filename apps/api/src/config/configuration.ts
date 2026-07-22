import { z } from 'zod';

/**
 * Environment schema. Validated at boot so the app fails fast on misconfiguration.
 * SECRET_ENCRYPTION_KEY must be 32 bytes, base64-encoded (AES-256-GCM key).
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(7),
  SECRET_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes base64-encoded'),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_SECURE: z.coerce.boolean().default(false),
  // Self-host toggle: set to false to close public sign-ups once your account exists.
  REGISTRATION_ENABLED: z.coerce.boolean().default(true),
  // Optional free CoinGecko Demo key; raises rate limits for price lookups.
  COINGECKO_DEMO_KEY: z.string().optional(),
  // Optional free OpenFIGI key; raises ISIN->ticker mapping rate limits.
  OPENFIGI_API_KEY: z.string().optional(),
  // Seed a read-only demonstration account with sample data on boot (public demos).
  DEMO_SEED_ENABLED: z.coerce.boolean().default(false),
});

export type AppConfig = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): AppConfig {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

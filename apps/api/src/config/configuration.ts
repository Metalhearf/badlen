import { z } from 'zod';
import { LOCALES } from '@badlen/shared';

/**
 * Parse a boolean from an env string. IMPORTANT: `z.coerce.boolean()` is wrong for
 * env vars because it uses `Boolean(value)`, so the string "false" (non-empty) is
 * truthy -> true. Here only "1/true/yes/on" (case-insensitive) is true; anything
 * else, including "false" and "0", is false. Absent falls back to `def`.
 */
const envBool = (def: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (v === undefined) return def;
      if (typeof v === 'boolean') return v;
      return ['1', 'true', 'yes', 'on'].includes(v.trim().toLowerCase());
    });

/**
 * One sentence for every way TRUSTED_PROXY_HOPS can be wrong, because they are all the
 * same mistake read differently: `true` (the neighbouring toggles take that), a port
 * pasted from another line, a negative number. Zod would otherwise answer "received
 * NaN" for the first and "Too big" for the second, and neither says what the variable
 * is counting.
 */
const HOPS_MESSAGE =
  'is not a whole number of proxies between 0 and 4. It counts the reverse proxies ' +
  'standing in front of the app, not a port and not a yes/no: 0 for none, 1 for a ' +
  'single nginx or Caddy';

/**
 * The shape of a value written to be replaced, which is not a secret however long it is.
 *
 * `apps/api/.env.example` shipped `JWT_ACCESS_SECRET=change-me-access-secret` for a
 * while: 23 characters, so the length floor below passed it. An operator who filled in
 * the one variable the first refusal named then signed every session of their instance
 * with a value anyone can read off the repository, and a token forged with it names
 * whichever account it likes. A floor that accepts a published value is not a floor.
 */
const PLACEHOLDER = /^(change[-_ ]?me|replace[-_ ]?with|your[-_ ]|example|placeholder|todo)/i;

/**
 * Environment schema. Validated at boot so the app fails fast on misconfiguration.
 * SECRET_ENCRYPTION_KEY must be 32 bytes, base64-encoded (AES-256-GCM key).
 *
 * The three secrets ship empty in `.env.example` rather than pre-generated, so an empty
 * value is the ordinary first-start mistake and not an exotic one. Each refusal
 * therefore carries the command that fills the line: `validateEnv` prints the variable
 * name from the issue path, and the message finishes the sentence. Nobody should have to
 * find the README to get past a boot failure.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  // The compose file interpolates POSTGRES_PASSWORD into this URL without escaping
  // it, so a password holding a character a URL gives a meaning to (`/`, `?`, `#`)
  // produces a string no client can parse. Say which variable to look at rather than
  // leaving the reader with the driver's own "invalid port number".
  DATABASE_URL: z
    .string()
    .min(
      1,
      'is empty. The compose file builds it from POSTGRES_PASSWORD, which ships empty ' +
        'in .env.example: set it with `openssl rand -hex 24`',
    )
    .refine(
      (v) => URL.canParse(v),
      'is not a valid connection URL. A password holding / ? or # has to be ' +
        'percent-encoded, or chosen without them (POSTGRES_PASSWORD in .env)',
    ),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'is empty or shorter than 16 characters. Set it in .env with `openssl rand -hex 32`')
    .refine(
      (v) => !PLACEHOLDER.test(v),
      'is a placeholder this repository publishes, so it is public rather than secret. ' +
        'Set it in .env with `openssl rand -hex 32`',
    ),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(7),
  SECRET_ENCRYPTION_KEY: z
    .string()
    .refine(
      (v) => Buffer.from(v, 'base64').length === 32,
      'must be 32 bytes base64-encoded. Set it in .env with `openssl rand -base64 32`',
    ),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  // Directory holding the compiled SPA. Absent means "look next to the compiled API"
  // (see static/spa.ts), which is where the container puts it; in development no
  // build is there and Vite serves the app instead.
  WEB_DIST: z.string().optional(),
  COOKIE_SECURE: envBool(false),
  // How many reverse proxies of yours stand between a reader and this process. 0, the
  // default, means none: the rate limiter counts the address the connection comes from,
  // which is the only address that cannot be claimed. A positive value is a declaration
  // that this many proxies are in front and that their `X-Forwarded-For` may be trusted;
  // common/throttling.ts says which address of that chain it then reads, and why the
  // declaration has to come from the operator rather than from the header. An empty
  // value reads as 0; anything that is not a whole number between 0 and 4 refuses the
  // boot, since a port number pasted here would otherwise quietly share one budget.
  TRUSTED_PROXY_HOPS: z.coerce
    .number({ error: HOPS_MESSAGE })
    .int(HOPS_MESSAGE)
    .min(0, HOPS_MESSAGE)
    .max(4, HOPS_MESSAGE)
    .default(0),
  // Self-host toggle: set to false to close public sign-ups once your account exists.
  REGISTRATION_ENABLED: envBool(true),
  // Optional free CoinGecko Demo key; raises rate limits for price lookups.
  COINGECKO_DEMO_KEY: z.string().optional(),
  // Optional free OpenFIGI key; raises ISIN->ticker mapping rate limits.
  OPENFIGI_API_KEY: z.string().optional(),
  // The mail server a reset link is sent through, and the fallback half of that
  // configuration: Settings -> Administration stores its own and wins over these from
  // the moment it is first saved, the same precedence REGISTRATION_ENABLED and
  // DEMO_SEED_ENABLED already follow. Leave SMTP_HOST empty and this instance sends
  // nothing, which is the default: the link goes to the log as it always did.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  // Implicit TLS from the first byte, which is what port 465 expects. Left false, the
  // client upgrades with STARTTLS when the server offers it, which is 587.
  SMTP_SECURE: envBool(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  // The From: address. Falls back to SMTP_USER, which on most providers is the mailbox.
  SMTP_FROM: z.string().optional(),
  // Seed a read-only demonstration account with sample data on boot (public demos).
  // Fallback only: the admin-tunable AppSetting wins once it exists.
  DEMO_SEED_ENABLED: envBool(false),
  // Dev only: wipe and re-seed the demo account on boot so seed changes take effect.
  DEMO_RESEED: envBool(false),
  // The language the demonstration's own data is written in, decided once when the
  // account is seeded. `tools/showcase.mjs` photographs an English instance with `en`.
  DEMO_SEED_LOCALE: z.enum(LOCALES).default('fr'),
});

const SENDER_MESSAGE =
  'is empty while SMTP_HOST is set, and so is SMTP_USER. A message needs a sender: ' +
  'set SMTP_FROM to the address mail leaves from';

/**
 * The one mail variable that cannot be defaulted. A server with nowhere to send from
 * refuses every message at RCPT time, which reads as a broken instance rather than as a
 * missing line, so it is refused here where the variable can be named.
 */
const withMailSender = envSchema.superRefine((env, ctx) => {
  if (env.SMTP_HOST && !env.SMTP_FROM && !env.SMTP_USER) {
    ctx.addIssue({
      code: 'custom',
      path: ['SMTP_FROM'],
      message: SENDER_MESSAGE,
    });
  }
});

export type AppConfig = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): AppConfig {
  const parsed = withMailSender.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

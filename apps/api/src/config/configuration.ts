import { z } from 'zod';
import { LOCALES } from '@badlen/shared';
import { parseProxyAddresses } from '../common/throttling';

/**
 * Parse a boolean from an env string. Not `z.coerce.boolean()`, which makes "false"
 * true. Only "1/true/yes/on" (case-insensitive) is true. Absent falls back to `def`.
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
 * One sentence for every way TRUSTED_PROXY_HOPS can be wrong (`true`, a pasted port, a
 * negative number); Zod's own "received NaN" and "Too big" say nothing about what it counts.
 */
const HOPS_MESSAGE =
  'is not a whole number of proxies between 0 and 4. It counts the reverse proxies ' +
  'standing in front of the app, not a port and not a yes/no: 0 for none, 1 for a ' +
  'single nginx or Caddy';

/**
 * The shape of a value written to be replaced, which is not a secret however long it is:
 * `.env.example` once shipped a 23-character `change-me-access-secret`, which passed the
 * length floor and let anyone forge a session.
 */
const PLACEHOLDER = /^(change[-_ ]?me|replace[-_ ]?with|your[-_ ]|example|placeholder|todo)/i;

/**
 * Environment schema, validated at boot. The three secrets ship empty in `.env.example`,
 * so each refusal carries the command that fills its line; `validateEnv` prefixes the
 * variable name.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(3001),
  // The compose file interpolates POSTGRES_PASSWORD unescaped, so `/`, `?` or `#` in it
  // makes an unparsable URL; name the variable rather than the driver's "invalid port".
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
    )
    .refine(
      (v) => new Set(Buffer.from(v, 'base64')).size > 1,
      'is one byte repeated, which anyone can guess. Set it in .env with `openssl rand -base64 32`',
    ),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  // DNS names this instance answers under besides WEB_ORIGIN's, comma-separated (common/allowed-hosts.ts).
  ALLOWED_HOSTS: z
    .string()
    .default('')
    .transform((raw) =>
      raw
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean),
    ),
  // Directory holding the compiled SPA; absent means next to the compiled API
  // (static/spa.ts).
  WEB_DIST: z.string().optional(),
  COOKIE_SECURE: envBool(false),
  // How many reverse proxies of yours stand in front of this process. 0 counts the
  // connecting address, the only one that cannot be claimed; see common/throttling.ts.
  // An empty value reads as 0; anything outside 0-4 refuses the boot.
  TRUSTED_PROXY_HOPS: z.coerce
    .number({ error: HOPS_MESSAGE })
    .int(HOPS_MESSAGE)
    .min(0, HOPS_MESSAGE)
    .max(4, HOPS_MESSAGE)
    .default(0),
  // Every proxy of yours, the connecting one included, by address or CIDR range,
  // comma-separated: once set, only an entry of this list is believed to be one of yours.
  TRUSTED_PROXY_ADDRESSES: z
    .string()
    .default('')
    .transform((raw, ctx) => {
      try {
        return parseProxyAddresses(raw);
      } catch (err) {
        ctx.addIssue({ code: 'custom', message: (err as Error).message });
        return z.NEVER;
      }
    }),
  // Self-host toggle: set to false to close public sign-ups once your account exists.
  REGISTRATION_ENABLED: envBool(true),
  // Reading a current account through the reader's own Enable Banking application. Off
  // unless the operator turns it on.
  BANK_SYNC_ENABLED: envBool(false),
  // The https page the bank sends the reader back to, registered in that application; it
  // forwards to this instance (site/src/pages/bank-return.astro).
  BANK_SYNC_RELAY_URL: z.url().default('https://badlen.fr/bank-return/'),
  // Optional free CoinGecko Demo key; raises rate limits for price lookups.
  COINGECKO_DEMO_KEY: z.string().optional(),
  // Optional free OpenFIGI key; raises ISIN->ticker mapping rate limits.
  OPENFIGI_API_KEY: z.string().optional(),
  // Fallback for the reset-mail server: Settings -> Administration wins once saved, as
  // with REGISTRATION_ENABLED. No SMTP_HOST: the link goes to the log.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  // Implicit TLS (port 465); false upgrades with STARTTLS (587).
  SMTP_SECURE: envBool(false),
  // Refuse a server that offers no STARTTLS; false only for a local relay that cannot.
  SMTP_REQUIRE_TLS: envBool(true),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  // The From: address. Falls back to SMTP_USER, which on most providers is the mailbox.
  SMTP_FROM: z.string().optional(),
  // Seed the demonstration account (login demo / demo) on boot, for the online demo
  // (apps/demo), the e2e suite and the tools/ sweeps. Ignored in production: see below.
  DEMO_SEED_ENABLED: envBool(false),
  // Dev only: wipe and re-seed the demo account on boot so seed changes take effect.
  DEMO_RESEED: envBool(false),
  // The demo data's language, fixed at seeding. `tools/showcase.mjs` uses `en`.
  DEMO_SEED_LOCALE: z.enum(LOCALES).default('fr'),
});

const SENDER_MESSAGE =
  'is empty while SMTP_HOST is set, and so is SMTP_USER. A message needs a sender: ' +
  'set SMTP_FROM to the address mail leaves from';

/**
 * The one mail variable that cannot be defaulted: a server with no sender refuses every
 * message at RCPT time, which reads as a broken instance.
 */
const withMailSender = envSchema
  .superRefine((env, ctx) => {
    if (env.SMTP_HOST && !env.SMTP_FROM && !env.SMTP_USER) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_FROM'],
        message: SENDER_MESSAGE,
      });
    }
  })
  // A real instance never seeds an account whose password is published, whatever an old
  // .env still says: dropped rather than refused, so that .env still boots.
  .transform((env) =>
    env.NODE_ENV === 'production' ? { ...env, DEMO_SEED_ENABLED: false, DEMO_RESEED: false } : env,
  );

export type AppConfig = z.infer<typeof envSchema>;

/** The start-up warning for an https address whose session cookie still travels in clear. */
export function cookieWarning(cookieSecure: boolean, origin: string): string | undefined {
  if (cookieSecure || URL.parse(origin)?.protocol !== 'https:') return undefined;
  return (
    `PUBLIC_URL is "${origin}" but COOKIE_SECURE is false, so the session cookie is also ` +
    'sent over plain HTTP. Set COOKIE_SECURE=true once every reader comes in through HTTPS.'
  );
}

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

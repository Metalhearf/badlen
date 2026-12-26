import { randomBytes } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SettingsService } from '../settings/settings.service';
import { emptyDatabase } from '../common/test-db';
import { DB } from '../prisma/db';
import { validateEnv } from '../config/configuration';
import { localeContext } from '../common/request-locale';

/**
 * Which address a session is recorded under, asked of a running server.
 *
 * The screen this feeds, Settings then Security, is the only one that shows a reader
 * who is signed in as them, so an address on it that the party signing in chose makes
 * that screen worse than absent: an intrusion wearing the owner's own address reads as
 * the owner. Until this suite, the recorded address was the first hop of
 * `X-Forwarded-For`, which is the one entry of the chain nobody but the client writes.
 *
 * Over HTTP rather than by calling the reading directly, because half of what has to
 * hold is express's own: with no `trust proxy` set, `req.ip` is the socket's address and
 * not the header's, and a test that fabricated a request object would pass while the
 * server handed the header straight back.
 *
 * Two applications, differing only in the operator's declaration, since the whole
 * mechanism is that declaration: without it no header is read at all, and with it the
 * chain is read from the end a trusted proxy writes.
 *
 * That nothing else in the API reads the chain is `badlen/trusted-ip` in
 * tools/eslint-rules. It was a walk of the sources here, matching the header between a
 * single or a double quote: a second, first-hop reading added to auth.controller.ts with
 * backticks passed all nine cases below.
 */

/** What a proxy of the operator's does: append the address it received from. */
const proxyAppends = (chain: string) => ({ 'x-forwarded-for': chain });

/** A stranger's own machine, and the address they would rather the screen showed. */
const INTRUDER = '198.51.100.66';
const OWNERS_LAPTOP = '203.0.113.4';
/** What a single trusted nginx would have appended for a genuine outside reader. */
const READER_AS_SEEN_BY_NGINX = '203.0.113.7';

interface Stack {
  base: string;
  /** The `ip` argument every session created on this application was stored with. */
  recorded: (string | undefined)[];
  close: () => Promise<void>;
}

async function startStack(hops: number, proxies = '172.18.0.0/16, 127.0.0.1'): Promise<Stack> {
  const recorded: (string | undefined)[] = [];
  const auth = {
    proveLogin: () =>
      Promise.resolve({ user: { id: 'u-1', username: 'owner' }, passwordHash: 'h' }),
    signIn: (_proved: unknown, _userAgent?: string, ip?: string) => {
      recorded.push(ip);
      return Promise.resolve({
        accessToken: 'a',
        refreshToken: 'r',
        refreshExpiresAt: new Date(0),
      });
    },
    register: () => Promise.resolve({ id: 'u-1', username: 'owner' }),
    issueTokens: (_userId: string, _userAgent?: string, ip?: string) => {
      recorded.push(ip);
      return Promise.resolve({
        accessToken: 'a',
        refreshToken: 'r',
        refreshExpiresAt: new Date(0),
      });
    },
  };
  // No AppSetting rows, so every toggle falls back to its environment default, which
  // leaves sign-up open. Nothing here reads any other table.
  const { db } = await emptyDatabase();

  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [
          () =>
            validateEnv({
              DATABASE_URL: 'postgresql://badlen:secret@db:5432/badlen?schema=public',
              JWT_ACCESS_SECRET: 'x'.repeat(32),
              SECRET_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
              // The declaration under test, spelled the way an operator spells it.
              TRUSTED_PROXY_HOPS: String(hops),
              // The inner proxy of the two-hop stack below, and the loopback every request
              // here connects from, as their operator names them.
              TRUSTED_PROXY_ADDRESSES: proxies,
            }),
        ],
      }),
    ],
    controllers: [AuthController],
    providers: [
      { provide: AuthService, useValue: auth },
      { provide: DB, useValue: db },
      SettingsService,
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  app.use(localeContext());
  app.setGlobalPrefix('api');
  await app.listen(0);
  const { port } = app.getHttpServer().address() as { port: number };
  return { base: `http://127.0.0.1:${port}`, recorded, close: () => app.close() };
}

/** Signs in over the loopback, optionally carrying the headers named. */
async function signIn(stack: Stack, headers: Record<string, string> = {}): Promise<void> {
  const res = await fetch(`${stack.base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ identifier: 'owner', password: 'correct horse' }),
  });
  expect(res.status).toBe(201);
}

describe('with no proxy declared', () => {
  let stack: Stack;

  beforeAll(async () => {
    stack = await startStack(0);
  });
  afterAll(() => stack.close());
  beforeEach(() => {
    stack.recorded.length = 0;
  });

  it('records the connection, not the header the client sent', async () => {
    await signIn(stack, proxyAppends(OWNERS_LAPTOP));
    expect(stack.recorded).toEqual(['::ffff:127.0.0.1']);
  });

  it('records the same address whatever the client puts in the header', async () => {
    await signIn(stack);
    await signIn(stack, proxyAppends(`${OWNERS_LAPTOP}, ${INTRUDER}`));
    await signIn(stack, proxyAppends('not-even-an-address'));
    expect(new Set(stack.recorded)).toEqual(new Set(['::ffff:127.0.0.1']));
  });

  it('records the connection on sign-up too, which is reachable by the same stranger', async () => {
    const res = await fetch(`${stack.base}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...proxyAppends(OWNERS_LAPTOP) },
      body: JSON.stringify({ email: 'a@b.c', username: 'owner', password: 'correct horse' }),
    });
    expect(res.status).toBe(201);
    expect(stack.recorded).toEqual(['::ffff:127.0.0.1']);
  });
});

describe('behind one declared proxy', () => {
  let stack: Stack;

  beforeAll(async () => {
    stack = await startStack(1);
  });
  afterAll(() => stack.close());
  beforeEach(() => {
    stack.recorded.length = 0;
  });

  it('records the reader as the proxy saw them, not the proxy', async () => {
    await signIn(stack, proxyAppends(READER_AS_SEEN_BY_NGINX));
    expect(stack.recorded).toEqual([READER_AS_SEEN_BY_NGINX]);
  });

  /**
   * The heart of it. A stranger who knows the header is read sends one hop of their own
   * before signing in; the trusted proxy then appends what it actually saw, so the entry
   * this reads is the proxy's and the stranger's invention sits to the left of it,
   * unread. What they wrote does not reach the screen, and what does reach it is theirs.
   */
  it('does not let a client choose the address by prepending a hop', async () => {
    await signIn(stack, proxyAppends(`${OWNERS_LAPTOP}, ${READER_AS_SEEN_BY_NGINX}`));
    expect(stack.recorded).toEqual([READER_AS_SEEN_BY_NGINX]);
    expect(stack.recorded).not.toContain(OWNERS_LAPTOP);
  });

  it('is not fooled by a longer forged chain either', async () => {
    const forged = [OWNERS_LAPTOP, '10.0.0.1', '172.16.0.9'].join(', ');
    await signIn(stack, proxyAppends(`${forged}, ${READER_AS_SEEN_BY_NGINX}`));
    expect(stack.recorded).toEqual([READER_AS_SEEN_BY_NGINX]);
  });

  it('records the connection when the chain is shorter than the declaration', async () => {
    // Nothing appended the header: a proxy that does not add it, or something that
    // reached the process around it. There is no vouched-for address to read, so the
    // recording falls back to where the declaration-free instance would have been.
    await signIn(stack);
    expect(stack.recorded).toEqual(['::ffff:127.0.0.1']);
  });

  it('does trust a bare client header, which is what declaring a proxy costs', async () => {
    // Stated rather than hidden, and the same cost the rate limiter's suite names: a
    // positive TRUSTED_PROXY_HOPS asserts both that a proxy is in front and that this
    // process cannot be reached around it. Reached directly, one forged hop is read as
    // the proxy's. docs/src/content/docs/install/behind-a-proxy.mdx carries that condition
    // beside the variable,
    // which is why BIND_ADDRESS=127.0.0.1 belongs with it.
    await signIn(stack, proxyAppends(OWNERS_LAPTOP));
    expect(stack.recorded).toEqual([OWNERS_LAPTOP]);
  });
});

describe('behind two declared proxies with one in front', () => {
  let stack: Stack;

  beforeAll(async () => {
    stack = await startStack(2);
  });
  afterAll(() => stack.close());
  beforeEach(() => {
    stack.recorded.length = 0;
  });

  /**
   * The operator miscounted, and the client is the one who profits: it writes an entry
   * of its own, the single nginx appends what it saw, and the declaration reaches two
   * hops in, which is the client's entry. The address between the two is what refuses
   * it: a second proxy of this instance would be one its operator named, and this one is
   * the reader as nginx saw them.
   */
  it('records the connection rather than the address the client chose', async () => {
    await signIn(stack, proxyAppends(`${OWNERS_LAPTOP}, ${READER_AS_SEEN_BY_NGINX}`));
    expect(stack.recorded).toEqual(['::ffff:127.0.0.1']);
    expect(stack.recorded).not.toContain(OWNERS_LAPTOP);
  });

  it('still reads the reader when both declared proxies are really there', async () => {
    // The same declaration on the stack it describes: an outer proxy appended the inner
    // one's address, which the operator named, so two hops in is the reader.
    await signIn(stack, proxyAppends(`${READER_AS_SEEN_BY_NGINX}, 172.18.0.5`));
    expect(stack.recorded).toEqual([READER_AS_SEEN_BY_NGINX]);
  });
});

describe('behind a proxy the operator left out of the list', () => {
  let stack: Stack;

  beforeAll(async () => {
    stack = await startStack(1, '172.18.0.0/16');
  });
  afterAll(() => stack.close());

  it('records the connection, since only a named proxy may hand over the header', async () => {
    await signIn(stack, proxyAppends(READER_AS_SEEN_BY_NGINX));
    expect(stack.recorded).toEqual(['::ffff:127.0.0.1']);
  });
});

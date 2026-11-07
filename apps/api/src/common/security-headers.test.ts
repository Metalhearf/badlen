import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import compression from 'compression';
import { Controller, Module, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SECURITY_HEADERS, securityHeaders } from './security-headers';
import { spaHandler } from '../static/spa';
import { readSource } from './sources';

/**
 * Headers are a wire property, so this stands up the chain main.ts builds, in the same
 * order (headers, compression, the SPA handler, then a stand-in for the Nest router)
 * and reads what actually comes back. What is worth pinning is that a single
 * middleware covers both halves of the process: the app the browser loads and the API
 * it then calls, including responses the router never reaches.
 *
 * One link of that chain is missing here and gets its own describe at the foot of the
 * file: main.ts mounts two body parsers between the headers and the compression, and
 * they are the only middleware in the process that answers a request by itself. Plain
 * express cannot reproduce that, since `useBodyParser` is a Nest call, so the last
 * describe stands up two real Nest applications instead.
 */
let root: string;
let server: Server;
let base: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'badlen-headers-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>Badlen</title>');
  writeFileSync(join(root, 'assets', 'index-abc123.js'), '// chunk');

  const app = express();
  app.use(securityHeaders());
  app.use(compression());
  app.use(spaHandler(root));
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'Not Found' });
  });

  server = await new Promise<Server>((done) => {
    const s = app.listen(0, '127.0.0.1', () => done(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

function expectTheThree(res: Response): void {
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-frame-options')).toBe('DENY');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
}

/** The policy as a directive map, so a test can read one directive without a regex. */
function policy(res: Response): Record<string, string[]> {
  const header = res.headers.get('content-security-policy');
  expect(header).not.toBeNull();
  return Object.fromEntries(
    header!.split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name!, values];
    }),
  );
}

describe('the security headers', () => {
  it('are on an API response', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expectTheThree(res);
  });

  it('are on an app page, served by the SPA fallback', async () => {
    const res = await fetch(`${base}/patrimoine`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expectTheThree(res);
  });

  it('are on a static asset', async () => {
    const res = await fetch(`${base}/assets/index-abc123.js`);
    expect(res.status).toBe(200);
    expectTheThree(res);
  });

  it('are on an API error, which no route handler produced', async () => {
    const res = await fetch(`${base}/api/nope`);
    expect(res.status).toBe(404);
    expectTheThree(res);
  });

  it('forbid any cache from keeping an API answer, error included, and nothing else', async () => {
    // The router matches /API as /api, so the header has to as well.
    for (const path of ['/api/health', '/api/nope', '/API/health']) {
      expect((await fetch(`${base}${path}`)).headers.get('cache-control')).toBe('no-store');
    }
    for (const path of ['/patrimoine', '/assets/index-abc123.js', '/apiculture']) {
      expect((await fetch(`${base}${path}`)).headers.get('cache-control')).not.toBe('no-store');
    }
  });

  it('leave HSTS alone, which would lock a self-hoster out over plain HTTP', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });
});

/**
 * The policy is proven in a browser, not here: only Chromium can tell us the app runs
 * clean under it. What these assertions defend is the shape of the string, so the two
 * concessions the app actually needs cannot be dropped by a later tidy-up, and the
 * directive worth having cannot be loosened by accident.
 */
describe('the content security policy', () => {
  it('is sent on the app shell and on the API alike', async () => {
    for (const path of ['/patrimoine', '/api/health']) {
      const res = await fetch(`${base}${path}`);
      expect(res.headers.get('content-security-policy')).toBe(
        SECURITY_HEADERS['Content-Security-Policy'],
      );
    }
  });

  it('keeps scripts to this origin, with nothing inline and no eval', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['script-src']).toEqual(["'self'"]);
  });

  it('allows inline styles, which 52 style attributes depend on', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['style-src']).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it('allows data: images, for the 2FA QR code and the chart export', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['img-src']).toEqual(["'self'", 'data:']);
  });

  it('allows data: fonts, which Vite inlines when a subset is under 4 KB', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['font-src']).toEqual(["'self'", 'data:']);
  });

  it('lets the PWA load its service worker and its manifest', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['worker-src']).toEqual(["'self'"]);
    expect(directives['manifest-src']).toEqual(["'self'"]);
  });

  it('refuses framing, and pins down the rest of the fallbacks', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['connect-src']).toEqual(["'self'"]);
    expect(directives['base-uri']).toEqual(["'self'"]);
    expect(directives['form-action']).toEqual(["'self'"]);
  });

  it('carries no upgrade-insecure-requests, which would fight a plain-HTTP install', async () => {
    const directives = policy(await fetch(`${base}/patrimoine`));
    expect(directives['upgrade-insecure-requests']).toBeUndefined();
  });

  it('is also sent on the service worker itself, whose own policy this becomes', async () => {
    writeFileSync(join(root, 'sw.js'), '// service worker');
    const res = await fetch(`${base}/sw.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(
      SECURITY_HEADERS['Content-Security-Policy'],
    );
  });
});

@Controller('probe')
class ProbeController {
  @Post()
  accept(): { ok: boolean } {
    return { ok: true };
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

/**
 * Stands up a Nest application with the two middlewares whose order this is about,
 * and nothing else: the headers and one body parser with a small limit, so a body
 * over it can be sent in a test without moving 25 MB.
 */
async function probeApp(
  headersFirst: boolean,
): Promise<{ app: NestExpressApplication; base: string }> {
  const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
  // Silent: the parser's own 413 reaches Nest's exception handler, which would print
  // a stack per request and bury the rest of this file's output.
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  if (headersFirst) app.use(securityHeaders());
  app.useBodyParser('json', { limit: '1mb', inflate: false });
  if (!headersFirst) app.use(securityHeaders());
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as AddressInfo;
  return { app, base: `http://127.0.0.1:${address.port}` };
}

const OVERSIZED = JSON.stringify({ blob: 'x'.repeat(2 * 1024 * 1024) });

function postJson(base: string, body: string): Promise<Response> {
  return fetch(`${base}/api/probe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
}

/**
 * The two answers no route produces and no exception filter sees.
 *
 * express's json parser refuses a body over the limit with a 413 and a body that is
 * not JSON with a 400, from inside the middleware; Nest's error handler phrases the
 * answer, and the jump to it skips every ordinary middleware mounted after the
 * parser. So whether those two answers carry the headers is decided by one thing only,
 * where `app.use(securityHeaders())` sits relative to `app.useBodyParser`, and the
 * second application here is the counterfactual that proves it: same code, same
 * requests, the two calls swapped, and the headers are gone.
 */
describe('the headers on an answer the body parser gives on its own', () => {
  let ordered: { app: NestExpressApplication; base: string };
  let reversed: { app: NestExpressApplication; base: string };

  beforeAll(async () => {
    ordered = await probeApp(true);
    reversed = await probeApp(false);
  });

  afterAll(async () => {
    await ordered.app.close();
    await reversed.app.close();
  });

  it('are on the 413 a body over the limit gets', async () => {
    const res = await postJson(ordered.base, OVERSIZED);
    expect(res.status).toBe(413);
    expectTheThree(res);
    expect(res.headers.get('content-security-policy')).toBe(
      SECURITY_HEADERS['Content-Security-Policy'],
    );
  });

  it('are on the 400 a body that is not JSON gets', async () => {
    const res = await postJson(ordered.base, '{ not json');
    expect(res.status).toBe(400);
    expectTheThree(res);
  });

  it('are on the ordinary answer too, so the order costs the parser nothing', async () => {
    const res = await postJson(ordered.base, '{}');
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expectTheThree(res);
  });

  it('are on none of the two when the parser is mounted first, which is what this fixes', async () => {
    const tooLarge = await postJson(reversed.base, OVERSIZED);
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.headers.get('x-content-type-options')).toBeNull();
    expect(tooLarge.headers.get('content-security-policy')).toBeNull();

    const malformed = await postJson(reversed.base, '{ not json');
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get('x-content-type-options')).toBeNull();

    // The ordinary answer never told the two orders apart, which is why the wrong one
    // could sit in main.ts unnoticed.
    const fine = await postJson(reversed.base, '{}');
    expect(fine.status).toBe(201);
    expect(fine.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('refuses a compressed body before inflating a byte of it', async () => {
    const res = await fetch(`${ordered.base}/api/probe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
      body: gzipSync(OVERSIZED),
    });
    expect(res.status).toBe(415);
    expectTheThree(res);
  });

  it('is how main.ts mounts both of its parsers', () => {
    const parsers =
      readSource('common/request-body.ts').match(/(json|useBodyParser)\([^)]*\)/g) ?? [];
    expect(parsers).toHaveLength(2);
    for (const parser of parsers) expect(parser).toContain('inflate: false');
  });

  it('is the order main.ts really registers them in', () => {
    const source = readSource('main.ts');
    const headersAt = source.indexOf('app.use(securityHeaders())');
    const parserAt = source.indexOf('mountBodyParsers(app)');
    expect(headersAt).toBeGreaterThan(-1);
    expect(parserAt).toBeGreaterThan(-1);
    expect(headersAt).toBeLessThan(parserAt);
  });
});

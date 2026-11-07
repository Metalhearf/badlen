import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import compression from 'compression';
import { Controller, Get } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import { isApiPath, resolveWebRoot, spaHandler } from './spa';
import { localeContext } from '../common/request-locale';
import { AppThrottlerGuard, GLOBAL_LIMIT, THROTTLER_OPTIONS } from '../common/throttling';

/**
 * Exercises the single-container setup against a real HTTP server rather than a
 * mocked request: the properties worth protecting (the API is not shadowed by the
 * SPA fallback, the service worker is not cached, responses are compressed) are all
 * about what goes out on the wire.
 */
let root: string;
let server: Server;
let base: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'badlen-spa-'));
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'index.html'), '<!doctype html><title>Badlen</title>');
  writeFileSync(join(root, 'sw.js'), '// service worker');
  writeFileSync(join(root, 'assets', 'index-abc123.js'), `// ${'x'.repeat(4096)}`);
  // Not the same text as the file beside it, so a body read back proves which was sent.
  writeFileSync(join(root, 'assets', 'index-abc123.js.br'), brotliCompressSync('// prebuilt'));

  const app = express();
  app.use(compression());
  app.use(spaHandler(root));
  // Stands in for the Nest router: every route sits under the `api` global prefix,
  // and anything else under it must 404 rather than fall through to the app shell.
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
  // fetch keeps its socket alive, and close() would sit on it until it times out.
  server.closeAllConnections();
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(root, { recursive: true, force: true });
});

describe('API paths', () => {
  it('are recognised exactly, so a lookalike route stays on the SPA', () => {
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/api/health')).toBe(true);
    expect(isApiPath('/API/health')).toBe(true);
    expect(isApiPath('/apidocs')).toBe(false);
    expect(isApiPath('/patrimoine')).toBe(false);
  });

  it('reach the router', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('keep the API 404 instead of being answered with the app shell', async () => {
    const res = await fetch(`${base}/api/nope`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  });
});

describe('the SPA fallback', () => {
  it('answers a client route with index.html', async () => {
    const res = await fetch(`${base}/investissement/compte/123`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('Badlen');
  });

  it('does not answer writes, so an unknown POST still 404s', async () => {
    const res = await fetch(`${base}/patrimoine`, { method: 'POST' });
    expect(res.status).toBe(404);
  });
});

describe('caching', () => {
  it('never caches the service worker', async () => {
    const res = await fetch(`${base}/sw.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });

  it('never caches the app shell', async () => {
    const res = await fetch(`${base}/`);
    expect(res.headers.get('cache-control')).toBe('no-cache');
  });

  it('caches content-hashed assets forever', async () => {
    const res = await fetch(`${base}/assets/index-abc123.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('immutable');
  });
});

describe('compression', () => {
  it('is applied to the assets the browser asks compressed', async () => {
    const res = await fetch(`${base}/assets/index-abc123.js`, {
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(res.headers.get('content-encoding')).toBe('gzip');
  });

  it('sends the Brotli copy the build wrote to a browser that takes it', async () => {
    const res = await fetch(`${base}/assets/index-abc123.js`, {
      headers: { 'accept-encoding': 'gzip, br' },
    });
    expect(res.headers.get('content-encoding')).toBe('br');
    expect(res.headers.get('content-type')).toContain('javascript');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(res.headers.get('vary')).toBe('Accept-Encoding');
    expect(await res.text()).toBe('// prebuilt');
  });

  it('never answers a write with the Brotli copy', async () => {
    const res = await fetch(`${base}/assets/index-abc123.js`, {
      method: 'POST',
      headers: { 'accept-encoding': 'br' },
    });
    expect(res.headers.get('content-encoding')).toBeNull();
  });
});

describe('a build living under a dot-prefixed directory', () => {
  // `send` refuses paths with a dot-prefixed segment, and applies that to the whole
  // path when it is absolute. Checkouts under ~/.local, or a worktree under a hidden
  // pool directory, are common enough that the fallback has to survive it.
  let hidden: Server;
  let hiddenBase: string;

  beforeAll(async () => {
    const dot = join(root, '.hidden', 'dist');
    mkdirSync(dot, { recursive: true });
    writeFileSync(join(dot, 'index.html'), '<!doctype html><title>Badlen</title>');

    const app = express();
    app.use(spaHandler(dot));
    hidden = await new Promise<Server>((done) => {
      const s = app.listen(0, '127.0.0.1', () => done(s));
    });
    hiddenBase = `http://127.0.0.1:${(hidden.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    hidden.closeAllConnections();
    await new Promise<void>((done) => hidden.close(() => done()));
  });

  it('still answers a client route with the app shell', async () => {
    const res = await fetch(`${hiddenBase}/patrimoine`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Badlen');
  });
});

/**
 * Stands in for the API's own routes in the two Nest applications below: one ordinary
 * read, metered by the generous global tier like every other route that carries no
 * decorator of its own.
 */
@Controller('probe')
class ProbeController {
  @Get('read')
  read() {
    return { ok: true };
  }
}

/**
 * What the file docblock claims about assets and the rate limiter, held down from both
 * ends. The claim it replaced ("keeps asset requests out of the global per-IP rate
 * limit, ~30 files that have no business competing with API calls for that budget")
 * was false twice: the budget is per route per address, so there is no pot to compete
 * for, and an asset path matches no Nest route, so no guard is ever asked about it.
 *
 * The second application is the counterfactual the paragraph needs: the same throttler,
 * the same probe route, and no SPA middleware at all. If serving assets as middleware
 * were what kept them out of the count, the asset path would be metered there.
 */
describe('assets and the rate limiter', () => {
  let metered: NestExpressApplication;
  let bare: NestExpressApplication;
  let meteredBase: string;
  let bareBase: string;

  /** Fires `count` requests one after another and returns the statuses in order. */
  async function fire(from: string, path: string, count: number): Promise<number[]> {
    const statuses: number[] = [];
    for (let i = 0; i < count; i++) {
      statuses.push((await fetch(`${from}${path}`)).status);
    }
    return statuses;
  }

  async function boot(withSpa: boolean): Promise<NestExpressApplication> {
    const moduleRef = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot(THROTTLER_OPTIONS)],
      controllers: [ProbeController],
      providers: [{ provide: APP_GUARD, useClass: AppThrottlerGuard }],
    }).compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    // Same order as main.ts: the SPA handler sits ahead of the locale context, which is
    // the half of the docblock's claim that does hold.
    if (withSpa) nest.use(spaHandler(root));
    nest.use(localeContext());
    nest.setGlobalPrefix('api');
    await nest.listen(0);
    return nest;
  }

  beforeAll(async () => {
    metered = await boot(true);
    bare = await boot(false);
    meteredBase = `http://127.0.0.1:${(metered.getHttpServer().address() as AddressInfo).port}`;
    bareBase = `http://127.0.0.1:${(bare.getHttpServer().address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await metered.close();
    await bare.close();
  });

  it('meters an API route in the very same application, so the guard is live', async () => {
    const statuses = await fire(meteredBase, '/api/probe/read', GLOBAL_LIMIT);
    expect(statuses.every((s) => s === 200)).toBe(true);
    expect((await fetch(`${meteredBase}/api/probe/read`)).status).toBe(429);
  });

  it('never meters an asset, however many files the page pulls', async () => {
    const statuses = await fire(meteredBase, '/assets/index-abc123.js', GLOBAL_LIMIT + 1);
    expect(new Set(statuses)).toEqual(new Set([200]));
  });

  it('would not have metered it without the middleware either', async () => {
    // No SPA handler here, so the request falls all the way through to the express 404.
    // A 404 the whole way is the point: the count never starts, so removing this
    // middleware would cost the asset its file, not its exemption.
    const statuses = await fire(bareBase, '/assets/index-abc123.js', GLOBAL_LIMIT + 1);
    expect(new Set(statuses)).toEqual(new Set([404]));
  });
});

describe('resolveWebRoot', () => {
  it('finds the build next to the compiled API', () => {
    const app = join(root, 'app');
    mkdirSync(join(app, 'dist'), { recursive: true });
    mkdirSync(join(app, 'public'), { recursive: true });
    writeFileSync(join(app, 'public', 'index.html'), '');
    expect(resolveWebRoot(join(app, 'dist'))).toBe(join(app, 'public'));
  });

  it('returns null when there is no build, which is the development case', () => {
    expect(resolveWebRoot(join(root, 'assets'))).toBeNull();
  });

  it('honours an explicit override', () => {
    expect(resolveWebRoot('/nowhere', root)).toBe(root);
  });
});

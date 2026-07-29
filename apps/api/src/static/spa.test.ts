import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import compression from 'compression';
import { isApiPath, resolveWebRoot, spaHandler } from './spa';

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
    const res = await fetch(`${base}/patrimoine/123`);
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

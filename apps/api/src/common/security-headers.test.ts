import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import compression from 'compression';
import { securityHeaders } from './security-headers';
import { spaHandler } from '../static/spa';

/**
 * Headers are a wire property, so this stands up the same chain main.ts builds, in
 * the same order (headers, compression, the SPA handler, then a stand-in for the Nest
 * router) and reads what actually comes back. What is worth pinning is that a single
 * middleware covers both halves of the process: the app the browser loads and the API
 * it then calls, including responses the router never reaches.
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

  it('leave HSTS alone, which would lock a self-hoster out over plain HTTP', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });
});

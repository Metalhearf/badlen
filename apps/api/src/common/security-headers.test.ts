import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import compression from 'compression';
import { SECURITY_HEADERS, securityHeaders } from './security-headers';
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

// @vitest-environment node
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { serve } from './serve.mjs';

/** One request with its path sent as written: `fetch` would normalise it first. */
const request = (origin, path) =>
  new Promise((done, fail) => {
    get(`${origin}${path}`, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => done({ status: res.statusCode, body }));
    }).on('error', fail);
  });

describe('the composition server', () => {
  let work;
  let server;

  beforeEach(async () => {
    work = await mkdtemp(join(tmpdir(), 'badlen-serve-'));
    await mkdir(join(work, 'shots'));
    await writeFile(join(work, 'shots', 'index.html'), '<img src="dashboard.png">');
    await writeFile(join(work, 'beside.txt'), 'a file outside the served directory');
    server = await serve(join(work, 'shots'));
  });

  afterEach(async () => {
    await server.close();
    await rm(work, { recursive: true, force: true });
  });

  it('answers the composition page', async () => {
    expect(await request(server.origin, '/')).toEqual({
      status: 200,
      body: '<img src="dashboard.png">',
    });
  });

  // Code scanning: the decoded path climbed out of the directory and read the file beside it.
  it('reads nothing outside the directory it serves', async () => {
    for (const path of ['/..%2fbeside.txt', '/../beside.txt', '/%2e%2e/beside.txt']) {
      expect(await request(server.origin, path)).toEqual({ status: 404, body: 'not found' });
    }
  });
});

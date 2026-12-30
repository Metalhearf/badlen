// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import net, { type AddressInfo } from 'node:net';
import {
  Refused,
  TargetBlocked,
  Unreachable,
  deliver,
  guardedLookup,
  isShut,
  parseTarget,
} from './deliver';

/* A real HTTP server on the loopback stands in for a home ntfy or webhook receiver. */
interface Call {
  url: string;
  type: string | undefined;
  body: unknown;
}

const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function receiver(status = 200, location?: string) {
  const calls: Call[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      calls.push({ url: req.url ?? '', type: req.headers['content-type'], body: JSON.parse(raw) });
      res.writeHead(status, location ? { Location: location } : {});
      res.end('no body for the caller');
    });
  });
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const port = (server.address() as AddressInfo).port;
  return { calls, base: `http://127.0.0.1:${port}` };
}

const MESSAGE = { event: 'low', title: 'Accès à Banque du Toucan', message: 'Fin dans 14 jours' };

describe('the addresses the server will not call', () => {
  it.each([
    ['169.254.169.254', true],
    ['fd00:ec2::254', true],
    ['0.0.0.0', true],
    ['224.0.0.1', true],
    ['fe80::1', true],
    ['::ffff:169.254.169.254', true],
    ['192.168.1.10', false],
    ['127.0.0.1', false],
    ['10.0.0.5', false],
    ['8.8.8.8', false],
  ])('%s is shut: %s', (address, expected) => {
    expect(isShut(address)).toBe(expected);
  });

  it('refuses a cloud metadata address typed as the target', () => {
    expect(() => parseTarget('webhook', 'http://169.254.169.254/latest/meta-data')).toThrow(
      TargetBlocked,
    );
    expect(() => parseTarget('webhook', 'http://[fe80::1]/hook')).toThrow(TargetBlocked);
  });

  it('refuses a name that resolves to one, before connecting', () => {
    const answers =
      (...addresses: string[]) =>
      (_host: string, cb: (e: null, a: { address: string; family: number }[]) => void) =>
        cb(
          null,
          addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
        );
    const run = (...addresses: string[]) => {
      let out: unknown;
      guardedLookup('hook.example', (err, found) => (out = err ?? found), answers(...addresses));
      return out;
    };
    expect(run('169.254.169.254')).toBeInstanceOf(TargetBlocked);
    expect(run('192.168.1.10', '169.254.169.254')).toBeInstanceOf(TargetBlocked);
    expect(run('192.168.1.10')).toEqual([{ address: '192.168.1.10', family: 4 }]);
  });
});

describe('what a person may type as an address', () => {
  it('takes an http or https address, with a topic for ntfy', () => {
    expect(parseTarget('ntfy', 'http://192.168.1.10:8090/badlen-bill')?.pathname).toBe(
      '/badlen-bill',
    );
    expect(
      parseTarget('webhook', 'https://homeassistant.lan:8123/api/webhook/badlen'),
    ).not.toBeNull();
  });

  it.each([
    ['ntfy', 'http://192.168.1.10:8090'],
    ['ntfy', 'ntfy.sh/mytopic'],
    ['webhook', 'file:///etc/passwd'],
    ['webhook', 'ftp://host/x'],
    ['webhook', 'http://user:secret@host/x'],
    ['webhook', ''],
  ] as const)('refuses %s %s', (channel, raw) => {
    expect(parseTarget(channel, raw)).toBeNull();
  });
});

describe('sending', () => {
  it('posts an ntfy message as JSON to the server root with the topic from the path', async () => {
    const { calls, base } = await receiver();
    await deliver('ntfy', new URL(`${base}/ntfy/badlen-bill`), MESSAGE);
    expect(calls).toEqual([
      {
        url: '/ntfy',
        type: 'application/json',
        body: { topic: 'badlen-bill', title: MESSAGE.title, message: MESSAGE.message },
      },
    ]);
  });

  it('reaches a server listening on IPv4 alone through a name that also resolves to IPv6', async () => {
    const { calls, base } = await receiver();
    const port = new URL(base).port;
    await deliver('ntfy', new URL(`http://localhost:${port}/badlen-bill`), MESSAGE);
    expect(calls).toHaveLength(1);
  });

  it('moves on from an address that never answers to the next one', async () => {
    const { calls, base } = await receiver();
    const port = new URL(base).port;
    const names = (_h: string, cb: (e: null, a: { address: string; family: number }[]) => void) =>
      cb(null, [
        { address: '192.0.2.1', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ]);
    await deliver('ntfy', new URL(`http://hook.example:${port}/badlen-bill`), MESSAGE, 5000, names);
    expect(calls).toHaveLength(1);
  });

  it('does not send a message again to the next address once one was connected', async () => {
    let reads = 0;
    const server = net.createServer((socket) => {
      reads++;
      socket.once('data', () => socket.destroy());
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const port = (server.address() as AddressInfo).port;
    const twice = (_h: string, cb: (e: null, a: { address: string; family: number }[]) => void) =>
      cb(null, [
        { address: '127.0.0.1', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ]);
    await expect(
      deliver('ntfy', new URL(`http://hook.example:${port}/badlen-bill`), MESSAGE, 2000, twice),
    ).rejects.toBeInstanceOf(Unreachable);
    server.close();
    expect(reads).toBe(1);
  });

  it('posts a webhook message with the event, the texts and a date', async () => {
    const { calls, base } = await receiver();
    await deliver('webhook', new URL(`${base}/api/webhook/badlen`), MESSAGE);
    expect(calls[0]!.url).toBe('/api/webhook/badlen');
    expect(calls[0]!.body).toMatchObject({ source: 'badlen', ...MESSAGE });
    expect((calls[0]!.body as { at: string }).at).toMatch(/^2\d{3}-\d\d-\d\dT/);
  });

  it('reports a refusing service by its status', async () => {
    const { base } = await receiver(404);
    await expect(deliver('webhook', new URL(`${base}/x`), MESSAGE)).rejects.toMatchObject({
      status: 404,
    });
    await expect(deliver('webhook', new URL(`${base}/x`), MESSAGE)).rejects.toBeInstanceOf(Refused);
  });

  it('is done at the status line, whatever the receiver does with the body', async () => {
    const server = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200);
        const drip = setInterval(() => res.write('.'), 20);
        res.on('close', () => clearInterval(drip));
      });
    });
    servers.push(server);
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const port = (server.address() as AddressInfo).port;
    await expect(
      deliver('webhook', new URL(`http://127.0.0.1:${port}/x`), MESSAGE),
    ).resolves.toBeUndefined();
  });

  it('gives up on a receiver that drips its headers, whatever the idle time between bytes', async () => {
    const server = net.createServer((socket) => {
      socket.on('error', () => {});
      socket.write('HTTP/1.1 200 OK\r\n');
      const drip = setInterval(() => socket.write('X-Slow: 1\r\n'.slice(0, 1)), 20);
      socket.on('close', () => clearInterval(drip));
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    servers.push(server as unknown as http.Server);
    const port = (server.address() as AddressInfo).port;
    await expect(
      deliver('webhook', new URL(`http://127.0.0.1:${port}/x`), MESSAGE, 300),
    ).rejects.toBeInstanceOf(Unreachable);
  });

  it('does not follow a redirect to an address it was not asked to call', async () => {
    const target = await receiver();
    const { base } = await receiver(302, `${target.base}/elsewhere`);
    await expect(deliver('webhook', new URL(`${base}/x`), MESSAGE)).rejects.toBeInstanceOf(Refused);
    expect(target.calls).toEqual([]);
  });
});

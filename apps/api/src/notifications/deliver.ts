import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import type { Channel } from './settings';

/**
 * Where the instance refuses to call. A home network is the default home of an ntfy server,
 * so private and loopback addresses stay open; what is shut is what no one runs a service
 * on and what cloud hosts answer metadata on.
 */
const shut = new BlockList();
shut.addSubnet('0.0.0.0', 8, 'ipv4');
shut.addSubnet('169.254.0.0', 16, 'ipv4');
shut.addSubnet('fd00:ec2::254', 128, 'ipv6');
shut.addSubnet('224.0.0.0', 3, 'ipv4');
shut.addSubnet('::', 128, 'ipv6');
shut.addSubnet('fe80::', 10, 'ipv6');
shut.addSubnet('ff00::', 8, 'ipv6');

const TIMEOUT_MS = 10_000;

export class TargetBlocked extends Error {}
export class Unreachable extends Error {}
export class Refused extends Error {
  constructor(readonly status: number) {
    super(`status ${status}`);
  }
}

/**
 * The address a person typed, or null when it cannot be one: only http and https, no
 * credentials in it, and for ntfy a topic after the host. A literal address in a refused
 * range throws `TargetBlocked`; a name is checked when it is resolved.
 */
export function parseTarget(channel: Channel, raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password || !url.hostname) return null;
  if (channel === 'ntfy' && url.pathname.split('/').filter(Boolean).length === 0) return null;
  if (isShut(url.hostname.replace(/^\[|\]$/g, ''))) throw new TargetBlocked(url.hostname);
  return url;
}

export function isShut(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  // An IPv4 address written as IPv6 must meet the IPv4 rules.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  return mapped ? shut.check(mapped, 'ipv4') : shut.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

type Resolver = (host: string, cb: (err: Error | null, addresses: LookupAddress[]) => void) => void;

const CONNECT_MS = 250;

/**
 * What a host resolves to, all of it checked. The caller connects to these addresses, never to
 * the name again, because a second resolution could answer differently.
 */
export function guardedLookup(
  hostname: string,
  callback: (err: Error | null, addresses: LookupAddress[]) => void,
  resolve: Resolver = (host, cb) => dnsLookup(host, { all: true }, cb),
): void {
  resolve(hostname, (err, addresses) => {
    if (err) return callback(err, []);
    const open = addresses.filter((a) => !isShut(a.address));
    // One refused answer among several refuses the name: a client may pick any of them.
    if (open.length < addresses.length || open.length === 0) {
      return callback(new TargetBlocked(hostname), []);
    }
    callback(null, open);
  });
}

/**
 * One JSON POST; resolves with the status, never with the body, which a caller could not be shown.
 * The name stays in the Host header and the TLS server name.
 */
function postJson(
  url: URL,
  body: unknown,
  deadlineMs: number,
  resolve?: Resolver,
): Promise<number> {
  const payload = JSON.stringify(body);
  const send = url.protocol === 'https:' ? https.request : http.request;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((ok, fail) => {
    let req: http.ClientRequest | undefined;
    let settled = false;
    // A deadline for the whole call, not an idle timer: a receiver that drips its status line or
    // headers keeps an idle timer alive, and the morning job waits for every call.
    const deadline = setTimeout(() => {
      done(new Unreachable('timeout'));
      req?.destroy();
    }, deadlineMs);
    const done = (outcome: number | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (typeof outcome === 'number') ok(outcome);
      else fail(outcome);
    };
    guardedLookup(
      hostname,
      (err, addresses) => {
        if (err) return done(err instanceof TargetBlocked ? err : new Unreachable(err.message));
        if (settled) return;
        // A name may list an address that never answers, such as an IPv6 one on a network
        // without IPv6: the next is tried only while no connection was made, so a message that
        // reached a server is never sent twice.
        const attempt = (rest: LookupAddress[]) => {
          const target = rest[0]!;
          const more = rest.length > 1;
          let moved = false;
          const next = () => {
            if (moved || settled) return;
            moved = true;
            attempt(rest.slice(1));
          };
          req = send(
            {
              method: 'POST',
              host: target.address,
              family: target.family,
              port: url.port,
              path: `${url.pathname}${url.search}`,
              servername: isIP(hostname) ? undefined : hostname,
              headers: {
                Host: url.host,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload),
                'User-Agent': 'badlen',
              },
            },
            (res) => {
              // The body is never read: a receiver that trickles it must not hold the job.
              res.on('error', () => {});
              res.destroy();
              done(res.statusCode ?? 0);
            },
          );
          let connected = false;
          const current = req;
          current.on('socket', (socket) => {
            if (!socket.connecting) {
              connected = true;
              return;
            }
            const timer = more ? setTimeout(() => (current.destroy(), next()), CONNECT_MS) : null;
            socket.once('connect', () => {
              connected = true;
              if (timer) clearTimeout(timer);
            });
          });
          current.on('error', (e) => {
            if (more && !connected) next();
            else done(new Unreachable(e.message));
          });
          current.end(payload);
        };
        attempt(addresses);
      },
      resolve,
    );
  });
}

export interface Outgoing {
  event: string;
  title: string;
  message: string;
}

/**
 * Sends one message to an ntfy topic or a webhook. A 3xx is a refusal: redirects are never
 * followed, so an address cannot lead the server somewhere the check did not see.
 */
export async function deliver(
  channel: Exclude<Channel, 'email'>,
  url: URL,
  out: Outgoing,
  deadlineMs = TIMEOUT_MS,
  resolve?: Resolver,
) {
  let status: number;
  if (channel === 'ntfy') {
    // ntfy's JSON publishing takes the title in the body, where the headers would need an
    // encoding for any accented letter.
    const parts = url.pathname.split('/').filter(Boolean);
    const topic = parts.pop() ?? '';
    const base = new URL(url);
    base.pathname = `/${parts.join('/')}`;
    base.search = '';
    status = await postJson(
      base,
      { topic, title: out.title, message: out.message },
      deadlineMs,
      resolve,
    );
  } else {
    status = await postJson(
      url,
      {
        source: 'badlen',
        event: out.event,
        title: out.title,
        message: out.message,
        at: new Date().toISOString(),
      },
      deadlineMs,
      resolve,
    );
  }
  if (status < 200 || status >= 300) throw new Refused(status);
}

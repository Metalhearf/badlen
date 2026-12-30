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

/**
 * What a host resolves to. The caller connects to the address returned here, never to the name
 * again, because a second resolution could answer differently.
 */
export function guardedLookup(
  hostname: string,
  options: { all?: boolean },
  callback: (err: Error | null, address: string | LookupAddress[], family?: number) => void,
  resolve: (host: string, cb: (err: Error | null, addresses: LookupAddress[]) => void) => void = (
    host,
    cb,
  ) => dnsLookup(host, { all: true }, cb),
): void {
  resolve(hostname, (err, addresses) => {
    if (err) return callback(err, '', 0);
    const open = addresses.filter((a) => !isShut(a.address));
    // One refused answer among several refuses the name: a client may pick any of them.
    if (open.length < addresses.length || open.length === 0) {
      return callback(new TargetBlocked(hostname), '', 0);
    }
    if (options.all) return callback(null, open);
    callback(null, open[0]!.address, open[0]!.family);
  });
}

/**
 * One JSON POST; resolves with the status, never with the body, which a caller could not be shown.
 * The name is resolved and checked first and the request goes to that very address, so a DNS
 * answer cannot change between the check and the connection; the name stays in the Host header
 * and the TLS server name.
 */
function postJson(url: URL, body: unknown, deadlineMs: number): Promise<number> {
  const payload = JSON.stringify(body);
  const send = url.protocol === 'https:' ? https.request : http.request;
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    let req: http.ClientRequest | undefined;
    const deadline = setTimeout(() => {
      done(new Unreachable('timeout'));
      req?.destroy();
    }, deadlineMs);
    let settled = false;
    const done = (outcome: number | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (typeof outcome === 'number') resolve(outcome);
      else reject(outcome);
    };
    // A deadline for the whole call, not an idle timer: a receiver that drips its status line or
    // headers keeps an idle timer alive, and the morning job waits for every call.
    guardedLookup(hostname, { all: true }, (err, addresses) => {
      if (err) return done(err instanceof TargetBlocked ? err : new Unreachable(err.message));
      if (settled) return;
      // A name may resolve to several addresses of which only one answers, as `localhost` does
      // when a server listens on IPv4 alone: each checked address is tried in turn.
      const attempt = (rest: LookupAddress[]) => {
        const target = rest[0]!;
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
        req.on('error', (e) => {
          if (rest.length > 1 && !settled) attempt(rest.slice(1));
          else done(new Unreachable(e.message));
        });
        req.end(payload);
      };
      attempt(addresses as LookupAddress[]);
    });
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
    status = await postJson(base, { topic, title: out.title, message: out.message }, deadlineMs);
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
    );
  }
  if (status < 200 || status >= 300) throw new Refused(status);
}

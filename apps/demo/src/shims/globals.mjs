import process from 'unenv/node/process';
import { Buffer } from 'unenv/node/buffer';
// A worker has no setImmediate, and the API yields with it in long walks.
import { setImmediate } from 'unenv/node/timers';
// Without a Node version, PGlite's Emscripten loader takes its browser path.
Object.defineProperty(process, 'versions', { value: {} });
Object.defineProperty(process, 'release', { value: {} });
// unenv's Buffer predates base64url, which Prisma's client and the JWT both speak.
const from = Buffer.from;
Buffer.from = function (value, encoding, ...rest) {
  if (encoding === 'base64url' && typeof value === 'string') {
    return from.call(this, value.replace(/-/g, '+').replace(/_/g, '/'), 'base64', ...rest);
  }
  return from.call(this, value, encoding, ...rest);
};
const toString = Buffer.prototype.toString;
Buffer.prototype.toString = function (encoding, ...rest) {
  if (encoding !== 'base64url') return toString.call(this, encoding, ...rest);
  return toString
    .call(this, 'base64', ...rest)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};
// Over plain http (a phone on the local network) the page is not a secure context and has no randomUUID.
globalThis.crypto.randomUUID ??= () => {
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
export { process, Buffer, setImmediate };

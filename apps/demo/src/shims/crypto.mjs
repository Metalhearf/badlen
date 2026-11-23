// unenv's crypto leaves hashing unimplemented; the JWT, the API keys and the cuid ids need it.
import { gcm } from '@noble/ciphers/aes.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { sha1 } from '@noble/hashes/legacy.js';
import { hmac } from '@noble/hashes/hmac.js';
import { Buffer } from 'node:buffer';
export * from 'unenv/node/crypto';
const ALGS = { sha256, sha512, sha1 };
// A secret key and nothing else: the JWT is HS256, so no asymmetric key ever reaches here.
export class KeyObject {
  type = 'secret';
  constructor(bytes) {
    this.bytes = Buffer.from(bytes);
    this.symmetricKeySize = this.bytes.length;
  }
  export() {
    return this.bytes;
  }
}
export const createSecretKey = (key, e) =>
  new KeyObject(typeof key === 'string' ? Buffer.from(key, e) : key);
const notSecret = () => {
  throw new Error('Not a secret key');
};
export const createPrivateKey = notSecret;
export const createPublicKey = (...a) => notSecret(...a);
const enc = (v, e) =>
  v instanceof KeyObject ? v.bytes : typeof v === 'string' ? Buffer.from(v, e ?? 'utf8') : v;
function digester(make) {
  const parts = [];
  const self = {
    update(v, e) {
      parts.push(enc(v, e));
      return self;
    },
    digest(e) {
      const out = Buffer.from(make(Buffer.concat(parts)));
      return e ? out.toString(e) : out;
    },
  };
  return self;
}
export const createHash = (alg) => digester((d) => ALGS[alg.toLowerCase()](d));
export const createHmac = (alg, key) => digester((d) => hmac(ALGS[alg.toLowerCase()], enc(key), d));
export const timingSafeEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const randomBytes = (n) => Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(n)));
export const randomUUID = () => globalThis.crypto.randomUUID();
export const randomInt = (a, b) =>
  b === undefined ? Math.floor(Math.random() * a) : a + Math.floor(Math.random() * (b - a));
const unavailable = () => {
  throw new Error('Not available in the demonstration');
};
// AES-256-GCM alone, what SecretCryptoService seals with; the seed stores the bank key that way.
function gcmStream(decrypt, alg, key, iv) {
  if (alg !== 'aes-256-gcm') unavailable();
  const parts = [];
  let aad;
  let tag;
  const self = {
    setAAD(v) {
      aad = enc(v);
      return self;
    },
    setAuthTag(v) {
      tag = enc(v);
      return self;
    },
    getAuthTag: () => tag,
    update(v, e) {
      parts.push(enc(v, e));
      return Buffer.alloc(0);
    },
    final() {
      const data = Buffer.concat(parts);
      const box = gcm(enc(key), enc(iv), aad);
      if (decrypt) return Buffer.from(box.decrypt(Buffer.concat([data, tag])));
      const sealed = box.encrypt(data);
      tag = Buffer.from(sealed.subarray(-16));
      return Buffer.from(sealed.subarray(0, -16));
    },
  };
  return self;
}
export const createCipheriv = (alg, key, iv) => gcmStream(false, alg, key, iv);
export const createDecipheriv = (alg, key, iv) => gcmStream(true, alg, key, iv);
export default {
  KeyObject,
  createSecretKey,
  createPrivateKey,
  createPublicKey,
  createHash,
  createHmac,
  timingSafeEqual,
  randomBytes,
  randomUUID,
  randomInt,
  createCipheriv,
  createDecipheriv,
  getRandomValues: (a) => globalThis.crypto.getRandomValues(a),
  webcrypto: globalThis.crypto,
  subtle: globalThis.crypto.subtle,
};

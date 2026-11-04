/**
 * Drive the bank reading over HTTP until it has a screen. Prints counts, dates and types only: never an
 * amount, a label, a name or an account number.
 *
 *   BADLEN_LOGIN=… BADLEN_PASSWORD=… API=http://127.0.0.1:3001/api node tools/bank-sync.mjs <command>
 *
 *   key <application-id> <key.pem>        store the reader's application key
 *   sync <account-id>                     read and write
 *
 * Connecting is the screen's: the return has to land in the browser that started it.
 */
import { readFileSync } from 'node:fs';

const API = (process.env.API ?? 'http://127.0.0.1:3001/api').replace(/\/$/, '');
const [cmd, ...args] = process.argv.slice(2);
let cookie = '';

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      'User-Agent': 'badlen-bank-sync',
    },
    body: body && JSON.stringify(body),
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
  const data = await res.json().catch(() => ({}));
  // The API's refusals are its own sentences, never the bank's data.
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${data.message ?? ''}`);
  return data;
}

await call('POST', '/auth/login', {
  identifier: process.env.BADLEN_LOGIN,
  password: process.env.BADLEN_PASSWORD,
});

if (cmd === 'key') {
  const [appId, pemPath] = args;
  await call('PUT', '/credentials/enablebanking', {
    value: readFileSync(pemPath, 'utf8'),
    label: appId,
  });
  console.log('key stored');
} else if (cmd === 'sync') {
  const { from, received, imported, skipped, duplicates, deleted, categorized, rejected } =
    await call('POST', `/bank-sync/${args[0]}/sync`);
  console.log({ from, received, imported, skipped, duplicates, deleted, categorized, rejected });
} else {
  console.log('commands: key | sync (see the head of this file)');
}

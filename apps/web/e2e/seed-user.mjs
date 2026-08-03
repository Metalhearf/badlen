#!/usr/bin/env node
/**
 * Creates the real account the two credentialed end-to-end tests need, through the
 * API's own routes rather than by writing to the database.
 *
 * `helpers.ts` skips those two tests unless E2E_USER and E2E_PASSWORD name an
 * account that can write, and one of them lands on the overview, which renders its
 * empty state until the account holds something. So this signs the account up and
 * gives it one funded current account. Everything else the suite touches comes from
 * the seeded demo user.
 *
 * Idempotent: a login that already exists is signed into instead, and an account
 * that already has a container is left alone, so running it twice against the same
 * database changes nothing.
 *
 * Reads E2E_USER, E2E_PASSWORD, and E2E_API_URL (default http://localhost:3001).
 */
const BASE = (process.env.E2E_API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const USER = process.env.E2E_USER ?? '';
const PASSWORD = process.env.E2E_PASSWORD ?? '';
const EMAIL = process.env.E2E_EMAIL ?? `${USER}@badlen.invalid`;
// A decimal string, like every amount this API takes: a JSON number is refused, so
// this is the one form that reaches the Decimal column with the digits it was written
// with. The log line below reads it back as typed for the same reason.
const OPENING_BALANCE = '12500.00';

if (!USER || !PASSWORD) {
  console.error('seed-user: set E2E_USER and E2E_PASSWORD');
  process.exit(1);
}

/** The session cookies the API just set, folded into one request header. */
function cookiesOf(res) {
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

async function call(method, path, { body, cookies } = {}) {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(cookies ? { cookie: cookies } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { res, text, json: text ? JSON.parse(text) : null };
}

function fail(what, { res, text }) {
  console.error(`seed-user: ${what} failed with ${res.status}: ${text}`);
  process.exit(1);
}

// Sign up, or sign in when the login is already taken (a re-run, or a database
// carried over from an earlier attempt).
let signup = await call('POST', '/auth/register', {
  body: { email: EMAIL, username: USER, password: PASSWORD },
});
if (signup.res.status === 409) {
  console.log(`seed-user: ${USER} already exists, signing in`);
  signup = await call('POST', '/auth/login', { body: { identifier: USER, password: PASSWORD } });
}
if (!signup.res.ok) fail('sign-up', signup);
const cookies = cookiesOf(signup.res);

const listed = await call('GET', '/accounts', { cookies });
if (!listed.res.ok) fail('listing accounts', listed);
if (listed.json.length > 0) {
  console.log(`seed-user: ${USER} already holds ${listed.json.length} account(s)`);
  process.exit(0);
}

const created = await call('POST', '/accounts', {
  cookies,
  body: { name: 'Compte courant E2E', type: 'checking', institution: 'Banque E2E' },
});
if (!created.res.ok) fail('creating the account', created);

// An account with no balance still leaves the overview on its empty state, so the
// funding is the point of this step, not an extra.
const funded = await call('POST', `/accounts/${created.json.id}/balance`, {
  cookies,
  body: { balance: OPENING_BALANCE },
});
if (!funded.res.ok) fail('funding the account', funded);

console.log(`seed-user: ${USER} now holds one account funded with ${OPENING_BALANCE} EUR`);

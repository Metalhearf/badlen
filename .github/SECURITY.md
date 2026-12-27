# Security policy

Badlen holds financial data, so security reports are welcome and taken seriously. Expect a
best-effort response, not a commercial SLA.

## Supported versions

The latest release and the `main` branch are supported. Fixes land on `main` and ship in the next
release; older releases get no backport.

## Reporting a vulnerability

Please do **not** open a public issue for a vulnerability.

Use GitHub's private reporting instead: **Security > Advisories > Report a vulnerability** on
[the repository](https://github.com/Metalhearf/badlen/security/advisories/new). If that is
unavailable to you, open a public issue that only says you have a security report and asks for a
contact channel, with no details.

Useful in a report: the affected route or file, the version you tested (Settings > About shows
it), what an attacker gains, and the smallest reproduction you have. A patch is welcome but never required.

## Scope

In scope, on a default install:

- authentication and session handling (password hashing, JWT access cookie, refresh token rotation
  and revocation, TOTP and recovery codes, password reset);
- authorization: any path that lets one user read or write another user's data, or that bypasses the
  global `JwtAuthGuard` or the admin guard;
- the scoped `/api/v1` surface, its reads and its four writing routes alike: key verification, scope
  enforcement (which routes a key opens, and which figures the answers it gets carry), key leakage;
- the static file serving the API does for the compiled app: path traversal out of the served
  directory, or a request under `/api` answered with the app shell instead of reaching the API;
- secrets at rest: the AES-256-GCM encrypted credentials and TOTP secrets;
- parsing of untrusted input leading to injection or server-side crashes: the JSON restore, the
  canonical transactions `POST /v1/import` and `POST /v1/import/reconcile` take, and the OFX, QIF
  and CSV statement files `POST /import/statement` and its preview read;
- XSS, CSRF and cookie handling in the web app.

A single request without any session that stalls or stops the process is in scope at medium
severity or higher.

Out of scope:

- anything that requires host or database access you already have as the operator;
- the free third-party price and on-chain endpoints (Yahoo, CoinGecko, Binance, mempool.space,
  blockstream.info, OpenFIGI): their availability, their terms and the data they return are not
  under this project's control;
- rate-limit exhaustion and resource-usage denial of service against your own instance (a request
  from one signed-in reader that slows or stalls the instance for its other readers is in scope, at
  low severity, since an instance is shared by a household of a few readers);
- an instance the operator exposed without HTTPS, with `COOKIE_SECURE=false`, with default secrets
  or with the development compose file, whose Postgres `DEV_DB_BIND` opened beyond loopback,
  reachable from the internet.

## Notes for operators

Badlen is meant to be self-hosted, and the deployment is your half of the security model:

- set your own `JWT_ACCESS_SECRET` and `SECRET_ENCRYPTION_KEY`; never ship the example values;
- serve it over HTTPS through a reverse proxy and set `COOKIE_SECURE=true`;
- behind that proxy, set `TRUSTED_PROXY_HOPS` to the number of proxies in front, so the rate limits
  count each reader instead of counting the proxy for all of them, and so each session is listed at
  the address it was opened from rather than all of them at the proxy's. Set it only while nothing can
  reach the app around the proxy: a positive value trusts the `X-Forwarded-For` the proxy writes, and
  a request that arrives directly writes that header itself. Count your own proxies and no further,
  and with two or more name all of them in `TRUSTED_PROXY_ADDRESSES`, the one connecting to the app
  included: a connection from an address the list does not name, or a count that reaches past it
  into the part of the header a client writes, falls back to the connecting address and the log
  says so.
  `docs/src/content/docs/install/behind-a-proxy.mdx` has the rest;
- set `REGISTRATION_ENABLED=false` once your account exists;
- name administrators with care: any of them can name another, and "Prices and sources" shows every
  security held on the instance (its name, its ISIN, how many readers hold it) and lets them rewrite
  its symbol and its prices for every holder, which no holder is told about. The log records which
  administrator made each such change, never the amount;
- set the mail server in the environment (`SMTP_HOST` and its siblings) if administrators should not
  control it. Whoever sets it decides where the instance's mail goes, password reset links included,
  so an administrator who sets it under Settings → Administration can route another reader's reset
  link to a server of their own. While `SMTP_HOST` is set, that screen only shows the server;
- the application container publishes its port on every interface (`BIND_ADDRESS=0.0.0.0`), because
  self-hosting usually means reaching the instance from another device on the network. Set
  `BIND_ADDRESS=127.0.0.1` if it should only be reachable through a tunnel or a reverse proxy on the
  same host, and remember that a published Docker port is inserted ahead of most host firewalls;
- keep it off the public internet if you can (VPN or private network), and never run
  `docker-compose.dev.yml` as an instance: its Postgres answers to development credentials, on
  loopback only unless `DEV_DB_BIND` opens it wider;
- back up the Postgres volume: losing `SECRET_ENCRYPTION_KEY` makes the stored provider keys and
  TOTP secrets unrecoverable. A JSON export taken with a passphrase carries those provider keys
  independently of that key, since it is sealed with a key derived from the passphrase alone; the
  passphrase then becomes the thing that must not be lost, and losing it loses that file;
- revoke API keys you no longer use. A scope bounds the data and not only the route: an answer
  carries a figure another scope names only when the key carries that scope too, so the account an
  operation or a held line sits in is named only with `accounts:read`, and an insights card is
  served only to a key carrying the scope of the figure it rests on. Within its own name a scope
  holds nothing back, so a read key still exposes the figures it is for, and one carrying
  `accounts:write` or `transactions:write` can create accounts and push operations into them.

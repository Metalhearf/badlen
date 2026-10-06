---
title: 'Self-hosting Badlen'
sidebar:
  order: 1
---

Everything needed to run an instance and keep it running: the first start, the variables that matter,
what to read when the stack does not come up, and the one operation that is not a `docker compose up`.

The [README](../README.md) has the three-command version. This page is the long one.

## What it needs

Docker with Docker Compose, and a few minutes for the first build. The stack is two containers,
`badlen-db-1` and `badlen-app-1`; the application serves the compiled interface itself, so there is
one image, one process and one origin to put behind your reverse proxy.

```bash
git clone https://github.com/Metalhearf/badlen.git
cd badlen
cp .env.example .env
$EDITOR .env            # fill in the three secrets below
docker compose up -d --build
```

Starting this next to a development checkout is safe, and it was not always: both compose files used
to declare the same project name and a service called `db`, so bringing either one up replaced the
other's database container. `docker-compose.dev.yml` is now its own project, `badlen-dev`, with its
own volume and containers.

## The three secrets

Three values in `.env` ship empty and have to be set before the first start; the stack refuses to
come up while any of them is empty, naming the variable and the command that fills it.

They ship empty rather than pre-generated, and no script writes them for you. An example file
carrying real keys is a set of keys that is public and identical on every installation, and anyone
who forgets to replace them runs on those. Three commands is the price of knowing what you created
and where it lives:

```bash
openssl rand -hex 24        # paste after POSTGRES_PASSWORD=
openssl rand -hex 32        # paste after JWT_ACCESS_SECRET=
openssl rand -base64 32     # paste after SECRET_ENCRYPTION_KEY=
```

| Variable                | What it is for                                        | Constraint                          |
| ----------------------- | ----------------------------------------------------- | ----------------------------------- |
| `POSTGRES_PASSWORD`     | the database password                                 | letters and digits only (see below) |
| `JWT_ACCESS_SECRET`     | signs the session token                               | at least 16 characters              |
| `SECRET_ENCRYPTION_KEY` | encrypts your 2FA secret and stored provider API keys | must decode to exactly 32 bytes     |

**`SECRET_ENCRYPTION_KEY` is generated once and never again.** It is the AES-256-GCM key the
database columns holding your 2FA secret and your provider API keys are encrypted with, and the
application keeps no second copy of it. Changing it does not re-encrypt those columns: it leaves
them encrypted under a key that no longer exists, so 2FA stops accepting your codes and the stored
provider keys are unreadable. There is no recovery from that other than clearing 2FA and typing the
keys in again. Back the value up wherever you keep the database backup, and never rotate it casually.

A passphrase-sealed JSON backup is deliberately not tied to it: that file carries its own derivation
parameters, so it survives a key you no longer have. See [backup.md](backup.md).

Two things about the database password. It is interpolated into the connection URL as written, so a
`/`, a `?` or a `#` in it makes that URL unparsable and the application never starts. And it is read
once and only once, when the database directory is created: changing it later locks the application
out of its own database instead of changing anything.

## The first start

The first `up` builds the image and starts the two containers. The application applies the pending
migrations itself before it accepts a single request, then serves the interface and its API from the
same origin. The build takes a few minutes the first time; each start after that answers in about
fifteen seconds.

Then open **`http://localhost:8080`**. Change `WEB_PORT` if that port is taken, and keep `PUBLIC_URL`
pointing at the same address: it is the origin the password reset link is built from, so a stale one
sends you to a port that answers nothing. The port is published on every network interface by
default, so another device on your LAN reaches the instance straight away; set
`BIND_ADDRESS=127.0.0.1` to keep it on the machine instead.

The first screen is the login page. Create your account there: the very first account created
becomes the administrator. Once it exists, close sign-ups from **Settings → Administration**. That
toggle is stored in the database and, from the first time it is used, it wins over
`REGISTRATION_ENABLED` in `.env`: setting that variable to `false` afterwards leaves sign-ups open,
so the administration screen is the place to check. The same screen switches on the read-only
demonstration account with sample data, which is what the screenshots in the README show;
`DEMO_SEED_ENABLED=true` turns it on from the start instead.

There is no mail server, so **password reset** does not send anything: the link is written to the
application log, and you read it with `docker compose logs app | grep "reset link"`.

## Behind a reverse proxy

Point your proxy at the published `WEB_PORT` and let it terminate HTTPS. Two variables must then
follow: `PUBLIC_URL` is the public address you serve the app on, and `COOKIE_SECURE=true` marks the
session cookie as HTTPS-only. Restart the stack after changing them.

Where the proxy itself runs decides what it points at. A proxy installed on the host reaches the
published port at `127.0.0.1:8080`, the only address `BIND_ADDRESS=127.0.0.1` leaves it on. A proxy
that is
a container of its own has its own loopback, so `127.0.0.1` there reaches nothing at all: every
request answers `502`, and the proxy log says `connect() failed (111: Connection refused)`. Put that
container on the stack's network and let it reach the application by name instead:

```bash
docker network connect badlen_default my-proxy   # before starting it
```

The upstream is then `http://app:3001`, the application's name on that network and the port it
listens on inside. `badlen_default` is the network compose builds from the `name: badlen` at the top
of `docker-compose.yml`. Connect the container before it starts: nginx resolves an upstream name
once, at startup, and exits with `host not found in upstream "app"` if it is not on the network yet.
Nothing needs to be published on the host in that arrangement.

Raise the body size your proxy accepts. The application takes requests up to 25 MB, which is the size
a JSON export of a full instance reaches and has to be re-imported at; nginx accepts 1 MB by default
and answers anything larger with its own `413 Request Entity Too Large` page. The request never
reaches Badlen at all, so the application log holds nothing about it and the failure is the proxy's
rather than the app's. `client_max_body_size 25m;` in the proxied location matches the two.

**Tell the app how many proxies are in front of it**, with `TRUSTED_PROXY_HOPS=1`. Two things read an
address off a request, and behind a proxy every request arrives from the proxy. Rate limits are
counted per address, so the ten-a-minute limit on the routes that check a password becomes ten a
minute for the whole household and one person mistyping their password twice locks everybody else
out. And each session in the list under Settings then Security is shown at the address it was opened
from, so behind a proxy every device in the house is listed at that one address and the list stops
telling you apart. Setting this variable to the number of your own proxies gives both the reader
again. Left unset, or at `0`, nothing changes and the address the connection comes from is the one
used for both.

The number is one for a single nginx or Caddy, two if something like a CDN sits in front of that one.
It is read as a count from the end of the `X-Forwarded-For` header, because each proxy appends the
address it received the request from: with one proxy in front, the last address in that header is the
one your proxy wrote, and it is the reader. A client that sends an `X-Forwarded-For` of its own only
pushes its invention to the left of that, so it buys nothing, which is the whole reason the count
comes from you and not from the header, and why the sessions list can be believed: an address a
visitor could choose there would let an intrusion wear yours. Get the number too low and the outer
proxy is what gets counted, which is the shared budget again; too high, and there is no such address,
so both fall back to the address the connection comes from and the log says so, once a minute:

```bash
docker compose logs app | grep TRUSTED_PROXY_HOPS
```

One condition comes with the setting: a positive value says a proxy is in front **and** that nothing
reaches the app around it. If the app is also reachable directly, whoever reaches it that way writes
that header themselves: a fresh rate limit on every request, which is worse than the shared one, and
a sign-in they can list at any address they like. `BIND_ADDRESS=127.0.0.1` is what closes that door
for a proxy on the host; a proxy in a container on the stack's network needs nothing published at all.

`COOKIE_SECURE=true` then means what it says, and it is the one setting that can send you back to the
sign-in page in a loop. The browser keeps a cookie marked that way on an HTTPS origin and throws it
away on a cleartext one, `localhost` excepted. So reaching the same instance directly at
`http://<lan-ip>:8080` while it is set signs you in and loses the session on the spot: the sign-in
request answers `201`, the app opens, the first navigation lands back on the sign-in page, and
nothing anywhere says why, because the server did its part and the browser dropped the result. Go
through the proxy, or set `COOKIE_SECURE=false` while there is no HTTPS in front.

One last thing the browser decides on its own: a certificate it does not trust, a self-signed one,
costs the installable app. It refuses to register the service worker and prints an SSL error in the
console. The interface and the data are unaffected.

## When it does not come up

The application container applies its migrations and then serves, and it takes itself down rather
than answer against a schema or a configuration it does not match. Docker restarts it, so a stack
that is misconfigured still looks alive: `docker compose ps` goes on reporting the app as `Up`, with
its health check `starting`, because the container never lives long enough to fail one. The status is
not the signal, the log is:

```bash
docker compose logs app | tail -30
```

A stack whose `.env` still has an empty secret does not even reach that log: `docker compose up`
refuses to interpolate the file and prints `required variable SECRET_ENCRYPTION_KEY is missing a
value: empty in .env; fill it with openssl rand -base64 32`. It names every empty variable in one
pass rather than one per run, so a `.env` copied and not edited prints all three at once, and
`POSTGRES_PASSWORD` twice because both services read it. Fill them, run the command again, and
nothing is built until they are all there.

A port already taken stops just as early, and leaves that log empty too. `docker compose up` builds
the image, starts the database, then prints `failed to bind host port 0.0.0.0:8080/tcp: address
already in use` and stops there. The application container was created but never started, so
`docker compose logs app` prints nothing at all and `docker compose ps` shows the database alone.
Set `WEB_PORT` in `.env` to a free port, move `PUBLIC_URL` to the same one, and run the command
again.

That last failure leaves a stack half up, and nothing says so. Compose starts the database first and
the application after it, and it does not take the first back down when the second will not start:
the command exits 1 having named only the container it stopped on, and the database goes on running.
So an installation that looks like it failed outright is usually a database running on its own, and
one line shows it:

```bash
docker compose ps      # what survived the failure: the database, without the app
```

The application container survives too, and in a state worth knowing about. It was created and never
started, and what failed was Docker attaching it to the network, so it is attached to none. Compose
starts a container it has already created rather than building it again, so freeing the port by hand
and repeating the same `up` starts that one: it comes up with no route to the database and loops on
`P1001: Can't reach database server at db:5432` while the database is running beside it. Changing
`WEB_PORT` and `PUBLIC_URL` avoids that, because an edit to `.env` is what makes compose replace the
container. Freeing the port instead means clearing the half-started stack first:

```bash
docker compose down    # containers and network gone; the volume and its data are not touched
```

Only `down -v` deletes what the database holds.

Once it does build, five lines account for most first starts:

| What the log says                                        | What it means                                                                                |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `Invalid environment configuration:`                     | a variable is missing or malformed; the line under it names which one and what to run        |
| `SECRET_ENCRYPTION_KEY: must be 32 bytes base64-encoded` | `openssl rand -hex 32` decodes to 48 bytes, not 32; that key wants `openssl rand -base64 32` |
| `DATABASE_URL: is not a valid connection URL`            | `POSTGRES_PASSWORD` holds a `/`, a `?` or a `#`, which the connection URL reads as its own   |
| `P1001: Can't reach database server`                     | the database was not up yet, usually after a reboot; the restart clears it within seconds    |
| `P1000: Authentication failed against database server`   | `POSTGRES_PASSWORD` was changed after the first start; the database still holds the old one  |

Putting the old password back is the way out of that last one. Starting from an empty database
instead is `docker compose down -v`, which deletes everything it holds.

## Backing up

Two copies, and they answer different questions. A JSON export, from Settings -> Data, holds one
reader's data in a file you can read and re-import into any Badlen, including a newer one. A
`pg_dump` holds the whole database and puts a machine back exactly as it was. Take both.

The export takes an optional passphrase. Without one the file stays plain, readable and editable,
and carries no provider API key; it does carry your wallet addresses, which are not credentials and
travel in the clear with the accounts they belong to. With a passphrase it also carries the provider
keys, and the whole file is encrypted, addresses included. Losing that passphrase loses that backup,
with no recourse.

[backup.md](backup.md) has the exact steps for each, what an export never carries (the API keys),
and a drill for restoring into a throwaway instance so a backup is something you have tested rather
than something you have.

## Updating

An ordinary update is `git pull && docker compose up -d --build`: the application applies its own new
migrations before it serves. Take a backup before it, whichever of the two [backup.md](backup.md)
describes you keep: an update brings the migrations it needs, a migration rewrites your tables, and
there is no undoing one.

### One update, once, asks for a command first

An installation running a version from before 17 August 2026 needs one line before the update above,
and never again. The schema used to be built by 38 migrations replayed in order; it is now built by a
single one called `0_init`, which produces exactly the same tables. Your database has already run the
38, so `0_init` has nothing to do on it, and it has to be told so:

```bash
docker compose run --rm --entrypoint node_modules/.bin/prisma app migrate resolve --applied 0_init
```

Run it against the database you already have, with the new sources checked out and before
`docker compose up`. It writes one row into the table Prisma keeps its own bookkeeping in, touches no
table of yours, and takes about a second. `docker compose run` is what lets it happen at all: the
image's own command applies the migrations and then serves, and this replaces that command for one
throwaway container.

Update without it and nothing is lost either, but the instance does not come back up. The application
finds `0_init` waiting, tries to create tables that are already there, stops on
`ERROR: relation "Account" already exists`, and takes the container down rather than serve against a
schema it does not trust; `docker compose logs app` names that line. The whole migration runs in one
transaction, so not one statement of it reached your tables. Two commands put it right, in this
order:

```bash
docker compose run --rm --entrypoint node_modules/.bin/prisma app migrate resolve --rolled-back 0_init
docker compose run --rm --entrypoint node_modules/.bin/prisma app migrate resolve --applied 0_init
```

Then `docker compose up -d` as usual. One case is not covered, and it is worth knowing it exists: a
database that stopped part-way through those 38, which is to say one whose last update failed on a
migration and was left there. It fails on `0_init` with that same sentence, so the error cannot tell
it apart from an up-to-date database, and answering it with `--applied` records a schema it does not
have. If your last update did not finish, say so in an issue rather than run the command above: that
database has to be brought up to date on the older sources first, which is a checkout away and not
something this page can turn into one line.

One update empties a field you may have been reading. Until this release, the address shown against
each session under Settings then Security was taken from the `X-Forwarded-For` a request carried,
which is a header and so is written by whoever sends it: anybody signing in chose the address that
screen displayed for them, and could choose yours. Sessions opened from now on carry the address the
connection came from, or the one your declared proxy wrote, and can be believed. The ones already open
cannot, and nothing left anywhere says which of them was observed and which was claimed, so the update
blanks that field on them rather than leave it standing as though it meant something. Those sessions
stay signed in, still listed by device and date; only the address goes, and only on the rows that
predate the update.

That second command is not the seconds a restart takes. The pull changed the sources, so the image is
built from them again, which on a small home machine is minutes rather than seconds, most of it the
interface being compiled, and Docker prints the build as it goes. The instance keeps answering
throughout, from the container still running the previous image. The interruption is the swap at the
end: for a few seconds the address answers nothing, which is the new container starting and applying
the new migrations before it serves.

A browser that already had the instance open is one visit behind it, and now says so. Badlen
registers a service worker, so a page load after an update comes from that browser's own cache and is
still the previous build, talking to an updated API. The open tab asks the instance which version it
is serving, roughly every half hour and whenever the tab comes back to the foreground; when the
answer is not the version the page itself was built from, one line appears at the bottom of the
screen offering to reload.

It is an offer and never more than that. It takes no focus, it sits under the dialogs so it cannot
land over a form being filled in, and its Later button sends it away for good for that version, in
this tab and in the next one. The reload
it offers is the one worth taking: it refreshes the service worker first, so the page that comes back
is the new build rather than the cached one, and the session and the figures survive it. Ignoring it
entirely costs nothing beyond staying on the old interface until the next reload.

Settings > About says which version is running, on every installation. It reads the `VERSION` file
committed in the repository, which the image carries, so it works on a build made from a downloaded
source archive with no git history at all. That is the number to quote in a bug report. Between two
releases it carries a `-dev` suffix, meaning a build made from `main` rather than from a tag;
`docker compose logs app` still names every migration applied on the way up.

That suffix is also the limit of the offer above. The number moves when a release is cut, so two
rebuilds from `main` between two releases carry the same version and an open tab has nothing to
compare: it will not offer the reload, and a page load will still be answered out of the browser's
cache for that first visit. Following the tags is what makes an update announce itself; following
`main` means reloading the tab yourself after an update, as before.

Every update leaves the image it replaced on the machine, untagged, since only the tag moved to the
new one, and as big as it is: close to 800 MB apiece. `docker image prune` takes the untagged ones
away and nothing else; no image any container is using is untagged.

### Moving the database to a new PostgreSQL major

When the `postgres` image changes major version, that is not enough. PostgreSQL refuses to start on a
data directory written by an earlier major, so the data has to be dumped and reloaded. Since 18 the
image also owns `/var/lib/postgresql` instead of `data` inside it, and it refuses to start on a volume
laid out the old way rather than ignoring it, so a stack that has not been moved across fails visibly
and changes nothing.

From a stack still running on the old major, meaning the `git pull` is done and the
`docker compose up -d --build` that follows it is not:

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose stop app
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  pg_dump -h db -U badlen -d badlen > badlen-dump.sql
grep -c 'PostgreSQL database dump complete' badlen-dump.sql   # must print 1
docker compose down
docker volume rm badlen_pgdata
docker compose up -d --wait db
docker run --rm -i --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h db -U badlen -d badlen -v ON_ERROR_STOP=1 < badlen-dump.sql
docker compose up -d app
```

`badlen` is the `POSTGRES_USER` from `.env`, and the app is stopped first so nothing writes during the
dump. Both client containers run the new major on purpose: `pg_dump` should be at least as new as the
server the file is reloaded into, and the file it writes uses psql meta-commands an older `psql` does
not know. Once the volume is gone `badlen-dump.sql` is the only copy of the old database, so keep it
until you have logged in and seen your figures.

`--wait` on the `up` is not a nicety. The volume was just deleted, so this start is the one where the
database creates its cluster from nothing, and for some ten seconds the container is up and the
server is not listening. Without it, `up -d` hands back as soon as the container exists and `psql`
lands on `Connection refused` at the one moment when the dump file is your only copy.

### When the update ran first

Running the ordinary update on a major change is not a mistake you pay for, but it does take the old
server away before you have dumped it. `docker compose up -d --build` builds the image, recreates the
database container on the new major, waits for a health it never gets, and exits 1 on
`dependency failed to start: container badlen-db-1 is unhealthy`. `docker compose logs db` says why,
repeated once per restart:

```
Error: in 18+, these Docker images are configured to store database data in a format
       which is compatible with "pg_ctlcluster" ...
       Counter to that, there appears to be PostgreSQL data in:
         /var/lib/postgresql
```

That is the refusal doing its job: the server stopped before touching anything, so the volume still
holds your database exactly as the old major left it. What you no longer have is a server able to
read it, and the sequence above starts from one. Bring it back beside the stack, on the same volume
and in the layout it was written in. The volume says which major wrote it:

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose stop app db
docker run --rm -v badlen_pgdata:/vol alpine cat /vol/PG_VERSION   # the major to bring back, e.g. 16
docker run --rm -d --name badlen-db-old --network badlen_default \
  -e POSTGRES_PASSWORD="$PGPASSWORD" -v badlen_pgdata:/var/lib/postgresql/data postgres:16-alpine
until docker exec badlen-db-old pg_isready -U badlen -q; do sleep 1; done
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  pg_dump -h badlen-db-old -U badlen -d badlen > badlen-dump.sql
grep -c 'PostgreSQL database dump complete' badlen-dump.sql   # must print 1
docker stop badlen-db-old
```

Then carry on with the sequence above from its `docker compose down`, the dump already taken. Do not
run its `pg_dump` against `db` while the stack is in this state: a container stuck in a
restart loop has no name on the network, so what you get is
`could not translate host name "db" to address`, an empty `badlen-dump.sql`, and a `0` from
the line that must print `1`. Stop there if you see that `0`; the two commands after it delete the
volume.

## Running from source

Self-hosting does not need it, but a contributor does: [CONTRIBUTING.md](../.github/CONTRIBUTING.md) has the
local setup (Postgres on its own, `pnpm dev`, API on `:3001` and web on `:5173`), the monorepo layout,
the quality gate and the end-to-end tests. [architecture.md](architecture.md) has the module map, the
data model and the request flow.

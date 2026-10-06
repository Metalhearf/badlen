---
title: 'Backing up, and getting it back'
sidebar:
  order: 2
---

Two ways out of a Badlen instance, and they are not interchangeable.

|                       | JSON export                                                            | `pg_dump`                                                  |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| What it holds         | one reader's data, in a readable and editable file                     | the whole database, every reader, byte for byte            |
| Where it goes back    | any Badlen, including a newer one, into an account that already exists | the same major version of PostgreSQL, into an empty volume |
| What it does not hold | API keys, your second factor                                           | nothing                                                    |
| Who it is for         | moving your data, keeping a copy you can read                          | restoring the machine                                      |

Take both. The JSON export is the one that survives a schema change; the dump is the one that
restores an instance without you signing up again.

## The JSON export

**Settings -> Data -> Your data -> Export my data.** The file lands in your downloads as
`badlen-export-<date>_<time>.json`, or `badlen-export-<date>_<time>.chiffre.json` when a passphrase
seals it. Two other buttons offer the same backup at the moment it is most wanted, in the wipe
confirmation and in the danger zone, and they write the same name: it says what the file holds, not
which button took it.

The `chiffre` marker is a middle segment and never the extension, so the `.json` stays last: the
import file picker keeps filtering on it, and an editor still opens a plain file as JSON. It is what
tells you apart, six months later in a folder, the copy you can read from the one you cannot open
without the passphrase you were asked to keep.

That button takes a **full** export, and so does the route when nothing says otherwise. It holds
everything that is lost forever if the database is gone, which is your accounts, holdings, balances,
operations, lots, deletions, categories, categorization rules, questionnaire, display preferences and
course progress, **and** the three tables a running instance is said to rebuild on its own: the daily
net worth points, the price history, and the achievement unlock dates.

Those three are in because they only half rebuild. A net worth point dated two years ago rests on the
balances and the prices of two years ago; an unlock date does not re-derive from a criterion that
merely happens to still be true today; and a refetched price series depends on a provider still
serving it. The cost is a much larger file once you have years of prices behind you, and that is the
price of the word backup.

The restricted scope still exists, and now has to be asked for by name. It leaves out those same
three tables, and nothing else:

```
GET /api/data/export?scope=personal
```

Nothing at all in that parameter is a full export: a scope nobody typed is a scope nobody chose,
and of the two ways to be wrong about an unspoken one, the one that carries too much loses nothing.

Anything else in it is refused, with a `400` naming the two scopes. That is not about the file: it
is about this route being the door your whole financial history leaves the application by. A request
for a part of it answered with all of it — over a typo, or over a scope renamed one day — hands out
more than was asked for and says nothing about having done so, since the only thing that records
which scope was served is the `"scope"` inside the file it hands back.

The file states its own scope in `"scope"`, and its format in `"schemaVersion"`. Version 4 is what
this build writes; it reads 1, 2, 3 and 4, and refuses anything else rather than half-reading it.
Version 4 added one key, `assets`: a security, a fund or a coin used to travel only inside the held
lines and the lots that named it, so one you no longer hold, its hand-typed TER and its whole price
series were in no file at all.

### The passphrase, and what it buys

Above the button the screen asks **which of two files you want**, as two cards to pick between:
without a passphrase, and with one. Each lists what its file holds and what it leaves behind, and
the plain one is picked when the page opens, so taking it is a decision you make in front of the
other one rather than a step you skipped.

Take the plain card and you get exactly the file described above: plain JSON, readable, editable by
hand, carrying no provider API key.

It does carry your **wallet addresses**, and that is worth knowing before you decide where the file
goes. An address is not a stored secret and never was: it sits in the clear on
`Account.connectorMeta` and travels with the account it belongs to, in both shapes of file. A plain
export is therefore a file that ties you to a public, permanent on-chain balance, which is the one
thing in it that stays true after you delete the file.

Take the sealed card and a passphrase field appears under it, and two things change at once. The
file additionally carries your **provider API keys**, which nothing else in a backup has ever
carried, and the whole file is encrypted, so it is no longer readable or editable, addresses
included. You are choosing which of the two properties you want on this copy; taking one of each is
a perfectly reasonable habit.

That field is not optional once the card is picked. Leaving it empty stops the export rather than
falling back to the plain file, with a message saying so and pointing at the other card: the two
ways to end up with a readable file are both deliberate, and neither is a typo.

The key is derived from your passphrase with **argon2id**, salted per file, 64 MiB of memory and
three passes. That is deliberately slow: a passphrase is short and typed by a person, so the
derivation is the only thing between a stolen file and its contents, and a plain hash would be
billions of guesses a second on rented hardware. The salt and the parameters travel inside the
file, so the file opens on any Badlen without you writing anything down.

It is derived from your passphrase and from nothing else. In particular it never touches
`SECRET_ENCRYPTION_KEY`: that key lives in your `.env`, and a backup that needed it would stop
opening the day you regenerated it, which is the failure this design exists to avoid.

The button sends its request as `POST /api/data/export` with `{"scope": "full", "passphrase": "..."}`
rather than through the `GET` above, and that is the only reason the two exist side by side: a
passphrase in a query string is a passphrase in your access log and in your browser history. The
`POST` defaults the scope the same way round, `full` unless `personal` is asked for by name, and with
no passphrase it answers byte for byte what the `GET` answers. Both refuse a scope they cannot
honour, in the same words and against the same two values. Send `"full"` or `"personal"` exactly, or
send nothing and take `full`.

> **Losing the passphrase loses the backup. There is no recourse, and none can be added.**
> Nobody can reset it, there is no recovery code, and no support address helps. The instance that
> wrote the file cannot open it either. If the file matters, the passphrase belongs in your
> password manager the moment you type it, not in your memory.

### Restoring it

**Settings -> Data -> Your data -> Import a file.** The restore merges into the account you are
signed in as. It never creates an account and never changes who you are, so on a fresh instance you
sign up first, with any email and password you like, and restore into that.

Both shapes go in through the same button. An encrypted file is recognised on sight and asks for
its passphrase before anything is written; a wrong one is refused outright, with nothing restored,
because the file authenticates itself before a single byte of it is read back. It never produces a
half-plausible restore to clean up after.

What comes back is stated, not assumed: the page prints **which of the two shapes it received**,
one count per table, and under it every line the restore declined to write with the reason it
declined. Read that list. A restore that came back short says so there.

Secrets from an encrypted file are re-encrypted under the `SECRET_ENCRYPTION_KEY` of the instance
doing the restoring, which is why a sealed backup opens on a machine that never saw the old key.

Restoring the same file twice changes nothing. Every table is matched on a natural key before it is
written, so a second restore reports zeroes.

### If a restore is interrupted, run the same file again

A restore is **not atomic**. It writes table after table, in one long sequence rather than inside a
single database transaction, so a browser closed halfway, a container restarted, a connection cut
leaves the account in an intermediate state: some tables back, some not, and no error page to tell
you which.

The recovery is one line: **import the same file again.** That is enough, and it is enough for the
same reason a second restore of a complete file reports zeroes. Every row is matched on a natural
key before it is written, never on a database id: an account by its name, a balance by its account
and its date, an operation by its fingerprint, a category by its name and its parent, a price by its
asset and its day. Rows that landed the first time are recognised and skipped; rows that never
landed are written. Deduplication does the rest, and it is the same code path either way, so there
is no special recovery mode to get wrong.

Read the counts the second run prints. A run that finishes on a complete file reports zeroes
everywhere; anything it does report is what the interrupted run had not yet written.

The one thing not to do is to restore a **different** file in the hope of filling the gap. The two
would merge, not replace, and you would be reading a mix of two backups.

Making the restore atomic was considered and rejected. It would hold a write lock for the whole
duration, thread a transactional client through some ten methods, and, on a large file, risk
exceeding the transaction timeout, which turns a partial restore into no restore at all. A restore
you can simply run again is the cheaper guarantee, and the one that does not fail worse.

### What an export never carries

- **API keys.** A key is shown once when it is issued; a restored hash would name a secret
  nobody holds. Issue new ones.
- **Your second factor**: its secret and your recovery codes. The secret is encrypted at rest
  under `SECRET_ENCRYPTION_KEY` and no export decrypts it, a passphrase-encrypted one included,
  since a passphrase only ever opens the provider keys below. A restored account has no
  two-factor authentication, and turning it back on means enrolling afresh in your authenticator
  app. Your old enrolment still shows codes; nothing reads them any more.

And, in an **unencrypted** file only:

- **Your provider API keys**: the Moralis one, and any row an older build stored under another
  provider name. A plain file carries none, on purpose: it is a file anybody who finds it can
  read. Export with a passphrase to carry them. Wallet addresses are not on this list and never
  were: they are not credentials, they ride in the clear on `connectorMeta` and both shapes of
  file have them.

The restore names all of these every time, so this is not something to remember.

## The `pg_dump` copy

This is the copy that puts a machine back. Run it with the app stopped, so nothing writes during the
dump:

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose stop app
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  pg_dump -h badlen-db -U badlen -d badlen > badlen-$(date +%F).sql
grep -c 'PostgreSQL database dump complete' badlen-$(date +%F).sql   # must print 1
docker compose start app
```

`badlen` is the `POSTGRES_USER` from your `.env`. The last line is the check worth keeping: a dump
that was cut short still leaves a large plausible file behind, and the completion marker is the only
thing that tells you it is whole.

Putting it back into an empty volume:

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose down
docker volume rm badlen_pgdata
docker compose up -d --wait db
docker run --rm -i --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h badlen-db -U badlen -d badlen -v ON_ERROR_STOP=1 < badlen-2026-08-01.sql
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h badlen-db -U badlen -d badlen -tAc \
  'select (select count(*) from "User"), (select count(*) from "Account"), (select count(*) from "Transaction")'
docker compose up -d app
```

The first line is the same one the dump block opens with, and it is repeated rather than assumed: a
restore happens in a terminal opened long after the backup was taken, and `-e PGPASSWORD` passes a
variable that is not there. What you get then is `password authentication failed for user "badlen"`,
which reads as a wrong password in `.env` rather than as an export missing from this shell.

`--wait` is not a nicety on the `up`. The volume you just deleted was the database's whole data
home, so this start is the one where it creates its cluster from nothing, and that takes some ten
seconds during which the container is up and the server is not listening. Without it, `up -d` hands
back the moment the container exists and `psql` lands on `Connection refused`.

`ON_ERROR_STOP=1` matters: without it `psql` reports every error and exits 0 anyway, and a restore
that failed halfway looks like one that worked.

The count is to the restore what the completion marker is to the dump, and it comes before the app
rather than after it: readers, accounts, operations. Three zeroes, or an error naming a relation
that does not exist, mean nothing was restored and the dump file is still your only copy. Bring the
app up on an empty database and it applies the migrations and serves a sign-up page, which looks
exactly like a first install, the one thing a restore is not supposed to look like.

Once the volume is gone the dump file is the only copy. Keep it until you have signed in and seen
your figures.

### A dump taken before 17 August 2026

A dump carries Prisma's own bookkeeping table along with your tables, so a file taken before that
date puts back a database that says it has run the 38 migrations the schema used to be built from.
The schema is now built by a single migration called `0_init`, which produces exactly the same
tables, and a restored database has to be told it is already there before the last line of the block
above:

```bash
docker compose run --rm --entrypoint node_modules/.bin/prisma app migrate resolve --applied 0_init
```

Skip it and `docker compose up -d app` brings back a container that stops on
`ERROR: relation "Account" already exists` instead of serving. Nothing is lost when that happens: the
migration runs in one transaction and no statement of it reaches your tables. The recovery is
`migrate resolve --rolled-back 0_init`, in the same shape as the line above, then that line, then the
`up` again. [self-hosting.md](self-hosting.md), under Updating, says the same thing for an
installation that is updated rather than restored.

A dump taken after that date needs none of this: it already carries the row.

### Restoring under a different `SECRET_ENCRYPTION_KEY`

The dump holds the ciphertext of the two encrypted columns and none of the key: the key is in your
`.env`, and only there. Restoring into an instance whose `.env` carries another one is therefore a
restore that half works, and it is worth knowing exactly which half before you find out.

Everything you keep figures in comes back untouched, because none of it was ever encrypted:
accounts, balances, operations, holdings, prices, snapshots, categories, achievements. Your password
comes back too, so you sign in normally. What does not come back is the two things that were sealed
with the key that is gone.

**Your provider API keys.** The row is there, the last four characters beside it are in the clear,
and the value cannot be read. Settings -> Access marks such a key **unreadable** rather than
configured, and says to paste it again; a wallet sync refuses with the same sentence rather than
blaming the provider. Delete the line, paste the key, and that half is over.

**Your second factor.** An account with 2FA on cannot be signed into with its authenticator any
more: the code is correct and the secret it is checked against cannot be opened, so the answer is
`Code requis`, the same one an empty field gets. Sign in with one of the **recovery codes** printed
when 2FA was turned on. That works, and it is the only thing that does.

Each sign-in spends one recovery code, so the way out is to turn 2FA off once you are in. Settings
-> Security says the stored secret is unreadable and asks for your **password** instead of a code,
because a code is exactly what nothing here can check any more. Confirm it and the second factor is
off, the unreadable secret and the leftover recovery codes gone with it; sign in with your password
alone from then on, and turn 2FA back on whenever you like, which mints a secret under the key this
instance actually runs on. Only that one account is concerned, and only while its secret cannot be
opened: everywhere else, turning 2FA off still takes a code.

If you would rather keep the second factor as it is, mint a fresh set of recovery codes from the
same screen before you run out. That needs no code either, only the session you are already in.

So a key you no longer have costs you your provider keys and one round trip through 2FA for the
accounts that had it. Neither loses a figure. It is still the one file to keep beside the dump.

## Checking that a backup is real

A backup nobody has restored is a hypothesis. Testing it does not touch your instance, but it
cannot be a second `docker compose up` either: both compose files pin their container names
(`badlen-db`, `badlen-app`), so a second copy of the stack would replace the running one rather
than sit beside it. Build the image under a name of your own and run the pair by hand.

```bash
# 1. A network and a database that are nobody else's.
docker network create badlen-restore-test
docker run -d --name badlen-restore-db --network badlen-restore-test \
  -e POSTGRES_USER=rt -e POSTGRES_PASSWORD=rt -e POSTGRES_DB=rt \
  -v badlen-restore-test-pgdata:/var/lib/postgresql postgres:18-alpine

# 2. The application, on a port nothing else uses. It applies the migrations itself
#    before it serves, so there is no separate schema step.
docker build -t badlen-restore-test -f Dockerfile.api --target runtime .
docker run -d --name badlen-restore-app --network badlen-restore-test -p 8099:3001 \
  -e DATABASE_URL='postgresql://rt:rt@badlen-restore-db:5432/rt?schema=public' \
  -e JWT_ACCESS_SECRET="$(openssl rand -hex 32)" \
  -e SECRET_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  -e WEB_ORIGIN=http://localhost:8099 \
  badlen-restore-test

# 3. Open http://localhost:8099, sign up with anything, import your file.

# 4. Take it all down. Nothing here outlives the drill, the image included:
#    it is a 700 MB copy of your instance, and it is the one piece that stays
#    behind unnoticed because nothing lists it next to the containers.
docker rm -f badlen-restore-app badlen-restore-db
docker volume rm badlen-restore-test-pgdata
docker network rm badlen-restore-test
docker rmi badlen-restore-test
```

Both secrets on that `docker run` are generated rather than typed, and the access one especially:
the boot check refuses a `JWT_ACCESS_SECRET` shorter than 16 characters, and a container it refuses
exits at once, after applying the migrations. Nothing then listens on 8099, so the browser you were
told to open answers nothing at all, and the refusal is only in `docker logs badlen-restore-app`,
where it names the variable.

The encryption key on the line under it is a new one every time, and that is the point of the
drill rather than a shortcut: a sealed file opens here, on an instance that has never seen the key
of the one that wrote it.

Then compare three figures against the real instance: the net worth, the number of operations on
your busiest account, and one line's cost basis. Those three catch a restore that came back short.

The repository does the same thing under assertion rather than by eye:
`apps/api/src/data-io/roundtrip.live.test.ts` fills an account, exports it, has its volume deleted,
restores into an empty database and compares the two column by column. Its header carries the exact
commands. It needs a database it may destroy, so it runs only when `LIVE_DB_URL` names one: on a
worktree that is when you start the container its header describes, and in CI the `live` job of
`.github/workflows/ci.yml` sets the variable, walks `apps/api/src` for the `*.live.test.ts` files
itself and asserts that every one of them ran and none skipped. Deliberately no count: a number
written there would fail the job on the next commit that adds a live test. Locally, without that
variable, it skips.

## How often

The JSON export is one click, so take one before anything that changes the shape of your data: an
update, the import of a new bank, a bulk edit. The `pg_dump` copy is worth a cron entry.

Neither is a backup while it sits on the same disk as the database.

## Before erasing your figures

Settings > Data offers a third thing, between resetting the progress and deleting the account:
erasing every figure and keeping the account. It takes the accounts, positions, balances,
transactions, categories, snapshots, provider keys and the investor questionnaire, and leaves your
email, your password, your second factor, your API keys and your achievements, so you stay signed in
and can restore a file straight afterwards.

Its confirmation offers the same full export, and taking it is the whole point. One thing it removes
is not re-typed but re-downloaded: the price history goes with the securities, so a portfolio held
for years loses years of daily quotes, one provider call per day to get back. An export taken a
minute earlier hands them back at once.

## Where next

Two directions from here. [self-hosting.md](self-hosting.md) is the instance these files come out
of: the compose file, the volume that holds the database, and updating without losing it -- which is
the moment a backup exists for. [architecture.md](architecture.md) is what the files carry: the
data model, `Decimal` amounts, and the `userId` scoping that makes one export one reader.

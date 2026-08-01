# Backing up, and getting it back

Two ways out of a Badlen instance, and they are not interchangeable.

|                       | JSON export                                                            | `pg_dump`                                                  |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| What it holds         | one reader's data, in a readable and editable file                     | the whole database, every reader, byte for byte            |
| Where it goes back    | any Badlen, including a newer one, into an account that already exists | the same major version of PostgreSQL, into an empty volume |
| What it does not hold | encrypted secrets, API keys, import mapping profiles                   | nothing                                                    |
| Who it is for         | moving your data, keeping a copy you can read                          | restoring the machine                                      |

Take both. The JSON export is the one that survives a schema change; the dump is the one that
restores an instance without you signing up again.

## The JSON export

**Settings -> Account -> Your data -> Export my data.** The file lands in your downloads as
`badlen-export-<date>_<time>.json`.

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

Anything else in that parameter, including nothing at all, is a full export: of the two ways to
misread a scope, the one that carries too much loses nothing.

The file states its own scope in `"scope"`, and its format in `"schemaVersion"`. Version 3 is what
this build writes; it reads 1, 2 and 3, and refuses anything else rather than half-reading it.

### Restoring it

**Settings -> Account -> Your data -> Import a file.** The restore merges into the account you are
signed in as. It never creates an account and never changes who you are, so on a fresh instance you
sign up first, with any email and password you like, and restore into that.

What comes back is stated, not assumed: the page prints one count per table, and under it every
line the restore declined to write with the reason it declined. Read that list. A restore that came
back short says so there.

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

- **Encrypted secrets** (wallet addresses, provider API keys). They are encrypted with
  `SECRET_ENCRYPTION_KEY`, which lives in your `.env` and not in the file. A connector account comes
  back as a manual one until you enter its address again.
- **Read-only API keys.** A key is shown once when it is issued; a restored hash would name a secret
  nobody holds. Issue new ones.
- **Import mapping profiles.** The column mapping of a bank CSV is re-made on the next import.

The restore names all three every time, so this is not something to remember.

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
docker compose down
docker volume rm badlen_pgdata
docker compose up -d db
docker run --rm -i --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h badlen-db -U badlen -d badlen -v ON_ERROR_STOP=1 < badlen-2026-08-01.sql
docker compose up -d app
```

`ON_ERROR_STOP=1` matters: without it `psql` reports every error and exits 0 anyway, and a restore
that failed halfway looks like one that worked.

Once the volume is gone the dump file is the only copy. Keep it until you have signed in and seen
your figures.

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
  -e JWT_ACCESS_SECRET=throwaway \
  -e SECRET_ENCRYPTION_KEY="$(openssl rand -base64 32)" \
  -e WEB_ORIGIN=http://localhost:8099 \
  badlen-restore-test

# 3. Open http://localhost:8099, sign up with anything, import your file.

# 4. Take it all down. Nothing here outlives the drill.
docker rm -f badlen-restore-app badlen-restore-db
docker volume rm badlen-restore-test-pgdata
docker network rm badlen-restore-test
```

Then compare three figures against the real instance: the net worth, the number of operations on
your busiest account, and one line's cost basis. Those three catch a restore that came back short.

The repository does the same thing under assertion rather than by eye:
`apps/api/src/data-io/roundtrip.live.test.ts` fills an account, exports it, has its volume deleted,
restores into an empty database and compares the two column by column. Its header carries the exact
commands. It is skipped unless `LIVE_DB_URL` is set, because it needs a database it may destroy.

## How often

The JSON export is one click, so take one before anything that changes the shape of your data: an
update, the import of a new bank, a bulk edit. The `pg_dump` copy is worth a cron entry.

Neither is a backup while it sits on the same disk as the database.

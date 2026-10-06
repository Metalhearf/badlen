---
title: Recovering the old server
description: Dumping the database when the major upgrade ran before you did, by bringing the old PostgreSQL back beside the stack.
sidebar:
  order: 10
---

Running [an ordinary update](/administration/updating/) on a major change is not a mistake you pay
for, but it does take the old server away before you have dumped it. This page brings it back, long
enough for the dump, and then hands you to
[PostgreSQL major upgrade](/administration/postgresql-major/) to finish.

## What you are looking at

`docker compose up -d --build` builds the image, recreates the database container on the new major,
waits for a health it never gets, and exits 1 on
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
read it.

## Bringing one back

Beside the stack, on the same volume and in the layout it was written in. The volume says which
major wrote it:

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

Then carry on with [PostgreSQL major upgrade](/administration/postgresql-major/) from its
`docker compose down`, the dump already taken.

:::danger
Do not run that page's `pg_dump` against `db` while the stack is in this state. A container stuck in
a restart loop has no name on the network, so what you get is
`could not translate host name "db" to address`, an empty `badlen-dump.sql`, and a `0` from the line
that must print `1`. Stop there if you see that `0`: the two commands after it delete the volume.
:::

---
title: Taking backups
description: The two copies a Badlen instance can produce, how to take the pg_dump one, and how often each is worth taking.
---

Take both: the JSON export survives a schema change, and the dump restores a whole instance
without anyone signing up again.

|                       | JSON export                                                            | `pg_dump`                                                  |
| --------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------- |
| What it holds         | one reader's data, in a readable and editable file                     | the whole database, every reader, byte for byte            |
| Where it goes back    | any Badlen, including a newer one, into an account that already exists | the same major version of PostgreSQL, into an empty volume |
| What it does not hold | API access keys, your second factor; provider keys unless sealed       | the `SECRET_ENCRYPTION_KEY` that opens its secrets         |
| Who it is for         | moving your data, keeping a copy you can read                          | restoring the machine                                      |

Each reader takes the JSON export with their own button, under Settings → Data. This page covers
the operator's copy. [Restoring an export](/administration/restore/) and [Reloading a
dump](/administration/reload-dump/) cover putting each one back.

## The `pg_dump` copy

Run it with the app stopped, so nothing writes during the dump:

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose stop app
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  pg_dump -h db -U badlen -d badlen > badlen-$(date +%F).sql
grep -c 'PostgreSQL database dump complete' badlen-$(date +%F).sql   # must print 1
docker compose start app
```

`badlen` is the `POSTGRES_USER` from your `.env`, and `db` is the database service's name on the
stack's own network. The `grep` line is the check worth keeping: a dump that was cut short still
leaves a large, normal-looking file behind, and only the completion marker tells you it is whole.

Keep a copy of `.env` with the dump, or at least its `SECRET_ENCRYPTION_KEY` line. The dump holds
six secrets encrypted under that key (second factors, provider keys, relay opening codes, read-only
link addresses and codes and the mail server password), and [Restoring under another
key](/administration/reload-dump/#under-another-key) says what a restore without it loses.

## How often

The JSON export is one click, so take one before anything that changes the shape of your data: an
update, the import of a new bank, a bulk edit. The `pg_dump` copy deserves a cron entry.

If you are the only one who runs this instance, ask who would know how after you, and name them
under _Who to call_ in the [letter to your family](/settings-and-security/hand-over/): a
backup nobody can restore is not one.

:::danger
Neither is a backup while it sits on the same disk as the database.
:::

## Before erasing your figures

**Erase my financial data**, under Settings → Data between the resets and **Delete my account**,
empties the account and keeps it. It removes the accounts with their lines, balances,
operations and lots, the securities and their prices, the categories and rules, the history
points, the goals, the provider keys and the investor questionnaire. It keeps your email, password,
second factor, API access keys, preferences, course progress and achievements, so you stay signed in
and can restore a file straight afterwards.

Take the full export its confirmation offers. The price history goes with the securities, so a
portfolio held for years loses years of daily quotes, one provider call per day to get back; an
export taken a minute earlier hands them back at once.

Until a copy has been restored once, you do not know it works;
[Testing a backup](/administration/backup-drill/) shows how to check one.

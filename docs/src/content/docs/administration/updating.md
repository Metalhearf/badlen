---
title: Updating an instance
description: The two commands an ordinary update takes, how long the pull really is, what to do when the database refuses the new build, and why a tab left open still shows the previous build.
---

:::danger
Take a backup first, with whichever of the two in [Taking backups](/administration/backups/) you
use. An update brings the migrations it needs, a migration rewrites your tables, and there is no
undoing one.
:::

Then an ordinary update is two commands:

```bash
docker compose pull
docker compose up -d
```

With `BADLEN_VERSION=latest`, the default, that moves to the newest release. If you pinned a
version in `.env`, change that line first, to `0.2.0` for instance. The `docker-compose.yml`
itself rarely changes; the one attached to each release is the copy for that version.

The application applies its own new migrations before it serves, and names each one in
`docker compose logs app`.

Installing happens once, at [First start](/install/first-start/). This is the part that repeats.

## The cost of the first command

Nothing is compiled: the pull downloads the new image, about 100 MB compressed, and a few
seconds to a minute on a home connection is the usual cost.

The instance keeps answering throughout, from the container still running the previous image. The
only interruption is the swap at the end: for a few seconds the address answers nothing, while the
new container starts and applies the new migrations.

## A database the new build refuses

The application checks the records Prisma keeps in the database before it applies any migration, and
stops rather than touch a history it does not recognise. The container then restarts in a loop, as
[Startup failures](/administration/startup-failures/) describes, and `docker compose logs app`
names the case.

`The records Prisma keeps for itself in this database are at a contract the installed Prisma does not
know` means this build is older than the database: go back to the newer version rather than downgrade. A migration cannot be undone, so
the way back to an older version is a backup taken before the update.

Since 2026-11-12 the instance compares email addresses in lower case, and the update that brings
this lowercases the stored ones. Two accounts whose addresses differ only by case would then be
one address, so the update stops instead and the log lists them as
`Some accounts differ only by the case of their email address: alice <Alice@example.org>, …`.
Which account keeps the address is yours to decide: give the others another one, then start again
and the update carries on where it stopped.

```bash
docker compose exec db psql -U badlen -d badlen -c \
  "UPDATE \"User\" SET email = 'alice.old@example.org' WHERE username = 'alice-old'"
docker compose up -d
```

## Tabs left open during an update

After an update, a tab that already had the instance open keeps showing the previous build.
Badlen registers a service worker, which serves pages from the browser's cache, so the old
interface ends up talking to the updated API.

Roughly every half hour, and whenever you come back to the tab, the page asks the instance which
version it is serving. If the answer differs from its own version, a line appears at the bottom of
the screen offering to reload. The number only changes when a release is published, so the line
appears whenever the update moves you to another release, from `0.1.0` to `0.2.0` for instance. Two
builds of `main` you made yourself with no release between them carry the same number: after such
an update, reload open tabs yourself.

The line takes no focus and stays under dialogs, so it never covers a form being filled in.
**Later** hides it until the next version, in this tab and in any you open afterwards. **Reload**
refreshes the service worker first, so the reloaded page is the new build, and you keep your
session and your figures.

## The running version

Settings → About shows it, on every installation. The published image carries the release's
number, and that is the one to quote in a bug report. An image you built yourself from `main` carries a `-dev` suffix instead, meaning a build
from `main` rather than from a tag; `docker compose logs app` still names every migration applied
on the way up.

## The image it replaced

Every update leaves the image it replaced on the machine, untagged when it came under `latest`,
since only the tag moved to the new one, and just as big once unpacked: close to 500 MB apiece. `docker image prune` removes the untagged ones and
nothing else; no image a container is using is untagged.

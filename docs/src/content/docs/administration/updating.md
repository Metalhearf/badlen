---
title: Updating an instance
description: The two commands an ordinary update takes, how long the rebuild really is, what to do when the database refuses the new build, and why a tab left open still shows the previous build.
---

:::danger
Take a backup first, with whichever of the two in [Taking backups](/administration/backups/) you
use. An update brings the migrations it needs, a migration rewrites your tables, and there is no
undoing one.
:::

Then an ordinary update is two commands:

```bash
git pull
docker compose up -d --build
```

The application applies its own new migrations before it serves, and names each one in
`docker compose logs app`.

Installing happens once, at [First start](/install/first-start/). This is the part that repeats.

## The cost of the second command

The pull changed the sources, so the image is built from them again. On a small home machine that
takes minutes rather than seconds, mostly to compile the interface, and Docker prints the build as
it goes.

The instance keeps answering throughout, from the container still running the previous image. The
only interruption is the swap at the end: for a few seconds the address answers nothing, while the
new container starts and applies the new migrations.

## A database the new build refuses

The application checks the records Prisma keeps in the database before it applies any migration, and
stops rather than touch a history it does not recognise. The container then restarts in a loop, as
[Startup failures](/administration/startup-failures/) describes, and `docker compose logs app`
names the case.

`The records Prisma keeps for itself in this database are at a contract the installed Prisma does not
know` means this build is older than the database: go back to the newer sources rather than downgrade. A migration cannot be undone, so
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
appears when a release was published between the old build and the new one, from `0.1.0-dev` to
`0.2.0-dev` for instance. Two builds of `main` with no release between them carry the same number:
after such an update, reload open tabs yourself.

The line takes no focus and stays under dialogs, so it never covers a form being filled in.
**Later** hides it until the next version, in this tab and in any you open afterwards. **Reload**
refreshes the service worker first, so the reloaded page is the new build, and you keep your
session and your figures.

## The running version

Settings → About shows it, on every installation. It reads the `VERSION` file committed in the
repository, which the image carries, so it works on a build made from a downloaded source archive
with no git history at all. That is the number to quote in a bug report. Between two releases it
carries a `-dev` suffix, meaning a build made from `main` rather than from a tag;
`docker compose logs app` still names every migration applied on the way up.

## The image it replaced

Every update leaves the image it replaced on the machine, untagged, since only the tag moved to the
new one, and just as big: close to 800 MB apiece. `docker image prune` removes the untagged ones and
nothing else; no image a container is using is untagged.

---
title: Updating an instance
description: The two commands an ordinary update takes, how long the rebuild really is, what to do when the database refuses the new build, and why an open tab is one visit behind afterwards.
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

The application applies its own new migrations before it serves. An instance installed before
2026-11-04 also adopts by itself the single migration that replaced the earlier ones, and says so
in one line of `docker compose logs app`.

Installing happens once, at [First start](/install/first-start/). This is the part that repeats.

## The cost of the second command

The pull changed the sources, so the image is built from them again. On a small home machine that
takes minutes rather than seconds, mostly to compile the interface, and Docker prints the build as
it goes.

The instance keeps answering throughout, from the container still running the previous image. The
only interruption is the swap at the end: for a few seconds the address answers nothing, while the
new container starts and applies the new migrations.

## A database the new build refuses

The application checks the migrations the database already carries before it applies any, and stops
rather than touch a history it does not recognise. The container then restarts in a loop, as
[Startup failures](/administration/startup-failures/) describes, and `docker compose logs app`
names the case:

| The log says                                                                   | What to do                                                                                      |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `The database carries the migration …, from before the baseline of 2026-08-17` | update first to a build made between 2026-08-17 and 2026-11-04, start it once, then to this one |
| `The database stopped part-way through the migrations replaced by 0_init`      | the same: let a build from before 2026-11-04 finish them, then start this one again             |
| `The database carries the migration …, which this build does not`              | this build is older than the database: go back to the newer sources rather than downgrade       |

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

Nothing is tagged yet, so the intermediate build is a commit picked by date. Build it, wait until
`docker compose ps` shows the app `healthy`, then come back to `main`:

```bash
git checkout "$(git rev-list -1 --before=2026-11-03 main)"
docker compose up -d --build
git checkout main
docker compose up -d --build
```

The last line of the table is what going back to an older build after an update looks like. A migration cannot be
undone, so the way back to an older version is a backup taken before the update.

## The tab that is one visit behind

Today, reload any open tab yourself after an update. A browser that already had the instance open
keeps showing the previous build: Badlen registers a service worker, so a page load comes from that
browser's own cache, talking to an updated API.

The application has an offer for this, which does not fire yet. The open tab asks the instance
which version it is serving, roughly every half hour and whenever the tab comes back to the
foreground; when the answer differs from the version the page was built from, one line appears at
the bottom of the screen offering to reload. The version only moves when a release is cut, and
nothing has been released yet: every build from `main` carries the same number, so the tab has
nothing to compare. The offer starts working at the first released version, which is also when
following the tags becomes an option.

Once it shows, the line takes no focus and sits under the dialogs, so it cannot cover a form being
filled in. **Later** dismisses it for good for that version, in this tab and the next. The reload it
offers refreshes the service worker first, so the page that comes back is the new build rather than
the cached one, and the session and the figures survive it.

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

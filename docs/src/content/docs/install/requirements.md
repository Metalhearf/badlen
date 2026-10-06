---
title: Requirements
description: What the machine needs before installing Badlen, and what the stack is once it runs.
sidebar:
  order: 1
---

Docker with Docker Compose, and a few minutes for the first build. That is the whole
list: there is no runtime to install, no database to set up by hand and no web server to
configure.

## What runs

The stack is two containers. One is PostgreSQL 18. The other is the application, which
serves the compiled interface and its API from the same origin, so there is one image,
one process and one address to put behind a reverse proxy — and no CORS arrangement to
make, since the session cookie never crosses an origin.

The application applies its own pending migrations before it accepts a single request.
Nothing else has to be run against the database, on the first start or on any later one.

## Disk and time

The first `docker compose up -d --build` builds the image from the sources, which on a
small home machine is minutes rather than seconds, most of it the interface being
compiled. Every start after that answers in about fifteen seconds.

The built image is close to 800 MB. Each later update leaves the image it replaced on the
machine, untagged and just as large, so a machine that updates often wants
`docker image prune` from time to time.

## Getting the sources

```bash
git clone https://github.com/Metalhearf/badlen.git
cd badlen
```

A source archive downloaded without git history works too: the version the instance
reports comes from the `VERSION` file committed in the repository, which the image
carries, rather than from a tag.

## Beside a development checkout

Running the self-hosted stack next to a development checkout of the same repository is
safe. Both compose files declare a service called `db`, but each one pins its own project
name — `badlen` for the self-hosted stack, `badlen-dev` for the development one — so
compose tells the two apart by project plus service and neither replaces the other's
containers or volume.

No service pins a `container_name`, which is deliberate: that name is global to the
Docker daemon rather than scoped to a project, so one pinned here would cap the machine
at a single stack whatever `-p` said.

Next: [Configuration](/install/configuration/), the three secrets that have to be set
before the first start.

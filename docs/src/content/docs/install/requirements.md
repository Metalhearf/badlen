---
title: Requirements
description: The machine Badlen needs before you install it, and the stack it runs as afterwards.
sidebar:
  order: 1
---

You need a 64-bit Linux machine with Docker and Docker Compose, about 1 GB of free disk for the
images, and a few minutes. There is no runtime to install, no database to set up by
hand and no web server to configure.

Badlen is under active development: the stack runs the image published for each release, and
the latest release is what you get unless you pin another.

## The machine

Any 64-bit Linux host that runs Docker. The two images the stack runs, Badlen's own and
the official PostgreSQL one, are both published for `amd64` and `arm64`, so an
ordinary x86 server and a 64-bit ARM board (a Raspberry Pi on a 64-bit system, an ARM
NAS) each qualify. A 32-bit ARM system does not: there is no image for it.

Nothing is compiled on your machine. Measured on a two-core machine, the application
sits around 225 MB and an idle PostgreSQL around 50 MB. Those figures come from one
machine and are not a certified minimum, but they give the order of magnitude: a few
hundred megabytes to run.

## Two containers

The stack is two containers. One is PostgreSQL 18. The other is the application, which
serves the compiled interface and its API from the same origin, so there is one image,
one process and one address to put behind a reverse proxy, with no CORS arrangement to
make, since the session cookie never crosses an origin.

The application applies its own pending migrations before it accepts a single request.
Nothing else has to be run against the database, on the first start or on any later one.

## Disk and time

The first `docker compose up -d` pulls the application image, about 100 MB compressed for
`amd64`, and the PostgreSQL one. Unpacked, the two take close to 1 GB. Every start after that takes about fifteen seconds.

Every update pulls another application image beside the previous one.
[Updating](/administration/updating/) explains what happens to the old one.

## Getting the image

The application is published at `ghcr.io/metalhearf/badlen`, public, tagged with each
release's version and with `latest`. The stack needs no clone of the repository: two
files, `docker-compose.yml` and `.env.example`, are all it reads, and
[Configuration](/install/configuration/) downloads them. That page holds the procedure;
there is nothing to run on this one.

To run your own changes instead, build the image from a clone and point the stack at it:
`docker build -f Dockerfile.api --target runtime -t ghcr.io/metalhearf/badlen:local .`,
then `BADLEN_VERSION=local` in `.env`. Building needs close to a gigabyte of free memory.

Next: [Configuration](/install/configuration/), the commands that put the stack up and
the file they read.

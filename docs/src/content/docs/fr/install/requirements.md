---
title: Prérequis
description: La machine qu'il vous faut pour installer Badlen, et ce qui tourne une fois l'installation faite.
sidebar:
  order: 1
---

Il vous faut une machine Linux 64 bits avec Docker et Docker Compose, environ 1 Go d'espace disque libre pour
les images, et quelques minutes. Aucun environnement d'exécution à
installer, aucune base de données à préparer à la main, aucun serveur web à configurer.

Badlen est en développement actif : la pile fait tourner l'image publiée pour chaque release, et
vous obtenez la dernière release sauf si vous en figez une autre.

## La machine

N'importe quel hôte Linux 64 bits capable de faire tourner Docker. Les deux images que
fait tourner la pile, celle de Badlen et l'image officielle de PostgreSQL, sont publiées
pour `amd64` et pour `arm64` : un serveur x86 ordinaire convient donc, tout comme une carte
ARM 64 bits (un Raspberry Pi sous un système 64 bits, un NAS ARM). Un système ARM 32 bits
ne convient pas, faute d'image pour lui.

Rien n'est compilé sur votre machine. Sur une machine à deux cœurs, l'application occupe
environ 225 Mo et PostgreSQL au repos environ 50 Mo. Ces chiffres viennent d'une seule
machine et ne constituent pas un minimum garanti, mais ils donnent l'ordre de grandeur :
quelques centaines de mégaoctets pour tourner.

## Deux conteneurs

La pile se compose de deux conteneurs. Le premier est PostgreSQL 18. Le second est
l'application, qui sert l'interface compilée et son API depuis la même origine. Il n'y a
donc qu'une image, un processus et une adresse à placer derrière un reverse proxy, et rien
à régler côté CORS, puisque le cookie de session ne change jamais d'origine.

L'application applique elle-même ses migrations en attente avant d'accepter la moindre
requête. Vous n'avez rien d'autre à lancer sur la base de données, ni au premier démarrage
ni aux suivants.

## Disque et temps

Le premier `docker compose up -d` télécharge l'image de l'application, environ 100 Mo
compressés pour `amd64`, et celle de PostgreSQL. Décompressées, les deux pèsent près de 1 Go.
Les démarrages suivants prennent une quinzaine de secondes.

Chaque mise à jour télécharge une nouvelle image de l'application à côté de la précédente. [Mettre à jour](/fr/administration/updating/) explique ce que devient
l'ancienne.

## Récupérer l'image

L'application est publiée sous `ghcr.io/metalhearf/badlen`, en accès public, avec une étiquette
par version et une étiquette `latest`. La pile n'a pas besoin du dépôt cloné : deux fichiers,
`docker-compose.yml` et `.env.example`, sont tout ce qu'elle lit, et
[Configuration](/fr/install/configuration/) les télécharge. C'est cette page qui décrit la
procédure ; ici, vous n'avez rien à exécuter.

Pour faire tourner vos propres modifications, construisez l'image depuis un clone et pointez la
pile dessus : `docker build -f Dockerfile.api --target runtime -t ghcr.io/metalhearf/badlen:local .`,
puis `BADLEN_VERSION=local` dans `.env`. La construction demande près d'un gigaoctet de mémoire
libre.

Étape suivante : [Configuration](/fr/install/configuration/), les commandes qui lancent
la pile et le fichier qu'elles lisent.

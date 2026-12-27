---
title: Mettre à jour une instance
description: Les deux commandes d'une mise à jour ordinaire, la durée réelle de la reconstruction, que faire quand la base refuse la nouvelle version, et pourquoi un onglet resté ouvert affiche encore l'ancienne version.
---

:::danger
Faites d'abord une sauvegarde, avec celle des deux méthodes de
[Sauvegarder](/fr/administration/backups/) que vous utilisez. Une mise à jour apporte
les migrations dont elle a besoin, une migration réécrit vos tables, et une migration ne
s'annule pas.
:::

Une mise à jour ordinaire tient ensuite en deux commandes :

```bash
git pull
docker compose up -d --build
```

L'application applique d'elle-même ses nouvelles migrations avant de répondre, et cite
chacune d'elles dans `docker compose logs app`.

L'installation ne se fait qu'une fois, comme l'explique [Premier
démarrage](/fr/install/first-start/). Cette page décrit ce qui se répète.

## La durée de la seconde commande

Le `pull` a modifié les sources, l'image est donc reconstruite à partir d'elles. Sur une
petite machine domestique, cela prend quelques minutes, surtout pour compiler
l'interface, et Docker affiche la construction au fur et à mesure.

Pendant tout ce temps, l'instance continue de répondre, depuis le conteneur qui fait
encore tourner l'ancienne image. L'interruption n'a lieu qu'à la toute fin, au moment du
remplacement : pendant quelques secondes, l'adresse ne répond plus, le temps que le
nouveau conteneur démarre et applique les nouvelles migrations.

## Une base que la nouvelle version refuse

Avant d'appliquer quoi que ce soit, l'application lit les enregistrements que Prisma tient
dans la base, et s'arrête plutôt que de toucher un historique qu'elle ne reconnaît pas. Le
conteneur redémarre alors en boucle, comme le décrit [Échecs au
démarrage](/fr/administration/startup-failures/), et `docker compose logs app` nomme le cas,
en anglais.

`The records Prisma keeps for itself in this database are at a contract the installed Prisma does not
know` signifie que cette version
est plus ancienne que la base : revenez aux sources plus récentes au lieu de rétrograder. Une
migration ne s'annule pas : le seul chemin vers une version antérieure est une sauvegarde
faite avant la mise à jour.

Depuis le 12 novembre 2026, l'instance compare les adresses e-mail en minuscules, et la mise
à jour qui l'apporte passe en minuscules celles qui sont enregistrées. Deux comptes dont les
adresses ne diffèrent que par la casse auraient alors la même ; la mise à jour s'arrête donc
et le journal les énumère :
`Some accounts differ only by the case of their email address: alice <Alice@example.org>, …`.
C'est à vous de choisir quel compte garde l'adresse : donnez-en une autre aux autres, puis
redémarrez, et la mise à jour reprend là où elle s'était arrêtée.

```bash
docker compose exec db psql -U badlen -d badlen -c \
  "UPDATE \"User\" SET email = 'alice.ancienne@example.org' WHERE username = 'alice-ancienne'"
docker compose up -d
```

## Les onglets restés ouverts

Après une mise à jour, un onglet où l'instance était déjà ouverte continue d'afficher l'ancienne
version. Badlen installe un service worker, qui sert les pages depuis le cache du navigateur :
c'est donc l'ancienne interface qui dialogue avec l'API mise à jour.

Toutes les demi-heures environ, et chaque fois que vous revenez sur l'onglet, la page demande à
l'instance quelle version elle sert. Si la réponse diffère de sa propre version, une ligne
apparaît en bas de l'écran et propose de recharger. Le numéro ne change qu'à la publication d'une
version : la ligne apparaît donc quand une version a été publiée entre l'ancienne construction
et la nouvelle, de `0.1.0-dev` à `0.2.0-dev` par exemple. Deux constructions de `main` sans
version publiée entre elles portent le même numéro : dans ce cas, rechargez vous-même les
onglets ouverts.

Cette ligne ne prend pas le focus et reste sous les fenêtres de dialogue, pour ne jamais recouvrir
un formulaire en cours de saisie. **Plus tard** la masque jusqu'à la version suivante, dans cet
onglet comme dans ceux que vous ouvrirez ensuite. **Recharger** met d'abord à jour le service
worker, pour que la page rechargée soit bien la nouvelle version, et vous gardez votre session et
vos chiffres.

## La version en service

Réglages → À propos l'indique, sur toute installation. La version vient du fichier
`VERSION` enregistré dans le dépôt et copié dans l'image : elle s'affiche donc même pour
une construction faite à partir d'une archive de sources téléchargée, sans historique git.
C'est ce numéro qu'il faut citer dans un rapport de bug. Entre deux versions publiées, il
porte le suffixe `-dev`, qui signale une construction faite depuis `main` plutôt que
depuis une étiquette ; `docker compose logs app` cite toujours chaque migration appliquée
au démarrage.

## L'ancienne image

Chaque mise à jour laisse sur la machine l'image remplacée, sans étiquette, puisque seule
l'étiquette est passée à la nouvelle, et elle garde toute sa taille : près de 800 Mo
chacune. `docker image prune` supprime les images sans étiquette et rien d'autre ; aucune
image utilisée par un conteneur n'en est dépourvue.

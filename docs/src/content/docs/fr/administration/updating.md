---
title: Mettre à jour une instance
description: Les deux commandes d'une mise à jour ordinaire, la durée réelle de la reconstruction, que faire quand la base refuse la nouvelle version, et pourquoi un onglet déjà ouvert a ensuite une visite de retard.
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

L'application applique d'elle-même ses nouvelles migrations avant de répondre. Une
instance installée avant le 4 novembre 2026 adopte aussi d'elle-même la migration unique qui a
remplacé les précédentes, et l'annonce par une ligne dans `docker compose logs app`.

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

Avant d'appliquer quoi que ce soit, l'application lit les migrations que la base porte
déjà, et s'arrête plutôt que de toucher un historique qu'elle ne reconnaît pas. Le
conteneur redémarre alors en boucle, comme le décrit [Échecs au
démarrage](/fr/administration/startup-failures/), et `docker compose logs app` nomme le cas.
Ces messages sont en anglais :

| Le journal dit                                                                 | Que faire                                                                                                                       |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `The database carries the migration …, from before the baseline of 2026-08-17` | passez d'abord par une version construite entre le 17 août et le 4 novembre 2026, démarrez-la une fois, puis revenez à celle-ci |
| `The database stopped part-way through the migrations replaced by 0_init`      | même remède : laissez une version antérieure au 4 novembre 2026 les terminer, puis redémarrez celle-ci                          |
| `The database carries the migration …, which this build does not`              | cette version est plus ancienne que la base : revenez aux sources plus récentes au lieu de rétrograder                          |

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

Aucune étiquette n'existe encore : la version intermédiaire est un commit choisi par sa
date. Construisez-la, attendez que `docker compose ps` affiche l'application en `healthy`,
puis revenez à `main` :

```bash
git checkout "$(git rev-list -1 --before=2026-11-03 main)"
docker compose up -d --build
git checkout main
docker compose up -d --build
```

La dernière ligne du tableau est ce que produit un retour à une version plus ancienne après
une mise à jour. Une migration ne s'annule pas : le seul chemin vers une version antérieure
est une sauvegarde faite avant la mise à jour.

## L'onglet qui a une visite de retard

Aujourd'hui, rechargez vous-même chaque onglet ouvert après une mise à jour. Un navigateur où
l'instance était déjà ouverte continue d'afficher l'ancienne version : Badlen installe un
service worker, si bien qu'un chargement de page vient du cache de ce navigateur, et cette
ancienne interface dialogue avec une API à jour.

L'application prévoit une alerte pour ce cas, qui ne se déclenche pas encore. L'onglet ouvert
demande à l'instance quelle version elle sert, environ toutes les demi-heures et chaque fois
qu'il repasse au premier plan ; si la réponse diffère de la version de la page elle-même,
une ligne apparaît en bas de l'écran et propose de recharger. Or le numéro ne change qu'à la
publication d'une version, et aucune n'a encore été publiée : toutes les constructions depuis
`main` portent le même numéro, et l'onglet n'a rien à comparer. L'alerte fonctionnera à
partir de la première version publiée, et c'est aussi à partir de là que vous pourrez
choisir de suivre les étiquettes.

Quand elle s'affichera, cette ligne ne prendra pas le focus et passera sous les fenêtres de
dialogue, pour ne jamais recouvrir un formulaire en cours de saisie. **Plus tard** la masque
définitivement pour cette version, dans cet onglet comme dans les suivants. Le rechargement
qu'elle propose met d'abord à jour le service worker, si bien que la page qui revient est
bien la nouvelle version et non celle du cache, et vous ne perdez ni votre session ni vos
chiffres.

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

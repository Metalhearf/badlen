---
title: Obtenir de l'aide
description: Les deux endroits où adresser un signalement, les cinq choses qui le rendent exploitable, et le seul type de problème qui ne doit jamais être public du tout.
sidebar:
  order: 3
---

Le dépôt reçoit les signalements à deux endroits, et ce que vous tenez décide lequel vous prenez.
Un défaut que vous savez reproduire et une fonctionnalité que vous voulez vont au
[gestionnaire d'issues](https://github.com/Metalhearf/badlen/issues), sous l'un des deux
modèles. Une question, un problème que vous ne savez pas encore nommer et une demande d'aide
à l'installation vont aux [Discussions](https://github.com/Metalhearf/badlen/discussions).
Ni l'une ni l'autre n'est un service d'assistance : une réponse est faite au mieux, pas
un engagement de service, dans les discussions comme ailleurs.

:::danger[Une vulnérabilité n'est ni une issue ni une discussion]
Signalez-la en privé, par
[Security → Advisories → Report a vulnerability](https://github.com/Metalhearf/badlen/security/advisories/new).
Si le signalement privé ne vous est pas accessible, ouvrez une issue publique disant
seulement que vous avez un rapport de sécurité et demandant un canal, sans aucun détail.
[SECURITY.md](https://github.com/Metalhearf/badlen/blob/main/.github/SECURITY.md) porte le
périmètre et ce que contient un rapport utile.
:::

## Avant d'écrire

Lisez [Dépannage](/fr/docs/help/troubleshooting/) pour ce qui casse dans une application en
marche, et [Échecs au démarrage](/fr/docs/administration/startup-failures/) pour une pile qui
ne monte pas. La plupart des premiers signalements sont l'un ou l'autre, et tous deux
nomment la ligne de journal à regarder.

## Un rapport de bug

Le modèle demande cinq choses, et les trois dernières sont ce qui décide si quelqu'un peut
agir dessus :

- **Ce qui s'est passé**, et ce que vous attendiez à la place.
- **Les étapes pour reproduire**, numérotées depuis un écran que vous pouvez nommer.
- **Le domaine** : l'interface, l'accessibilité, l'API, l'import et la restauration, les
  cours et les intégrations, l'authentification et les sessions, le déploiement, ou sans
  certitude.
- **La version**, telle que **Réglages → À propos** l'annonce. Un suffixe `-dev` veut dire
  une version construite depuis `main` plutôt que depuis une publication, ce qui vaut la
  peine d'être dit tel quel.
- **L'environnement** : comment vous le faites tourner, et le navigateur si le problème
  est dans l'interface.

Une case de journaux accueille `docker compose logs app` ou la console du navigateur quand
l'un ou l'autre est pertinent.

:::caution[Nettoyez les chiffres d'abord]
Badlen détient vos données financières, et une issue est publique et permanente. Retirez
les montants, les numéros de compte et les noms de tout ce que vous collez, un extrait de
journal et une capture d'écran compris.
:::

## Une demande de fonctionnalité

L'autre modèle demande le besoin plutôt que la réalisation : ce qui est impossible ou
pénible aujourd'hui, comment vous imaginez que cela marche si vous avez un avis, et le
domaine dont cela relève.

Un champ vaut la peine d'être rempli correctement. Une demande de nouvelle source de
données demande **quel fournisseur**, et s'il a un point d'accès gratuit ou sans clé :
Badlen ne livre que des sources qu'un auto-hébergeur peut atteindre sans contrat payant,
si bien qu'un fournisseur derrière un contrat est une demande impossible à retenir, quels
que soient ses mérites.

## Une question qui n'est pas un signalement

Les [Discussions](https://github.com/Metalhearf/badlen/discussions) la prennent, et avec
elle tout ce que vous ne savez pas encore énoncer en étapes : une installation qui ne
monte pas, un chiffre qui ne se lit pas comme vous l'attendiez, un choix que vous pesez.
Dites quelle page de ce site vous avez lue et ce qu'elle a laissé ouvert. C'est aussi ainsi
qu'une page d'ici se corrige. Ce qui sort d'une discussion comme un défaut reproductible
devient une issue ensuite.

Changer quelque chose vous-même, c'est [Contribuer](/fr/docs/contributing/).

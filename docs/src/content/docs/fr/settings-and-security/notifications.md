---
title: Notifications
description: Faites écrire Badlen sur votre propre serveur ntfy, un webhook ou votre e-mail quand quelque chose vous concerne, les montants restant exclus tant que vous ne les demandez pas.
sidebar:
  order: 6
---

**Réglages → Notifications.** Badlen tourne sans écran ouvert : il peut vous dire ce qui
demande votre attention au lieu d'attendre que vous regardiez. Il écrit sur un service que vous
faites tourner ou dans votre propre boîte, jamais sur un service qui serait le nôtre. Rien
n'est envoyé tant que vous n'avez pas activé **Envoyer des notifications**.

## Canaux

Choisissez un canal par compte :

- **ntfy.** L'adresse de votre sujet, serveur compris, par exemple
  `http://ntfy.maison.lan/badlen`. Badlen y publie sans identifiant : un sujet protégé par un mot
  de passe n'est pas encore pris en charge.
- **Webhook.** Toute adresse qui accepte un `POST` en JSON, Home Assistant ou Gotify par exemple.
  Le corps est celui de Badlen et porte `source` (toujours `badlen`), `event`, `title`, `message`
  et `at`, la date et l'heure de l'envoi. Un service qui attend une forme fixe, comme Discord, le
  refuse.
- **E-mail.** Le message part à l'adresse e-mail du compte, par le serveur de courrier de
  l'instance. Sans serveur, l'essai le dit ; un administrateur le configure dans
  [Administration](/fr/install/configuration/#le-serveur-de-messagerie).

L'adresse doit être une adresse `http` ou `https` complète, sans identifiant ni mot de passe.
Le réseau de l'instance lui est ouvert, puisque c'est là que vit d'ordinaire un serveur ntfy,
mais la plage de liaison locale sur laquelle les hébergeurs cloud répondent leurs métadonnées
(`169.254.0.0/16`) est refusée, ainsi qu'une redirection vers un autre endroit.

## Essayer

**Envoyer un essai** envoie un message par ce qui est à l'écran, enregistré ou non. Si le
service le refuse, l'écran dit ce qu'il a répondu, par exemple `401` ; s'il ne répond pas,
l'écran le dit aussi. Un message qui arrive prouve que le canal fonctionne.

## Les montants sont éteints par défaut

Un message est lu par un service tiers et s'affiche sur un écran verrouillé. Avec **Écrire les
montants dans les messages** éteint, un message dit ce qui se passe sans aucun chiffre : « Compte
courant sous votre seuil le 5 août ». Allumé, le même message donne les montants.

## Les six événements

Chacun a son interrupteur. Les quatre premiers sont allumés pour un compte neuf.

| Événement                               | Quand il part                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Un accès bancaire arrive à échéance     | 14 jours avant la fin du consentement, puis le jour même.                                                                                   |
| Une lecture bancaire a échoué           | Une fois par jour et par banque, avec la raison : banque occupée, clé refusée ou banque injoignable.                                        |
| Le compte courant passera sous un seuil | Quand [la projection des 30 prochains jours](/fr/planning/budget/) passe sous le seuil.                                                     |
| Une dépense récurrente change de prix   | Au premier matin où le nouveau montant prélevé est vu, dans les 7 jours du prélèvement.                                                     |
| Une dépense dépasse un montant (éteint) | Pour les opérations importées ou saisies depuis la veille au-delà du montant. Une opération datée de plus de 7 jours n'est jamais annoncée. |
| Le bilan du mois (éteint)               | Dans les premiers jours du mois : entrées, sorties et taux d'épargne du mois précédent.                                                     |

Les deux seuils sont en euros, 500 et 300 au départ, et apparaissent quand leur événement est
allumé.

Badlen regarde une fois par jour, à 7 h heure du serveur, et envoie chaque message une seule
fois : le solde bas est annoncé
une fois tant que la projection reste sous le seuil, et de nouveau seulement après être remonté
au-dessus, et un message que le service
a refusé est retenté le lendemain matin. Activer les notifications lance la surveillance des
grosses dépenses à partir de ce moment : les opérations qu'apporte une première lecture de la
banque ne sont pas annoncées.

## Réglages conservés

Les réglages, et la liste de ce qui a déjà été envoyé, vivent dans les préférences de votre
compte. Ils ne se lisent que par cet écran : ils ne font pas partie des préférences que chaque
page charge, ils sont laissés hors d'un [export](/fr/settings-and-security/export-your-data/), et
une restauration garde ceux qui sont déjà sur le compte. Le compte de démonstration ne peut pas
envoyer de notifications.

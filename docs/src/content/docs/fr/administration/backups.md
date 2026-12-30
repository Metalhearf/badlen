---
title: Sauvegarder
description: Les deux copies qu'une instance Badlen peut produire, comment faire celle de pg_dump, et à quel rythme les faire.
---

Faites les deux : l'export JSON résiste à un changement de schéma, et le dump restaure une
instance entière sans que personne ait à recréer son compte.

|                    | Export JSON                                                                      | `pg_dump`                                                      |
| ------------------ | -------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Contenu            | les données d'un seul lecteur, dans un fichier lisible et modifiable             | toute la base, tous les lecteurs, à l'octet près               |
| Où le restaurer    | dans n'importe quel Badlen, même plus récent, sur un compte qui existe déjà      | dans la même version majeure de PostgreSQL, sur un volume vide |
| Ce qui n'y est pas | les clés API, votre second facteur ; les clés de fournisseur, sauf export scellé | la `SECRET_ENCRYPTION_KEY` qui ouvre ses secrets               |
| À quoi il sert     | déplacer vos données, garder une copie que vous pouvez lire                      | reconstruire la machine                                        |

Chaque lecteur fait son export JSON lui-même, depuis Réglages → Données. Cette page traite
de la copie que fait l'administrateur. [Restaurer un export](/fr/administration/restore/)
et [Recharger un dump](/fr/administration/reload-dump/) expliquent comment remettre
chacune en place.

## La copie `pg_dump`

Lancez-la avec l'application arrêtée, pour que rien ne soit écrit pendant le dump :

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose stop app
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  pg_dump -h db -U badlen -d badlen > badlen-$(date +%F).sql
grep -c 'PostgreSQL database dump complete' badlen-$(date +%F).sql   # doit afficher 1
docker compose start app
```

`badlen` est le `POSTGRES_USER` de votre `.env`, et `db` le nom du service de base de
données sur le réseau de la pile. La ligne `grep` est la vérification à garder : un dump
interrompu laisse quand même un gros fichier d'apparence normale, et seule la marque de
fin garantit qu'il est complet.

Gardez une copie du `.env` avec le dump, ou au moins sa ligne `SECRET_ENCRYPTION_KEY`. Le dump
contient six secrets chiffrés avec cette clé (seconds facteurs, clés de fournisseur, codes
d'ouverture des relais, adresses et codes des liens en lecture seule et mot de passe du serveur de messagerie), et [Restaurer sous une autre
clé](/fr/administration/reload-dump/#sous-une-autre-clé) dit ce qu'une restauration sans elle fait
perdre.

## À quelle fréquence

L'export JSON ne demande qu'un clic : faites-en un avant toute opération qui modifie la
structure de vos données, comme une mise à jour, l'import d'une nouvelle banque ou une
modification en masse. La copie `pg_dump` mérite une tâche cron.

Si vous êtes seul à faire tourner cette instance, demandez-vous qui saurait le faire après vous,
et nommez cette personne sous _Qui appeler_ dans la [lettre à vos
proches](/fr/settings-and-security/hand-over/) : une sauvegarde que personne ne sait
restaurer n'en est pas une.

:::danger
Aucune des deux n'est une vraie sauvegarde tant qu'elle reste sur le même disque que la
base.
:::

## Avant d'effacer vos chiffres

**Effacer mes données financières**, dans Réglages → Données entre les réinitialisations
et **Supprimer mon compte**, vide le compte sans le supprimer. Elle retire les comptes avec leurs lignes, soldes, opérations et lots, les titres et
leurs cours, les catégories et les règles, les points d'historique, les objectifs, les clés
de fournisseur et le questionnaire investisseur. Elle garde votre adresse e-mail, votre mot
de passe, votre second facteur, vos clés API, vos préférences, votre progression dans le
cours et vos succès : vous restez connecté et pouvez restaurer un fichier aussitôt après.

Faites l'export complet que propose sa fenêtre de confirmation. L'historique des cours
disparaît avec les titres : un portefeuille détenu depuis des années perd des années de
cours quotidiens, qu'il faudrait récupérer à raison d'un appel au fournisseur par jour, alors
qu'un export fait une minute plus tôt les restitue d'un coup.

Tant qu'une copie n'a jamais été restaurée, rien ne prouve qu'elle fonctionne ; [Tester une
sauvegarde](/fr/administration/backup-drill/) explique comment la vérifier.

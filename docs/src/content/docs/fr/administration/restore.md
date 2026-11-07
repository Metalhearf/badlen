---
title: Restaurer un export
description: Réintégrer un export JSON dans un compte, et reprendre une restauration interrompue.
---

**Réglages → Données → Vos données → Importer un fichier.** La restauration fusionne le
fichier avec le compte sous lequel vous êtes connecté. Elle ne crée jamais de compte et ne
change jamais votre identité : sur une instance neuve, créez donc d'abord un compte, avec
l'adresse e-mail et le mot de passe de votre choix, puis restaurez dedans.

Pour la copie complète de la base, faite par l'administrateur, voyez plutôt [Recharger un
dump](/fr/administration/reload-dump/).

Fichiers en clair et fichiers scellés par une phrase de passe passent par le même bouton.
Un fichier scellé est reconnu d'emblée, et sa phrase de passe est demandée avant toute
écriture. Une phrase fausse est refusée sans que rien soit restauré, car le fichier vérifie
son authenticité avant qu'un seul octet n'en soit relu.

À la fin, la page indique quel type de fichier elle a reçu, donne un décompte par table,
et liste en dessous chaque élément que la restauration a refusé d'écrire, avec la raison.
Lisez cette liste : c'est là qu'apparaît une restauration incomplète.

Restaurer deux fois le même fichier ne change rien : chaque ligne est rapprochée sur une clé
naturelle avant d'être écrite, et une seconde restauration affiche donc des zéros. [Depuis
un fichier](/fr/getting-data-in/from-a-file/) donne la clé de chaque table et ce que
signifie la fusion, y compris pour un fichier que vous avez écrit vous-même.

## Si une restauration est interrompue

**Importez de nouveau le même fichier.** C'est toute la reprise.

Une restauration n'est **pas atomique** : elle écrit les tables l'une après l'autre, et non
dans une seule transaction de base de données. Un navigateur fermé en cours de route, un
conteneur redémarré ou une connexion coupée laissent le compte avec certaines tables
restaurées et d'autres non. Au mieux, la page affiche `L'import s'est interrompu. Il a pu
être appliqué en partie : rechargez la page pour voir l'état réel avant de réessayer.`, et
rien ne dit quelles tables sont arrivées.

Un second import du même fichier comble le manque, pour la même raison qu'il affiche des
zéros après une restauration complète : les lignes sont rapprochées sur une clé naturelle,
jamais sur un identifiant de la base. Celles qui sont arrivées la première fois sont
ignorées, les autres sont écrites, et il n'existe pas de mode de reprise à part où se
tromper. Les décomptes de la seconde passe donnent ce que la passe interrompue n'avait pas
encore écrit.

:::danger
Ne restaurez pas un **autre** fichier en espérant combler le manque. Les deux fichiers se
fusionneraient au lieu de se remplacer, et vous vous retrouveriez avec un mélange de deux
sauvegardes.
:::

## Les clés API et le second facteur

Un export ne contient aucune clé API ni aucun second facteur : ni l'un ni l'autre ne
revient. Créez de nouvelles clés, et associez de nouveau votre application
d'authentification ; l'ancienne association affiche toujours des codes, mais plus rien ne
les vérifie.

La lettre à vos proches revient, mais pas son [relais](/fr/settings-and-security/hand-over/) :
un fichier ne doit pas envoyer une lettre de lui-même, donc le relais se remet en place dans
Réglages → Transmission, avec votre mot de passe et une nouvelle confirmation de votre proche.

Les clés de fournisseur ne reviennent que d'un fichier scellé. Elles sont rechiffrées avec
la `SECRET_ENCRYPTION_KEY` de l'instance qui restaure : c'est pourquoi une sauvegarde
scellée s'ouvre sur une machine qui n'a jamais connu l'ancienne clé.

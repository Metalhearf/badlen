---
title: Importer des relevés
description: La route unique par laquelle arrive un envoi d'opérations, la forme qu'il doit avoir, et comment Badlen décide qu'une ligne est déjà là.
sidebar:
  order: 3
---

Un relevé entier entre dans Badlen par une seule route, `POST /api/v1/import`, atteinte avec une
clé API portant `transactions:write`. C'est toute la surface. Il n'y a pas d'analyseur CSV, pas de
lecteur OFX ou QIF, pas de connexion bancaire, et aucun écran qui prenne un fichier de relevé : le
seul formulaire d'opération de l'application web écrit une ligne à la fois.

En pratique, la route est pilotée par le [serveur MCP](/fr/docs/automation/mcp-server/), où votre propre
client MCP fait la lecture et l'extraction. La piloter depuis un script à vous, c'est la même route
et la même clé.

:::note
**Réglages → Données** dit aussi _Importer_, et c'est autre chose : celui-là restaure un export JSON
de tout votre compte par `POST /api/data/import`. Voyez
[Sauvegarder](/fr/docs/administration/backups/).
:::

## La forme d'une ligne

La route ne prend aucun fichier brut. Elle prend un identifiant de compte et un tableau de lignes
normalisées, et transformer un fichier de courtier en celles-ci est le travail de l'appelant.

| Champ      | Obligatoire | Forme                                                   |
| ---------- | ----------- | ------------------------------------------------------- |
| `date`     | oui         | `YYYY-MM-DD`, un jour du calendrier, de 1900 à demain   |
| `amount`   | oui         | Chaîne décimale signée ; négatif pour l'argent qui sort |
| `label`    | oui         | Texte non vide                                          |
| `currency` | non         | Trois lettres ; `EUR` à défaut                          |
| `fee`      | non         | Chaîne décimale positive ou nulle                       |
| `tax`      | non         | Chaîne décimale positive ou nulle                       |

L'argent voyage en chaîne décimale, jamais en nombre JSON : un nombre est devenu un flottant double
le temps que l'API le lise, et une quantité perd ses derniers chiffres en chemin. Un corps qui en
envoie un est refusé, de même qu'un chiffre qui dépasse ce qu'une colonne monétaire retient.

Un envoi est pris en entier ou pas du tout. Une seule ligne que le schéma rejette refuse l'envoi, et
le refus nomme la ligne par son rang dans ce que vous avez envoyé et dit ce qui cloche dans la
valeur. Rien n'a été écrit, les lignes peuvent donc être corrigées et le même envoi renvoyé.

Le schéma accepte aussi `type` et `counterparty`, mais l'import ne les écrit pas sur la ligne. Il
ne prend pas non plus de catégorie, et n'en a pas besoin : ranger une opération est le travail de
l'application elle-même, sur toutes les opérations quelle que soit leur provenance, et l'import
range donc chaque ligne au moment où il l'écrit, par vos propres règles d'abord et les mots-clés
fournis ensuite. La réponse dit combien de lignes ont été rangées, dans `categorized` ; une ligne
qu'aucune règle ne reconnaît reste rangée nulle part, ce qui est la réponse honnête plutôt qu'une
supposition.

Les opérations importées avant que cela existe sont rattrapées par **Recatégoriser** sur
**Réglages → Catégories**, qui lit ce qui n'est rangé nulle part et ne réécrit jamais une
opération qui porte déjà une catégorie.

## Les doublons

Chaque ligne reçoit une empreinte bâtie sur sa date, son montant et son libellé replié en
minuscules. Une ligne dont le compte porte déjà l'empreinte est écartée, et c'est ce qui rend sans
danger le renvoi du même relevé.

Deux opérations identiques le même jour (deux paiements par carte du même montant chez le même
commerçant) ne sont pas doublons l'une de l'autre. Elles sont rangées séparément au sein de
l'envoi, si bien que les deux atterrissent. Ce rang n'appartient qu'à l'envoi, ce qui a une
conséquence qu'il vaut mieux connaître :

:::caution[Un relevé, un seul envoi]
Le rang dépend de l'envoi et jamais de ce qui est stocké. Deux lignes identiques réparties sur deux
envois d'une ligne ressemblent à deux fois la même opération, et une seule est écrite. Envoyées
ensemble, les deux le sont.
:::

Une opération que vous avez supprimée après un import antérieur reste connue. Badlen garde une
marque de suppression pour l'empreinte, et la même ligne dans un import ultérieur du même relevé
n'est pas réécrite.

## La simulation

`POST /api/v1/import/reconcile` prend exactement le même corps et n'écrit rien. Elle répond avec la
répartition de l'envoi (combien de lignes sont nouvelles, combien sont déjà là, combien sont
enterrées), plus sa plage de dates, les totaux entrants et sortants, combien d'opérations le
compte porte déjà et jusqu'à quelle date, et les lignes qui correspondent à une date et à un
montant existants sous un libellé différent. Elle renvoie aussi les questions qui valent d'être
posées avant de valider.

Les deux appels comptent par la même fonction et l'import répond avec les mêmes chiffres, si bien
que ce que la simulation annonce est ce que l'écriture fait.

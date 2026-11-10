---
title: Depuis un fichier
description: Le bouton de restauration accepte tout fichier au format JSON de Badlen, sauvegarde ou fichier écrit par vous, et le fusionne ligne par ligne sans jamais écrire deux fois la même.
sidebar:
  order: 5
---

**Réglages → Données → Vos données → Importer un fichier** lit un fichier JSON au format
que produit [Exporter vos données](/fr/settings-and-security/export-your-data/), et le
fusionne dans le compte avec lequel vous êtes connecté. C'est le bouton de restauration,
et aussi la seule façon d'importer en masse sans clé API ni client MCP : un fichier écrit
à la main, ou converti par un script depuis ce que fournit votre banque ou un tableur,
entre de la même façon.

Avant toute écriture, seuls la version, les montants et la longueur de chaque liste sont
contrôlés. Le reste est écrit tel quel : c'est à vous de respecter le format décrit
ci-dessous, et le compte rendu affiché ensuite dit ce qui a été pris et ce qui ne l'a pas
été.

## Quand le fichier est refusé

Un fichier refusé n'écrit rien, et la page en donne la raison en une phrase :

| La page affiche                                                           | Cause                                                                           | Que faire                                                                                                                 |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| _Fichier JSON invalide_                                                   | Le navigateur n'a pas pu le lire                                                | Passez-le dans un validateur JSON : une virgule en trop ou une clé sans guillemets suffit                                 |
| _Ce fichier dépasse 25 Mo_                                                | La limite est de 25 Mo, dans la page comme dans l'API                           | Découpez-le en plusieurs fichiers, d'un ou de quelques comptes chacun                                                     |
| _Le fichier n'est pas un export Badlen_                                   | Pas de clé `schemaVersion`                                                      | Ajoutez `"schemaVersion": 4` au premier niveau                                                                            |
| _Version d'export inconnue_                                               | Une version autre que `1`, `2`, `3` ou `4`, ou écrite en texte (`"4"`)          | Écrivez le nombre `4` : c'est ce qu'écrit un export aujourd'hui                                                           |
| _Le fichier porte un montant en nombre JSON sur "..."_                    | Un montant, une quantité ou un prix écrit `12.34` au lieu de `"12.34"`          | Mettez-le entre guillemets. Le message nomme le champ, et un nombre JSON a déjà perdu des chiffres au moment où on le lit |
| _Ce fichier est chiffré : sa phrase de passe est nécessaire pour le lire_ | Un export scellé                                                                | Saisissez la phrase de passe choisie à l'export                                                                           |
| _Phrase de passe incorrecte, ou fichier abîmé_                            | La phrase de passe ne l'ouvre pas                                               | Il n'y a pas d'autre moyen : la phrase de passe n'est conservée nulle part                                                |
| _L'import s'est interrompu_                                               | Le serveur a échoué en cours d'écriture, une partie du fichier a donc pu entrer | Rechargez la page, vérifiez, puis renvoyez le même fichier : la fusion décrite plus bas rend cela sans risque             |

Un fichier que vous écrivez vous-même est toujours en clair, jamais scellé.

## Le format du fichier

Un fichier contient un seul objet. Tout est facultatif sauf la version, et une clé absente
signifie "rien à signaler", jamais "supprimer l'existant". Le plus petit fichier utile
contient un compte, son solde et une opération :

```json
{
  "schemaVersion": 4,
  "accounts": [
    {
      "name": "Compte joint",
      "type": "checking",
      "currency": "EUR",
      "manualBalances": [{ "date": "2026-09-30", "balance": "2140.18", "currency": "EUR" }],
      "transactions": [
        { "date": "2026-09-28", "amount": "-64.90", "currency": "EUR", "label": "Courses" }
      ]
    }
  ]
}
```

Un compte exige un `name` et un `type` ; s'il lui manque l'un des deux, il est écarté et
signalé dans le compte rendu. Le type est l'un des onze que connaît l'application :
`checking`, `savings`, `cto`, `pea`, `av`, `crypto_wallet`, `crowdlending`, `real_estate`,
`loan`, `object` et `other`. La restauration ne le vérifie pas : un compte sous un autre mot
est créé quand même, et valorisé comme **autre**. Recopiez-le donc à l'identique.

Dans un compte :

| Clé              | Chaque entrée                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `manualBalances` | un solde à une date : `date`, `balance`, `currency`                                                                    |
| `transactions`   | une opération : `date`, `amount` (négatif pour l'argent qui sort), `label`, `currency`                                 |
| `holdings`       | une ligne détenue : un `asset` (son `kind`, son `isin` ou son `ticker`, son `name`) et une `quantity`                  |
| `trades`         | un ordre daté : l'`asset` de sa ligne, `date`, `side` (`buy` ou `sell`), `quantity`, `unitPrice`, `amount`, `currency` |

Écrivez toutes les clés citées dans le tableau. Un ordre sans `currency`, par exemple, n'est
pas reconnu lors d'un second import, et il est écrit une deuxième fois.

Les dates s'écrivent `YYYY-MM-DD`. Une opération peut aussi avoir un `fee`, un `tax`, une
`note` et un `categoryName`, qui la classe dans la catégorie de ce nom si elle existe chez
vous, avec un `categoryParentName` pour dire laquelle quand deux de vos catégories portent
ce nom. Une opération sans catégorie arrive sans classement, et **Recatégoriser**, dans
**Réglages → Catégories**, la classe ensuite selon vos règles. Pour voir toutes les autres
clés et leur orthographe exacte, le plus rapide est d'exporter votre propre compte et
d'ouvrir le fichier : l'export en clair se lit sans peine dans un éditeur de texte.

## Rapproché, jamais écrit deux fois

La restauration fusionne. Elle ne vide jamais une table au préalable, et rapproche chaque
ligne lue de l'existant à partir d'une clé naturelle, jamais d'un identifiant de base :

| Ligne         | Rapprochée par                                                     | Si elle existe déjà               |
| ------------- | ------------------------------------------------------------------ | --------------------------------- |
| Un compte     | son nom et son type, puis son établissement si deux sont à égalité | mis à jour avec celui du fichier  |
| Un solde      | son compte et son jour                                             | remplacé par celui du fichier     |
| Une opération | son empreinte : date, montant et libellé en minuscules             | laissée telle quelle              |
| Une ligne     | son compte, son actif (ISIN, sinon ticker), puis ses chiffres      | mise à jour avec celle du fichier |
| Un ordre daté | chacun de ses chiffres                                             | compté, pas réécrit               |
| Une catégorie | son nom et son parent                                              | laissée telle quelle              |
| Un cours      | son actif et son jour                                              | laissé tel quel                   |

Importé une deuxième fois, le même fichier donne donc un compte rendu à zéro, et un fichier
renvoyé après correction d'un chiffre ne modifie que ce chiffre. On peut ainsi retravailler
sans risque un fichier converti : l'importer, lire le compte rendu, corriger le fichier,
l'importer de nouveau.

Une opération sans empreinte propre reçoit celle que lui attribuerait la [route
d'import](/fr/getting-data-in/with-your-assistant/#la-route-dimport) : un mois importé
depuis un fichier puis renvoyé par votre assistant n'est donc pas écrit deux fois. Cette
règle a un revers à l'intérieur d'un même fichier : deux opérations identiques le même jour
fusionnent en une seule, et le compte rendu signale celle qui a été écartée. Pour garder les
deux, donnez à chacune son propre `dedupHash`, n'importe quel texte différent ; c'est ce que
fait l'export pour une opération saisie à la main.

Fusionner veut aussi dire qu'un fichier ne supprime jamais rien. Une ligne absente du
fichier reste dans votre compte, et une opération ne se supprime qu'à un seul endroit :
depuis son propre onglet. Une fois supprimée, elle le reste : un fichier qui la cite de
nouveau l'écarte, et le compte rendu le signale.

:::danger[Restaurez un seul fichier, pas deux qui se recouvrent]
Deux fichiers différents qui décrivent le même compte fusionnent au lieu de se remplacer.
Comptes et opérations sont rapprochés par leurs clés, mais un solde donné par le second
fichier pour un jour écrase celui du premier, et vous obtenez un mélange des deux.
:::

## Lire le compte rendu

Après une restauration, la page affiche une ligne de décomptes (comptes, soldes,
opérations, lots, etc.), puis, si quelque chose a été écarté, le nombre d'éléments non
restaurés et une liste qui donne la raison de chacun. Celles qu'un fichier écrit à la main
rencontre le plus souvent :

| La liste affiche                                                                             | Pourquoi, et que faire                                                                                                                    |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| _Compte sans nom ou sans type_                                                               | Donnez au compte ces deux clés                                                                                                            |
| _Supprimée par l'utilisateur : une pierre tombale de ce compte porte encore cette empreinte_ | Vous avez supprimé cette opération auparavant, et une restauration ne la fait jamais revenir. Ressaisissez-la à la main si vous la voulez |
| _Le fichier nomme deux fois la même opération_                                               | Deux opérations de même date, même montant et même libellé : donnez à chacune son propre `dedupHash`, comme expliqué plus haut            |
| _Ligne datée hors de la fenêtre acceptée_                                                    | Un solde, un point de patrimoine ou un cours daté d'avant 1900 ou d'après demain : corrigez sa date dans le fichier                       |

Un compte rendu à zéro lors d'un second import n'est pas un échec : ces lignes étaient déjà là.

## Quand c'est une sauvegarde

Pour réinstaller un export après un incident, ou reprendre une restauration interrompue,
voyez le versant exploitation de ce bouton : [Restaurer un
export](/fr/administration/restore/).

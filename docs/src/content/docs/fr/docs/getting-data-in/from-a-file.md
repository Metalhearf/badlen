---
title: Depuis un fichier
description: Le bouton de restauration prend tout fichier au format JSON de Badlen, une sauvegarde ou un fichier écrit par vous, et le fusionne ligne à ligne sans jamais écrire une ligne deux fois.
sidebar:
  order: 4
---

**Réglages → Données → Vos données → Importer un fichier** est le bouton de restauration, et c'est
aussi la seule voie d'entrée en masse qui ne demande ni clé API ni client MCP. Il lit un fichier
JSON au format qu'écrit [Exporter vos données](/fr/docs/settings-and-security/export-your-data/),
et fusionne ce qu'il porte dans le compte sous lequel vous êtes connecté. Le fichier n'a pas besoin
de venir d'un export : un fichier écrit à la main, ou converti par un script depuis ce que vous
donne votre banque ou un tableur, entre de la même façon.

Rien ne vérifie un fichier au-delà de sa version. Ce qu'il contient est écrit tel quel : la forme
ci-dessous est donc à vous de la respecter, et le compte rendu que la page affiche ensuite est
l'endroit où lire ce qui a été pris et ce qui ne l'a pas été.

## Les limites

- **Version.** Le fichier porte `schemaVersion`, et cette version de Badlen lit `1`, `2`, `3` et
  `4`. Un export écrit aujourd'hui `4`, et un fichier que vous écrivez doit dire `4` lui aussi. Un
  fichier sans version, ou avec une autre, est refusé en entier, sans rien écrire.
- **Taille.** 25 Mo au plus. La page refuse un fichier plus gros avant de le lire, et l'API refuse
  un corps plus gros pour la même raison ; un export de plusieurs années d'opérations reste loin
  en dessous.
- **Montants.** Chaque montant, quantité et prix est une chaîne décimale, `"1234.56"`, jamais un
  nombre JSON. Un fichier qui en porte un est refusé avant qu'une seule ligne ne soit écrite, parce
  qu'un nombre a déjà perdu des chiffres au moment où on le lit.
- **Chiffrement.** Un export scellé demande d'abord sa phrase de passe. Un fichier que vous écrivez
  vous-même est un fichier en clair.

## La forme d'un fichier

Un fichier est un seul objet. Tout sauf la version est facultatif, et une clé absente veut dire
« rien à dire », jamais « supprimer ce qui est là ». Le plus petit fichier utile est un compte, son
solde et une opération :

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

Un compte demande un `name` et un `type`, et celui à qui il en manque un est écarté et compté dans
le compte rendu. Le type est l'un des onze que l'application connaît : `checking`, `savings`,
`cto`, `pea`, `av`, `crypto_wallet`, `crowdlending`, `real_estate`, `loan`, `object` et `other`.
La restauration ne le vérifie pas, et un compte sous tout autre mot est créé quand même et valorisé
comme **autre** : écrivez-le exactement.

Dans un compte :

| Clé              | Une entrée est                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `manualBalances` | un solde à une date : `date`, `balance`, `currency`                                                                    |
| `transactions`   | une opération : `date`, `amount` (négatif pour l'argent qui sort), `label`, `currency`                                 |
| `holdings`       | une ligne détenue : un `asset` (son `kind`, son `isin` ou son `ticker`, son `name`) et une `quantity`                  |
| `trades`         | un ordre daté : l'`asset` de sa ligne, `date`, `side` (`buy` ou `sell`), `quantity`, `unitPrice`, `amount`, `currency` |

Écrivez chaque clé que le tableau nomme. Un ordre sans sa `currency`, par exemple, n'est pas
reconnu à un second import et il est écrit de nouveau.

Les dates s'écrivent `YYYY-MM-DD`. Une opération peut aussi porter un `fee`, un `tax`, une `note`
et un `categoryName`, qui la range sous la catégorie de ce nom si vous en avez une ; une opération
sans catégorie arrive rangée nulle part, et **Recatégoriser** sur **Réglages → Catégories** la
range selon vos règles. Le moyen le plus rapide de voir toutes les autres clés, et l'orthographe
exacte de chacune, est d'exporter votre propre compte et d'ouvrir le fichier : l'export en clair
est fait pour se lire dans un éditeur de texte.

## Apparié, jamais écrit deux fois

La restauration fusionne. Elle ne vide jamais une table d'abord, et elle apparie chaque ligne
qu'elle lit sur une clé naturelle, jamais sur un identifiant de base :

| Ligne         | Appariée sur                                                       | Quand elle est déjà là            |
| ------------- | ------------------------------------------------------------------ | --------------------------------- |
| Un compte     | son nom et son type, puis son établissement si deux sont à égalité | mis à jour avec celui du fichier  |
| Un solde      | son compte et son jour                                             | remplacé par celui du fichier     |
| Une opération | son empreinte : date, montant et libellé en minuscules             | laissée telle quelle              |
| Une ligne     | son compte et son actif (ISIN, sinon ticker)                       | mise à jour avec celle du fichier |
| Un ordre daté | chacun de ses chiffres                                             | compté, pas réécrit               |
| Une catégorie | son nom et son parent                                              | laissée telle quelle              |
| Un cours      | son actif et son jour                                              | laissé tel quel                   |

Le même fichier importé deux fois rapporte donc des zéros la seconde fois, et un fichier renvoyé
après que vous y avez corrigé un chiffre change ce chiffre et rien d'autre. C'est ce qui rend un
fichier converti sûr à retravailler : l'importer, lire le compte rendu, corriger le fichier,
l'importer de nouveau.

Une opération écrite sans empreinte à elle reçoit celle que lui donnerait la
[route d'import](/fr/docs/getting-data-in/with-your-assistant/#la-route-dimport), si bien qu'un
mois entré depuis un fichier puis renvoyé par votre assistant n'est pas écrit deux fois. La même
règle a un coût au sein d'un fichier : deux opérations identiques le même jour se fondent en une
seule, et le compte rendu compte celle qu'il a écartée. Pour garder les deux, donnez à chacune un
`dedupHash` à elle, n'importe quel texte qui diffère, ce que fait l'export pour une opération saisie
à la main.

Fusionner veut aussi dire qu'un fichier ne retire jamais rien. Une ligne que le fichier omet reste
dans votre compte, et une opération ne se supprime que là où elle se supprime : depuis son propre
onglet.

:::danger[Restaurez un fichier, pas deux qui se recouvrent]
Deux fichiers différents qui décrivent le même compte fusionnent au lieu de se remplacer. Comptes
et opérations s'alignent sur leurs clés, mais un solde que le second fichier donne pour un jour
écrase celui du premier, et vous lisez un mélange des deux.
:::

## Quand c'est une sauvegarde

Remettre un export après un incident, et reprendre une restauration coupée en chemin, est le côté
exploitant de ce bouton : [Restaurer un export](/fr/docs/administration/restore/).

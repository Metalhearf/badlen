---
title: À la main
description: "Les formulaires, dans l'ordre où on les rencontre, et trois cas en détail : une fiche de bien, une adresse de portefeuille, un ordre daté."
sidebar:
  order: 2
---

Chaque formulaire se trouve sur l'écran d'ajout, `/ajouter`, ou dans un onglet du compte
concerné. Vous n'avez besoin d'aucune clé, ni d'installer quoi que ce soit en plus du
navigateur. Les pages [Premiers pas](/fr/first-steps/your-first-account/) détaillent le
premier compte et la première ligne ; cette page-ci donne la vue d'ensemble, dans l'ordre où
l'on fait habituellement les choses.

| Ce que vous saisissez                         | Où                                                          | Décrit dans                                                             |
| --------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| Un compte et ce qu'il vaut aujourd'hui        | `/ajouter`, la tuile du compte                              | [Votre premier compte](/fr/first-steps/your-first-account/)             |
| Les espèces qui dorment dans un PEA ou un CTO | le même formulaire, la case **Solde espèces (€)**           | [La case du montant](/fr/first-steps/the-amount-field/)                 |
| Un fonds, un ETF ou une action                | `/ajouter/titres`, par ISIN                                 | [Votre première ligne](/fr/first-steps/your-first-holding/)             |
| Une crypto détenue sur une plateforme         | un portefeuille crypto manuel, puis une ligne par ticker    | [Portefeuilles crypto](/fr/your-wealth/crypto-wallet/#en-créer-un)      |
| Un bien, avec ou sans son prêt                | `/ajouter/immobilier`                                       | plus bas, et [Immobilier](/fr/your-wealth/real-estate/#ajouter-un-bien) |
| Une adresse crypto publique                   | `/ajouter/crypto-wallet`, **Adresse suivie**                | plus bas, et [Portefeuilles crypto](/fr/your-wealth/crypto-wallet/)     |
| Un achat ou une vente daté                    | l'onglet **Mouvements** du compte, **Enregistrer un ordre** | plus bas                                                                |
| Une opération qui entre ou qui sort           | **Vos opérations**, **Nouvelle opération**                  | [Opérations](/fr/your-wealth/transactions/#en-enregistrer-une)          |
| Un solde à une date plus récente              | l'onglet **Détails** du compte, **Saisir un solde**         | [Corriger une erreur](/fr/first-steps/fix-a-mistake/)                   |

Le solde est le seul chiffre que l'on met à jour régulièrement. Un compte saisi à la main
vaut son dernier solde daté plus les lignes qu'il contient, et un solde plus récent ajoute
un point à son historique au lieu de corriger l'ancien. Sur un PEA ou un CTO, qui n'ont pas
d'onglet **Détails**, les espèces occupent la rangée **Espèces** de l'onglet **Lignes**, avec
son bouton **Saisir un solde espèces**.

## Une fiche de bien

La tuile **Immobilier** ouvre un formulaire unique. Seul le nom est obligatoire : un bien
enregistré avec son seul nom donne une carte à compléter plus tard. La valeur et la date
d'acquisition se trouvent à côté du nom, puis vient la fiche en cinq parties (général, achat
et frais, surface et pièces, options, prestations), dont chaque champ peut rester vide. Un
champ vide signifie "inconnu", jamais zéro.

Le prêt forme le dernier bloc, et c'est sur lui qu'il faut se décider avant d'enregistrer :
le montant emprunté, le taux annuel, la durée en mois et la date de début servent à
construire l'échéancier, et le formulaire ne rattache un prêt qu'à la création. Un prêt
déclaré après coup devient un compte à part, sous **Prêts / passifs**.
[Immobilier](/fr/your-wealth/real-estate/) décrit la carte qui en résulte.

## Une adresse de portefeuille

La tuile **Portefeuille crypto** demande d'abord le type de portefeuille. **Adresse suivie**
demande en plus une chaîne, Bitcoin ou Ethereum, et l'adresse publique. Avant tout
enregistrement, l'application vérifie que l'adresse a bien le format de cette chaîne, puis
le portefeuille récupère son solde une première fois. Par la suite, le bouton
**Synchroniser**, dans l'onglet **Réglages** du portefeuille, le met à jour.

Badlen demande une adresse, jamais une clé privée ni une phrase de récupération. Une ligne
ajoutée à la main dans un portefeuille suivi disparaît à la synchronisation suivante,
puisqu'elle n'existe pas sur la chaîne : les cryptos détenues ailleurs se rangent dans un
portefeuille manuel. [Portefeuilles crypto](/fr/your-wealth/crypto-wallet/) détaille la
synchronisation et les jetons.

## Un ordre daté

La quantité et le coût d'une ligne peuvent se saisir une seule fois, en total. Un **ordre
daté**, lui, indique quand chaque part est entrée ou sortie : un achat ou une vente, avec sa
date, sa quantité, son prix unitaire et ses frais. Les écrans de performance ont besoin des
ordres pour calculer les rendements et les plus-values réalisées ; une ligne sans ordre
affiche sa valeur, mais laisse ces chiffres vides.

Dans l'onglet **Mouvements** du compte, **Enregistrer un ordre** ouvre un formulaire qui
demande d'abord la ligne, parmi celles que le compte détient déjà : un ordre se rattache à
une ligne existante, et un titre jamais ajouté doit donc l'être d'abord. Viennent ensuite
le sens (achat ou vente), la date, la quantité, le prix unitaire et les frais (**0** s'il
n'y en a pas eu). Une vente est refusée quand elle vendrait, à sa date, plus que les achats
datés avant elle n'ont apporté : saisissez d'abord les achats.

:::caution[Le premier ordre s'ajoute à la ligne]
Quand vous enregistrez le premier ordre d'une ligne aux chiffres saisis, ces chiffres
deviennent un ordre d'ouverture, daté du jour où la ligne a commencé, et le nouvel ordre s'y
ajoute : 10 titres saisis, 5 achetés, la ligne en compte 15. Sans prix de revient saisi,
l'ordre d'ouverture prend le prix unitaire du nouvel ordre. L'ordre d'ouverture figure dans
la liste avec les autres et se corrige ou se supprime depuis le même onglet. Dès lors, la
quantité et le montant investi de la ligne sont calculés à partir de ses ordres. Si vous
supprimez tous les ordres, les chiffres saisis reprennent effet.

Les ordres d'un titre valent pour tout le compte. Un titre porté par deux lignes d'un même
compte n'en accepte donc aucun tant que les deux lignes ne sont pas regroupées en une seule, et
un titre qui a des ordres n'accepte pas de seconde ligne : un nouvel achat s'y saisit comme
un ordre.
:::

Un ordre se corrige ou se supprime depuis le même onglet, avec le crayon de sa rangée : voir
[Corriger une erreur](/fr/first-steps/fix-a-mistake/).

## Quand la saisie devient trop lourde

Les formulaires conviennent pour ce que vous détenez aujourd'hui et pour les quelques
mouvements du mois. Pour des années d'opérations, ou tout l'historique d'ordres d'un
courtier, il est plus rapide de passer [par votre
assistant](/fr/getting-data-in/with-your-assistant/), ou [par un
fichier](/fr/getting-data-in/from-a-file/) si vous savez en produire un.

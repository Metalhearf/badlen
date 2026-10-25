---
title: À la main
description: "Les formulaires, dans l'ordre où on les rencontre, et trois gestes en détail : une fiche de bien, une adresse de portefeuille, un ordre daté."
sidebar:
  order: 2
---

Chaque formulaire se trouve sur l'écran d'ajout, `/ajouter`, ou sur un onglet du compte qu'il
remplit. Rien ici ne demande de clé ni d'installer quoi que ce soit à côté du navigateur. Les pages
de [Premiers pas](/fr/docs/first-steps/your-first-account/) détaillent le premier compte et la
première ligne ; cette page est la carte, dans l'ordre où les gestes viennent d'habitude.

| Ce que vous saisissez                         | Où                                                          | Décrit dans                                                                  |
| --------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Un compte et ce qu'il vaut aujourd'hui        | `/ajouter`, la tuile du compte                              | [Votre premier compte](/fr/docs/first-steps/your-first-account/)             |
| Les espèces qui dorment dans un PEA ou un CTO | le même formulaire, la case **Solde espèces (€)**           | [La case du montant](/fr/docs/first-steps/the-amount-field/)                 |
| Un fonds, un ETF ou une action                | `/ajouter/titres`, par ISIN                                 | [Votre première ligne](/fr/docs/first-steps/your-first-holding/)             |
| Une crypto détenue sur une plateforme         | un portefeuille crypto manuel, puis une ligne par ticker    | [Portefeuilles crypto](/fr/docs/your-wealth/crypto-wallet/#en-créer-un)      |
| Un bien, avec ou sans son prêt                | `/ajouter/immobilier`                                       | plus bas, et [Immobilier](/fr/docs/your-wealth/real-estate/#ajouter-un-bien) |
| Une adresse crypto publique                   | `/ajouter/crypto-wallet`, **Adresse suivie**                | plus bas, et [Portefeuilles crypto](/fr/docs/your-wealth/crypto-wallet/)     |
| Un achat ou une vente daté                    | l'onglet **Mouvements** du compte, **Enregistrer un ordre** | plus bas                                                                     |
| Une opération qui entre ou qui sort           | **Vos opérations**, **Nouvelle opération**                  | [Opérations](/fr/docs/your-wealth/transactions/#en-enregistrer-une)          |
| Un solde à une date plus récente              | l'onglet **Détails** du compte, **Saisir un solde**         | [Corriger une erreur](/fr/docs/first-steps/fix-a-mistake/)                   |

Le solde est le seul chiffre auquel on revient. Un compte saisi à la main vaut son dernier solde
daté plus les lignes qu'il contient, et un solde plus récent est un nouveau point de son
historique, pas la correction de l'ancien. Sur un PEA ou un CTO, qui n'ont pas d'onglet
**Détails**, les espèces sont la rangée **Espèces** de l'onglet **Lignes** et son
**Saisir un solde espèces**.

## Une fiche de bien

La tuile **Immobilier** ouvre un seul formulaire. Seul le nom est obligatoire : un bien enregistré
sans rien d'autre est une carte avec un nom dessus, que l'on remplit plus tard. La valeur et la date
d'acquisition se trouvent à côté du nom, puis la fiche en cinq parties (général, achat et frais,
surface et pièces, options, prestations), dont chaque champ peut rester vide. Un champ vide est
inconnu, jamais zéro.

Le prêt est le dernier bloc, et celui à trancher avant d'enregistrer : montant emprunté, taux
annuel, durée en mois et date de début construisent l'échéancier, et le formulaire n'attache un
prêt qu'à la création. Un prêt déclaré après coup est un compte à lui, sous **Prêts / passifs**.
[Immobilier](/fr/docs/your-wealth/real-estate/) décrit la carte que dessine la fiche.

## Une adresse de portefeuille

La tuile **Portefeuille crypto** demande d'abord la sorte. **Adresse suivie** ajoute une chaîne,
Bitcoin ou Ethereum, et l'adresse publique ; l'adresse est vérifiée par rapport à la forme de
cette chaîne avant que rien ne soit enregistré, et le portefeuille lit son solde une fois à la
création. Ensuite, **Synchroniser**, sur l'onglet **Réglages** du portefeuille, le relit.

Badlen demande une adresse, jamais une clé privée ni une phrase de récupération. Une ligne ajoutée
à la main dans un portefeuille suivi est retirée à la synchronisation suivante, puisque la chaîne
dit qu'elle n'y est pas : les cryptos détenues ailleurs vont dans un portefeuille manuel.
[Portefeuilles crypto](/fr/docs/your-wealth/crypto-wallet/) couvre la synchronisation et les
jetons.

## Un ordre daté

La quantité et le coût d'une ligne peuvent se saisir une fois, en total. Un **ordre daté** dit
plutôt quand chaque part est entrée ou sortie : un achat ou une vente, avec son jour, sa quantité,
son prix unitaire et ses frais. Les ordres sont ce dont les écrans de performance ont besoin pour
les rendements et pour une plus-value réalisée ; une ligne qui n'en porte aucun affiche sa valeur
et laisse ceux-là vides.

Sur l'onglet **Mouvements** du compte, **Enregistrer un ordre** ouvre un formulaire qui demande
d'abord la ligne, parmi celles que le compte détient déjà ; un ordre se date sur une ligne qui
existe, si bien qu'un titre jamais ajouté doit l'être d'abord. Puis achat ou vente, le jour, la
quantité, le prix unitaire et les frais, **0** s'il n'y en a pas eu.

:::caution[Le premier ordre prend la main sur la ligne]
Dès le premier ordre, la quantité et le montant investi de la ligne se déduisent de ses ordres, et
les chiffres que vous aviez saisis cessent de compter. Ils sont conservés, et redeviennent la vérité
si vous supprimez tous les ordres. Enregistrez tous les ordres d'une ligne, ou aucun.
:::

Un ordre se corrige ou se supprime depuis le même onglet, avec le crayon de sa rangée :
[Corriger une erreur](/fr/docs/first-steps/fix-a-mistake/).

## Quand saisir cesse d'être raisonnable

Les formulaires sont faits pour ce que vous détenez aujourd'hui et pour les quelques mouvements de
chaque mois. Des années d'opérations, ou tout l'historique d'ordres d'un courtier, vont plus vite
[avec votre assistant](/fr/docs/getting-data-in/with-your-assistant/), ou
[depuis un fichier](/fr/docs/getting-data-in/from-a-file/) si vous savez en produire un.

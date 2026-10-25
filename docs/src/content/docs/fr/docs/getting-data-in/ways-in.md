---
title: Les cinq voies d'entrée
description: Ce que vous avez en main, la voie par laquelle cela entre dans Badlen, et les cinq voies qui existent.
sidebar:
  order: 1
---

Badlen ne se connecte à aucune banque : tout ce que vous possédez y entre donc par l'une de cinq
voies. Laquelle dépend de ce que vous avez sous les yeux, pas du compte auquel cela appartient.

Badlen ne lit aucun fichier CSV, OFX ou QIF, et n'a aucun écran où déposer un relevé bancaire. Un
relevé entre par un assistant qui le lit pour vous, ou par un fichier que vous mettez au format
propre à Badlen. [Limites](/fr/docs/start-here/limits/#aucun-import-de-relevé-depuis-linterface)
dit pourquoi.

## La voie d'entrée, selon ce que vous avez

| Ce que vous avez                                                      | La voie d'entrée                                                                                       |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Un solde lu dans l'application de votre banque ou sur un livret       | [À la main](/fr/docs/getting-data-in/by-hand/) : un compte et son solde                                |
| Des fonds, des ETF ou des actions dans un PEA, un CTO ou un contrat   | [À la main](/fr/docs/getting-data-in/by-hand/) : une ligne par ISIN, puis ses ordres datés s'il y en a |
| Un bien immobilier, avec son prêt                                     | [À la main](/fr/docs/getting-data-in/by-hand/) : la fiche du bien                                      |
| Une adresse crypto publique                                           | [À la main](/fr/docs/getting-data-in/by-hand/) une fois ; la chaîne la remplit ensuite                 |
| Des relevés, sous la forme que votre banque ou votre courtier fournit | [Avec votre assistant](/fr/docs/getting-data-in/with-your-assistant/)                                  |
| Un export de Badlen, ou des données que vous savez écrire en JSON     | [Depuis un fichier](/fr/docs/getting-data-in/from-a-file/)                                             |
| Un programme à vous qui doit écrire à intervalles réguliers           | L'[API REST](/fr/docs/automation/api-reference/), avec une [clé API](/fr/docs/automation/api-keys/)    |

Commencez par les formulaires pour les comptes et leurs soldes, puis ajoutez l'assistant pour
l'historique des comptes qui bougent.

## Chaque voie, en bref

**À la main.** L'écran d'ajout, `/ajouter`, ouvre un formulaire par sorte de compte : un solde
daté, une poche d'espèces, une ligne par ISIN, une fiche de bien, une adresse de portefeuille. Les
opérations se saisissent une à une sur un compte, et un achat ou une vente daté sur une ligne. Rien
à installer, et c'est la seule voie qui ne demande rien hors du navigateur.
[À la main](/fr/docs/getting-data-in/by-hand/) dit quel formulaire prend quoi.

**Avec votre assistant.** Un client MCP que vous utilisez déjà lit vos relevés sur votre machine,
avec votre propre modèle, et remet à Badlen des opérations déjà extraites. Il peut créer des
comptes, saisir des soldes, ajouter des lignes et importer des relevés entiers, dédoublonnés, après
une simulation qui montre ce qui serait écrit. C'est la voie de l'historique, et elle demande une
clé API et Node sur la machine où tourne le client.
[Avec votre assistant](/fr/docs/getting-data-in/with-your-assistant/) l'installe.

**Depuis un fichier.** **Réglages → Données → Importer un fichier** lit un fichier JSON au format
d'export de Badlen et le fusionne dans votre compte. Il est fait pour restaurer une sauvegarde, et
il prend tout aussi bien un fichier que vous avez écrit ou converti vous-même : ni clé ni client,
et chaque ligne appariée avant d'être écrite, si bien que le même fichier envoyé deux fois n'ajoute
rien. [Depuis un fichier](/fr/docs/getting-data-in/from-a-file/) en donne la forme.

**L'API REST.** Treize routes sous `/api/v1`, atteintes avec une clé API à portées, dont cinq
écrivent : créer un compte, saisir un solde, ajouter une ligne, importer un envoi d'opérations et
sa simulation. L'assistant emploie exactement celles-là ; un script à vous le peut aussi.
[API REST](/fr/docs/automation/api-reference/) les liste.

**La chaîne.** Un portefeuille crypto déclaré par son adresse publique lit son propre solde, à la
création et chaque fois que vous appuyez sur **Synchroniser**. C'est la seule chose qui entre dans
Badlen sans que personne ne tape un chiffre.
[Portefeuilles crypto](/fr/docs/your-wealth/crypto-wallet/) le décrit.

Quelle que soit la voie par laquelle un chiffre est entré, il se corrige de la même façon, depuis
l'onglet qui le porte : [Corriger une erreur](/fr/docs/first-steps/fix-a-mistake/).

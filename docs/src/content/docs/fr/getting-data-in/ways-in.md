---
title: Les six voies d'entrée
description: Les six façons de faire entrer vos données dans Badlen, et laquelle choisir selon ce que vous avez en main.
sidebar:
  order: 1
---

Hormis la
[synchronisation facultative d'un compte courant avec sa banque](/fr/getting-data-in/from-your-bank/),
tout ce que vous possédez entre dans Badlen par l'une de six voies. Le choix dépend de ce
que vous avez sous les yeux, pas du compte concerné.

Un relevé que votre banque vous laisse télécharger en OFX, en QIF ou en CSV entre par
l'écran d'import de relevé ; un relevé qui n'existe qu'en PDF entre par un assistant qui
le lit pour vous.

## Choisir selon ce que vous avez

| Ce que vous avez                                                                  | La voie d'entrée                                                                                  |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Un solde lu dans l'application de votre banque ou sur un livret                   | [À la main](/fr/getting-data-in/by-hand/) : un compte et son solde                                |
| Des fonds, des ETF ou des actions dans un PEA, un CTO ou un contrat               | [À la main](/fr/getting-data-in/by-hand/) : une ligne par ISIN, puis ses ordres datés s'il y en a |
| Un bien immobilier, avec son prêt                                                 | [À la main](/fr/getting-data-in/by-hand/) : la fiche du bien                                      |
| Une adresse crypto publique                                                       | [À la main](/fr/getting-data-in/by-hand/) une fois ; la blockchain fait le reste                  |
| Un fichier de relevé téléchargé chez votre banque : OFX, QIF ou CSV               | [Depuis un relevé](/fr/getting-data-in/from-a-statement/)                                         |
| Un compte courant que votre banque laisse synchroniser par une application à vous | [Depuis votre banque](/fr/getting-data-in/from-your-bank/), si l'instance la propose              |
| Des relevés en PDF, ou dans une forme que l'import de relevé ne lit pas           | [Avec votre assistant](/fr/getting-data-in/with-your-assistant/)                                  |
| Un export de Badlen, ou des données que vous savez écrire en JSON                 | [Depuis un fichier](/fr/getting-data-in/from-a-file/)                                             |
| Un programme à vous qui écrit à intervalles réguliers                             | L'[API REST](/fr/automation/api-reference/), avec une [clé API](/fr/automation/api-keys/)         |

Commencez par les formulaires pour créer les comptes et saisir leurs soldes, puis importez
les relevés, ou confiez-les à l'assistant, pour l'historique des comptes qui bougent.

## Les six voies en bref

**À la main.** L'écran d'ajout, `/ajouter`, propose un formulaire par sorte de compte : un solde
daté, une poche d'espèces, une ligne par ISIN, une fiche de bien, une adresse de portefeuille. Les
opérations se saisissent une à une dans **Vos opérations**, et les achats ou ventes datés dans
l'onglet **Mouvements** d'un compte. Il n'y a rien à installer : c'est la seule voie qui ne
demande rien d'autre que le navigateur. [À la main](/fr/getting-data-in/by-hand/) précise quel
formulaire sert à quoi.

**Depuis un relevé.** La tuile **Relevé de compte**, `/ajouter/releve`, et l'onglet
**Mouvements** de chaque compte lisent le fichier OFX, QIF ou CSV que fournit votre banque.
Les colonnes d'un CSV se désignent une fois par compte. Un aperçu montre ce qui est nouveau,
ce que le compte contient déjà et ce qui n'a pas pu être lu, et rien n'est écrit avant votre
confirmation. [Depuis un relevé](/fr/getting-data-in/from-a-statement/) le décrit.

**Avec votre assistant.** Un client MCP que vous utilisez déjà lit vos relevés sur votre
machine, avec votre propre modèle, et transmet à Badlen les opérations qu'il en a extraites.
Il peut créer des comptes, saisir des soldes, ajouter des lignes et importer des relevés
entiers sans doublons, après une simulation qui montre ce qui serait écrit. C'est la voie à
privilégier pour l'historique ; il vous faut une clé API, et Node sur la machine où tourne
le client. [Avec votre assistant](/fr/getting-data-in/with-your-assistant/) explique
l'installation.

**Depuis un fichier.** **Réglages → Données → Importer un fichier** lit un fichier JSON au
format d'export de Badlen et le fusionne dans votre compte. Cette fonction sert d'abord à
restaurer une sauvegarde, mais elle accepte tout aussi bien un fichier que vous avez écrit
ou converti vous-même. Il ne faut ni clé ni client, et chaque ligne est rapprochée de
l'existant avant d'être écrite : envoyer deux fois le même fichier n'ajoute rien. [Depuis un
fichier](/fr/getting-data-in/from-a-file/) décrit le format attendu.

**L'API REST.** Treize routes sous `/api/v1`, accessibles avec une clé API limitée à
certaines portées. Cinq d'entre elles écrivent : créer un compte, saisir un solde, ajouter
une ligne, importer un envoi d'opérations, et simuler cet import. Ce sont exactement celles
qu'utilise l'assistant, et un script à vous peut s'en servir de la même façon. [API
REST](/fr/automation/api-reference/) en donne la liste.

**La blockchain.** Un portefeuille crypto déclaré par son adresse publique récupère
lui-même son solde, à la création puis chaque fois que vous appuyez sur **Synchroniser**.
C'est la seule donnée qui entre dans Badlen sans que personne ne tape un chiffre.
[Portefeuilles crypto](/fr/your-wealth/crypto-wallet/) explique comment.

Quelle que soit la voie par laquelle un chiffre est entré, il se corrige de la même façon,
depuis l'onglet où il apparaît : voir [Corriger une erreur](/fr/first-steps/fix-a-mistake/).

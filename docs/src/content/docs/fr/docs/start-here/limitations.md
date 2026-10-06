---
title: Limites
description: "Ce que Badlen ne fait délibérément pas : aucune connexion bancaire, une seule devise, des soldes saisis à la main, et aucun import de relevé depuis l'interface web."
sidebar:
  order: 2
---

Cinq choses que Badlen ne fait pas, et ce que ces cinq-là vous laissent sur les bras
chaque mois. Aucune des cinq n'est une fonctionnalité manquante qui attend son tour :
chacune découle d'une décision inscrite dans le code, et les connaître avant d'installer
est tout l'objet de cette page.

## Aucune connexion bancaire

Rien dans Badlen ne se connecte à une banque. Il n'y a ni agrégateur, ni robot de collecte
d'écran, ni connecteur open banking, donc aucun solde et aucune opération n'arrive jamais
tout seul depuis un compte que vous tenez ailleurs.

Une exception, une seule : un portefeuille crypto se déclare par sa chaîne et son adresse
publique, et le bouton **Synchroniser** de l'onglet Réglages de ce compte lit la chaîne
pour savoir ce que l'adresse détient. Il ne demande aucun de vos identifiants, parce
qu'une adresse publique n'en est pas un.

## Les soldes se saisissent

La valeur d'un compte courant, d'un livret, d'un contrat d'assurance-vie, d'un bien ou
d'un prêt est un chiffre que vous énoncez, à une date, et que vous corrigez plus tard s'il
était faux. Badlen garde chaque solde énoncé et en construit l'historique ; il n'en devine
jamais un.

Ce qu'il résout seul, c'est le cours d'un titre. Une ligne se déclare par son ISIN et une
quantité, et le cours vient d'une source extérieure sans que vous le saisissiez. Le calcul
est donc automatique et la saisie déclarative. Un portefeuille laissé intact pendant six
mois rapporte donc des soldes vieux de six mois, honnêtement étiquetés comme tels.

Trois sources répondent, et aucune n'est un compte que vous ouvrez :
[OpenFIGI](https://www.openfigi.com/) transforme un ISIN en ticker de cotation,
[Yahoo Finance](https://finance.yahoo.com/) cote cette valeur, et
[CoinGecko](https://www.coingecko.com/) cote les cryptos en euros,
[Binance](https://www.binance.com/) complétant l'historique long qu'il possède et que
CoinGecko n'a pas. Une clé CoinGecko Demo gratuite et une clé OpenFIGI relèvent les
limites de débit et sont toutes deux facultatives ;
[Configuration](/fr/docs/install/configuration/) les énumère. Un portefeuille crypto déclaré
par son adresse publique est lu sur la chaîne elle-même.

Ce que Badlen cote est donc ce que ces trois savent nommer : les ETF, les actions et les
fonds qui ont un ISIN et une cotation, et les cryptomonnaies que CoinGecko porte. Ce
qu'elles ne cotent pas, c'est tout le reste de ce que vous détenez : un fonds euro, une
SCPI, un contrat d'assurance-vie, un bien, un livret, un prêt. Ceux-là ne sont cotés nulle
part, donc leur valeur est le chiffre que vous énoncez.

## Une devise, sans conversion

Chaque total dans Badlen s'exprime en euros, et rien nulle part ne convertit d'argent : il
n'y a aucune source de taux de change. Un cours qui arrive dans une autre devise est
enregistré avec la devise dans laquelle il est venu et tenu hors de chaque chiffre, parce
qu'additionner une clôture en dollars dans un total en euros donne un chiffre faux plutôt
qu'un chiffre manquant.

La conséquence est la partie à peser. Un titre coté hors euro est une ligne qu'aucun total
ne peut valoriser, définitivement. Elle est comptée parmi les lignes sans cours et la
devise est nommée à côté d'elle, sur chaque compte et sur chaque rangée du tableau des
lignes. Un compte déclaré dans une autre devise est refusé à la création plutôt qu'ajouté
à raison d'une unité pour une.

## Aucun import de relevé depuis l'interface

Il n'y a ni dépôt de CSV, ni lecteur de relevé bancaire, ni écran d'import dans
l'application web. Les opérations entrent dans Badlen de deux façons : saisies une à une
depuis le registre des opérations, ou écrites par paquets à travers la surface `/api/v1`,
qui est le chemin qu'emprunte le serveur MCP avec une clé API portant la portée
`transactions:write`.

## Aucun serveur de mail

Badlen n'envoie aucun courriel. Le seul endroit qui en aurait besoin, un mot de passe
oublié, écrit à la place son lien de réinitialisation dans le journal de l'application, où
un administrateur ayant accès au serveur le lit :

```bash
docker compose logs app | grep "reset link"
```

C'est une conséquence de l'auto-hébergement et non un choix de conception, et c'est la
raison pour laquelle une instance à un seul lecteur a intérêt à garder son mot de passe
quelque part où on le retrouve.

## Ce qu'il vous demande chaque mois

La part qui bouge toute seule ne demande rien : une passe nocturne rafraîchit tous les
cours et enregistre le patrimoine net du jour, et le bouton **Synchroniser** d'un
portefeuille lit la chaîne. La part qui ne bouge pas toute seule, c'est la main : un solde
par compte dont vous énoncez la valeur, saisi quand il change, et les opérations, saisies
une à une depuis le registre ou écrites par paquets à travers `/api/v1`.

Le temps que cela prend n'est pas un chiffre que ce projet a mesuré, et il suit ce que
vous détenez : une instance de trois livrets et d'un ETF, c'est quelques soldes par
trimestre ; une instance qui suit chaque opération d'un compte courant, c'est le registre,
chaque semaine. Rien n'est dû à une échéance et rien ne casse si vous sautez un mois.
L'historique garde le dernier chiffre que vous avez énoncé, étiqueté du jour où vous
l'avez énoncé.

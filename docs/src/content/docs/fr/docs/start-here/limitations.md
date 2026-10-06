---
title: Limites
description: "Les deux limites de structure dont Badlen ne sortira pas (aucune synchronisation bancaire, et des soldes que vous saisissez), et les trois choses qu'il n'a simplement pas encore : une seule devise, aucun import de relevé depuis l'interface, et aucun serveur de mail."
---

Cinq choses que Badlen ne fait pas. Elles ne sont pas de la même nature, et les trier est
tout l'objet de cette page.

**Deux sont de structure.** Elles découlent de ce qu'un programme auto-hébergé a le droit
de faire, pas de la quantité de travail accomplie, et aucun effort sur ce code ne les
lève. Les connaître avant d'installer est ce qui compte le plus ici.

**Trois sont des manques.** Rien dans la conception ne s'y oppose ; ils ne sont simplement
pas construits. Aucune version n'a été promise et aucune date n'est annoncée nulle part :
un manque nommé ici est un chantier possible, pas un chantier programmé.

## Deux limites de structure

La seconde découle de la première, et c'est pourquoi elles vont ensemble : un programme
qui ne peut pas lire une banque est un programme dont quelqu'un doit énoncer les soldes.

### Aucune synchronisation bancaire

Rien dans Badlen ne se synchronise avec une banque, parce que rien en lui ne s'y connecte.
Il n'y a ni agrégateur, ni robot de collecte d'écran, ni connecteur open banking, donc
aucun solde et aucune opération n'arrive jamais tout seul depuis un compte que vous tenez
ailleurs.

Ce n'est pas un manque, et ce n'est pas propre à ce produit. Une banque européenne ne
répond qu'à un appelant porteur d'un certificat qualifié portant le numéro
d'enregistrement d'une entité supervisée, et un programme que mille personnes installent
sur mille machines n'a aucune entité derrière lui. Aucun logiciel de finances libre
auto-hébergé ne détient cet enregistrement ; ceux qui semblent synchroniser vous demandent
de devenir d'abord le client d'un agrégateur. Et par-dessus cela, vous demander de
remettre l'accès à vos comptes entre les mains d'un tiers, et une copie de ces comptes sur
ses serveurs, est la chose qu'un produit bâti sur l'idée que vos données restent les
vôtres ne devrait pas faire.
[Pourquoi aucune synchronisation](/fr/docs/start-here/why-no-bank-sync/) expose le droit,
les autres logiciels et le choix, avec les sources.

Une exception, une seule : un portefeuille crypto se déclare par sa chaîne et son adresse
publique, et le bouton **Synchroniser** de l'onglet Réglages de ce compte lit la chaîne
pour savoir ce que l'adresse détient. Il ne demande aucun de vos identifiants, parce
qu'une adresse publique n'en est pas un.

### Les soldes se saisissent

La valeur d'un compte courant, d'un livret, d'un contrat d'assurance-vie, d'un bien ou
d'un prêt est un chiffre que vous énoncez, à une date, et que vous corrigez plus tard s'il
était faux. Badlen garde chaque solde énoncé et en construit l'historique ; il n'en devine
jamais un.

Ce qu'il résout seul, c'est le cours d'un titre. Une ligne se déclare par son ISIN et une
quantité, et le cours vient d'une source extérieure sans que vous le saisissiez. Le calcul
est donc automatique et la saisie déclarative. Un portefeuille laissé intact pendant six
mois rapporte donc des soldes vieux de six mois, honnêtement étiquetés comme tels.

Trois sources répondent, et aucune n'est un compte que vous ouvrez :
[OpenFIGI](https://www.openfigi.com/) transforme un ISIN en ticker de cotation,
[Yahoo Finance](https://finance.yahoo.com/) cote cette valeur, et
[CoinGecko](https://www.coingecko.com/) cote les cryptos en euros,
[Binance](https://www.binance.com/) complétant l'historique long qu'il possède et que
CoinGecko n'a pas. Une clé CoinGecko Demo gratuite et une clé OpenFIGI relèvent les
limites de débit et sont toutes deux facultatives ;
[Configuration](/fr/docs/install/configuration/) les énumère. Un portefeuille crypto déclaré
par son adresse publique est lu sur la chaîne elle-même.

Ce que Badlen cote est donc ce que ces trois savent nommer : les ETF, les actions et les
fonds qui ont un ISIN et une cotation, et les cryptomonnaies que CoinGecko porte. Ce
qu'elles ne cotent pas, c'est tout le reste de ce que vous détenez : un fonds euro, une
SCPI, un contrat d'assurance-vie, un bien, un livret, un prêt. Ceux-là ne sont cotés nulle
part, donc leur valeur est le chiffre que vous énoncez.

## Trois choses qu'il n'a pas encore

### Une devise, sans conversion

Chaque total dans Badlen s'exprime en euros, et rien nulle part ne convertit d'argent : il
n'y a aucune source de taux de change. Un cours qui arrive dans une autre devise est
enregistré avec la devise dans laquelle il est venu et tenu hors de chaque chiffre, parce
qu'additionner une clôture en dollars dans un total en euros donne un chiffre faux plutôt
qu'un chiffre manquant.

La conséquence est la partie à peser. Un titre coté hors euro est une ligne qu'aucun total
ne peut valoriser. Elle est comptée parmi les lignes sans cours et la devise est nommée à
côté d'elle, sur chaque compte et sur chaque rangée du tableau des lignes. Un compte
déclaré dans une autre devise est refusé à la création plutôt qu'ajouté à raison d'une
unité pour une.

Ce qui manque est une source de taux et la lecture qui irait avec, pas une refonte. Chaque
table qui porte de l'argent porte déjà sa devise à côté, et la suite de tests oblige chaque
fichier qui touche un cours à dire ce qu'il fait de cette devise, en interdisant à
quiconque de filtrer en douce sur une devise écrite en dur. La porte a été laissée ouverte
exprès. La franchir reste un vrai chantier (chaque chiffre converti de l'historique
devrait dire sur quel taux il repose), et il n'est pas commencé.

### Aucun import de relevé depuis l'interface

Il n'y a ni dépôt de CSV, ni lecteur de relevé bancaire, ni écran d'import dans
l'application web. Les opérations entrent dans Badlen de deux façons : saisies une à une
depuis le registre des opérations, ou écrites par paquets à travers la surface `/api/v1`,
qui est le chemin qu'emprunte le serveur MCP avec une clé API portant la portée
`transactions:write`.

La route qui écrit un paquet existe déjà, et
[Importer des relevés](/fr/docs/automation/import-statements/) la documente. Ce qui manque
est la moitié qui se tient devant : de quoi lire un fichier CSV, OFX ou QIF tel que votre
banque vous le remet, et un écran où le déposer. C'est la seule façon de faire entrer des
données qui marche pour tout le monde, partout, sans tiers, et c'est pourquoi la plupart
des outils de finances libres en font la voie principale.

### Aucun serveur de mail

Badlen n'envoie aucun courriel. Le seul endroit qui en aurait besoin, un mot de passe
oublié, écrit à la place son lien de réinitialisation dans le journal de l'application, où
un administrateur ayant accès au serveur le lit :

```bash
docker compose logs app | grep "reset link"
```

C'est une conséquence de l'auto-hébergement et non un choix de conception, et c'est la
raison pour laquelle une instance à un seul lecteur a intérêt à garder son mot de passe
quelque part où on le retrouve. Un client de messagerie branché à cet endroit unique
réglerait la question ; rien d'autre dans le produit n'attend un courriel.

## Ce qu'il vous demande chaque mois

La part qui bouge toute seule ne demande rien : une passe nocturne rafraîchit tous les
cours et enregistre le patrimoine net du jour, et le bouton **Synchroniser** d'un
portefeuille lit la chaîne. La part qui ne bouge pas toute seule, c'est la main : un solde
par compte dont vous énoncez la valeur, saisi quand il change, et les opérations, saisies
une à une depuis le registre ou écrites par paquets à travers `/api/v1`.

Le temps que cela prend n'est pas un chiffre que ce projet a mesuré, et il suit ce que
vous détenez : une instance de trois livrets et d'un ETF, c'est quelques soldes par
trimestre ; une instance qui suit chaque opération d'un compte courant, c'est le registre,
chaque semaine. Rien n'est dû à une échéance et rien ne casse si vous sautez un mois.
L'historique garde le dernier chiffre que vous avez énoncé, étiqueté du jour où vous
l'avez énoncé.

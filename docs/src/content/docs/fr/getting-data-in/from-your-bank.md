---
title: Depuis votre banque
description: Synchroniser un compte courant avec sa banque par une application à vous chez Enable Banking, la mise en place pas à pas, le rythme des synchronisations, ce que voit le prestataire, et ce que veut dire chaque refus.
sidebar:
  order: 6
---

Badlen peut récupérer les opérations comptabilisées et le solde d'un compte courant auprès de sa
banque, quatre fois par jour, par une application à vous chez Enable Banking, un prestataire
d'agrégation bancaire qui détient l'agrément qu'exigent les banques. La mise en place tient en quatre étapes, détaillées
ci-dessous : créer l'application, activer la synchronisation sur l'instance, donner à Badlen la clé de
l'application, puis relier chaque compte. Les deux premières reviennent à la personne qui gère
l'instance ; la clé et les comptes sont propres à chaque lecteur, et aucun compte d'autrui n'y
passe. Enable Banking tient [la liste des banques qu'il
atteint](https://enablebanking.com/open-banking-apis), et [Comment Badlen se connecte à une
banque](/fr/how-it-works/reading-a-bank/) explique pourquoi la synchronisation prend cette forme.

## Les comptes courants seulement

La synchronisation porte sur les **comptes courants** : leurs opérations comptabilisées et leur solde
comptable. Les opérations en attente sont laissées de côté, parce que leur libellé change une fois comptabilisées.
Une carte dont les achats sont débités sur son compte courant n'est pas synchronisée comme un compte à part :
ses dépenses arrivent déjà comme opérations de ce compte courant.

Les banques n'ouvrent pas par ce canal les livrets, les PEA, les contrats d'assurance vie ni les
comptes-titres. Ceux-là restent sur les soldes que vous indiquez chaque mois,
[à la main](/fr/getting-data-in/by-hand/) ou [par relevé](/fr/getting-data-in/from-a-statement/).

## 1. Créer l'application chez Enable Banking

1. Inscrivez-vous sur l'espace de gestion d'Enable Banking et créez une application.
2. Choisissez la **production restreinte**. Elle donne accès aux comptes que vous lui rattachez vous-même,
   ce qui suffit à Badlen : inutile de demander la levée de la restriction.
3. Dans **Redirect URLs**, saisissez `https://badlen.fr/bank-return/`. Cette page de retour sert
   à toutes les instances. Une instance qui a sa propre adresse `https` publique peut y inscrire la
   page de retour de cette adresse à la place, et donner la même valeur à `BANK_SYNC_RELAY_URL`.
4. Laissez vides les champs des **origines autorisées du widget** et du **webhook** : Badlen ne
   s'en sert pas.
5. Téléchargez la **clé privée** de l'application, un fichier `.pem`, et gardez-la en lieu sûr :
   elle n'est proposée qu'une fois. Notez l'**identifiant de l'application** à côté ; les deux vont
   ensemble.
6. Dans l'espace de gestion, rattachez à l'application les comptes bancaires à synchroniser.

## 2. L'allumer dans Badlen

La personne qui gère l'instance le fait une fois :

1. Mettez `BANK_SYNC_ENABLED=true` dans `.env`, à côté des autres réglages de
   [Configuration](/fr/install/configuration/), et redémarrez.
2. Dans **Réglages → Administration**, l'interrupteur **Connexion bancaire** est actif par défaut.
   L'éteindre coupe la synchronisation pour tous les lecteurs sans modifier `.env`.

## 3. Donner la clé à Badlen

Dans **Réglages → Synchronisations** (`/reglages/synchronisations`), la carte **Clé de synchronisation
bancaire** demande l'**Identifiant d'application** et la clé privée : choisissez le fichier `.pem`.
Avant l'enregistrement, la carte affiche le nom du fichier et dit s'il contient une clé privée. Une
fois enregistrée, elle affiche l'identifiant d'application et _enregistrée et chiffrée_, et plus
jamais aucun caractère de la clé ; **Remplacer** rouvre le formulaire.

## 4. Relier chaque compte courant

Dans le même onglet, appuyez sur **Connecter un compte courant**, choisissez le compte si vous en
avez plusieurs, puis le pays et le nom de votre banque. La page de votre banque s'ouvre ; une fois
l'accès accordé, elle vous renvoie vers Badlen, qui annonce _Le compte est relié à votre banque et
son historique a été importé._

Quand la banque ouvre plusieurs comptes à la fois, Badlen relie celui qu'il connaît déjà par son
identifiant bancaire, ou le seul compte courant. Sinon il demande lequel est celui-ci, dans l'heure
que la banque accorde.

## Quand quelque chose bloque

| Ce que dit Badlen                                                                      | Ce que cela veut dire                                                                                                                                                     |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _La synchronisation bancaire est désactivée sur cette instance._                       | `BANK_SYNC_ENABLED` ne vaut pas `true`, ou l'interrupteur **Connexion bancaire** est éteint : voyez l'étape 2                                                             |
| _Aucune clé de synchronisation bancaire enregistrée._                                  | la clé n'a jamais été enregistrée, ou elle a été supprimée : voyez l'étape 3                                                                                              |
| La carte de la clé affiche _illisible_                                                 | la clé a été chiffrée avec un autre `SECRET_ENCRYPTION_KEY` que celui de l'instance : choisissez de nouveau le `.pem`                                                     |
| _L'application de synchronisation bancaire n'accepte pas l'adresse de retour…_         | l'adresse que nomme le message manque dans les Redirect URLs de l'application (`REDIRECT_URI_NOT_ALLOWED`)                                                                |
| _Le service de synchronisation bancaire refuse la clé enregistrée…_                    | l'identifiant d'application et la clé privée ne vont pas ensemble, ou l'application n'existe plus                                                                         |
| _Le service de synchronisation bancaire ne connaît pas cette banque dans ce pays._     | vérifiez le pays choisi avant la banque ; une banque absente de la liste du service ne peut pas être synchronisée                                                         |
| _La banque n'a pas accordé l'accès. Rien n'a changé._                                  | l'accord s'est arrêté sur la page de la banque                                                                                                                            |
| _La connexion à la banque a échoué. Rien n'a changé ; réessayez._                      | le retour depuis la banque s'est interrompu : recommencez                                                                                                                 |
| _Le compte est relié à votre banque, mais la récupération de ses opérations a échoué…_ | **Synchroniser** dans l'heure récupère tout l'historique ; passé ce délai, la banque ne fournit plus que 90 jours, et seul un renouvellement de l'accès rattrape le reste |
| _La banque n'a donné accès à aucun compte courant. Rien n'est relié._                  | la banque n'a proposé que des cartes, ou des comptes déjà reliés                                                                                                          |
| _Il est trop tard pour choisir le compte…_                                             | la banque a ouvert plusieurs comptes et aucun n'a été choisi dans l'heure : reconnectez le compte                                                                         |
| _La banque refuse de nouvelles synchronisations pour le moment…_                       | la banque a épuisé ce qu'elle accorde pour la journée ; la prochaine synchronisation programmée réessaiera                                                                |
| _Le service de synchronisation bancaire n'a pas répondu correctement._                 | le service a échoué cette fois-ci ; la prochaine synchronisation programmée réessaiera                                                                                    |
| _L'autorisation donnée à la banque a expiré ou a été retirée…_                         | l'accès est terminé, la banque l'a retiré avant son terme, ou Badlen l'a fermé quand la clé a changé : reconnectez le compte                                              |

Dans l'onglet Synchronisations, un compte dont la dernière synchronisation a échoué affiche **Échec de
synchronisation** avec son motif. Quand le motif est la clé, sa carte se trouve dans ce même onglet.
Un compte dont la première synchronisation n'a pas abouti dans l'heure affiche _Historique incomplet_ : le
renouvellement de l'accès rattrape le reste.

## Comment se passent les synchronisations

- **La première synchronisation** récupère tout l'historique que la banque fournit dans l'heure qui suit votre
  accord ; passé cette heure, la banque ne remonte plus que 90 jours en arrière. Sur un compte
  dont les opérations sont déjà arrivées par relevé, elle commence le lendemain de la dernière,
  pour qu'une ligne que la banque libelle autrement ne soit pas écrite deux fois.
- **Ensuite** Badlen synchronise chaque compte relié quatre fois par jour, à 1 h, 7 h, 13 h et 19 h à
  l'heure du serveur, ce que la banque permet en votre absence. **Synchroniser** le fait tout de suite.
  Chaque synchronisation reprend une semaine avant la précédente, parce qu'une banque liste certaines
  opérations plusieurs jours après leur date comptable ; le contrôle des doublons de l'import de
  relevé les garde en un seul exemplaire.
- **L'accès dure** autant que la banque l'accorde, 180 jours au plus. Deux semaines avant son
  terme, un bandeau en haut de chaque page propose de le renouveler. Le renouvellement retourne directement à
  la même banque, et les comptes qu'il couvre gardent leur historique. Une banque qui retire l'accès
  avant son terme est signalée de la même façon, comme un compte à reconnecter.

## La règle du solde

Le solde comptable de la banque devient le solde du jour du compte seulement s'il est égal à celui
de Badlen : le dernier solde plus toutes les opérations depuis, au centime près. Sinon rien n'est
écrit, et le chiffre de la banque est affiché à côté de celui de Badlen, avec l'écart. Un écart de
moins d'un jour vient en général d'une opération que la banque compte sans l'avoir encore listée ;
un écart qui dure plus d'un jour de synchronisations peut venir d'une opération absente de Badlen, ou
présente deux fois.

## L'onglet Synchronisations

**Réglages → Synchronisations** (`/reglages/synchronisations`) liste toutes les sources qui
mettent un compte à jour automatiquement, et les clés qu'utilise Badlen pour y accéder. Chaque connexion
bancaire indique sa banque, la fin de l'accès et les jours restants, puis chaque compte qu'elle
synchronise : sa valeur, son état (à jour, en attente de la banque, écart de solde, à renouveler, à
reconnecter, échec de synchronisation avec son motif, ou compte à choisir), sa dernière synchronisation, la
prochaine, le nombre d'opérations importées à la dernière synchronisation et le nombre de
synchronisations programmées qui restent sur les quatre du jour.

De là, vous synchronisez un compte tout de suite, renouvelez l'accès avant son terme ou le reconnectez
une fois terminé, déconnectez un compte, l'ouvrez, ou en connectez un autre. Les actions d'une
ligne sont des icônes, nommées pour un lecteur d'écran et au survol ; reconnecter un accès terminé
est écrit en toutes lettres, puisque c'est alors la seule chose à faire sur cette carte. Déconnecter
arrête les synchronisations et garde toutes les opérations déjà importées ; quand plus aucun compte ne passe
par cet accès, la banque est priée de le fermer. Retirer la clé ou la remplacer par une autre,
supprimer votre compte, ou restaurer une sauvegarde scellée qui porte une autre clé ferme tous les
accès ouverts par l'ancienne, et les comptes qui en dépendaient sont à reconnecter ; une sauvegarde
scellée qui lie un compte par un autre accès ferme celui qu'elle remplace. Une sauvegarde sans
phrase de passe ne ramène aucun lien bancaire, et laisse en place celui qui existe.

Le même onglet liste les [adresses crypto](/fr/your-wealth/crypto-wallet/) que Badlen suit. L'onglet
**Réglages** d'un compte garde une ligne qui dit s'il est synchronisé avec une banque, avec un lien vers cet
onglet.

## Vu par le prestataire

Enable Banking effectue chaque synchronisation pour vous : il voit donc ce qu'elle renvoie, les comptes
que vous avez rattachés, leurs opérations et leurs soldes. Quand vous êtes devant l'écran, sur
**Synchroniser** et au retour de votre banque, Badlen transmet aussi l'adresse et l'agent de votre
navigateur, comme la banque le demande ; les synchronisations programmées ne transmettent ni l'un ni l'autre.

L'aller-retour vers votre banque porte une note signée qui nomme l'adresse de l'instance, votre
identifiant d'utilisateur dans Badlen et le compte en train d'être relié, encodée mais lisible. La
banque, Enable Banking et l'hébergeur de `badlen.fr` peuvent la lire, avec le code à usage unique que
la banque renvoie. Rien de tout cela ne sert sans votre clé privée, qui ne quitte jamais votre
instance. Une instance servie en `http` simple fait passer ce code et cette note en clair sur son
propre réseau.

## Pourquoi la banque revient par badlen.fr

Une banque ne renvoie qu'à une adresse `https` enregistrée dans l'application, et une instance
auto-hébergée n'en a souvent aucune, ou une qui change d'un lecteur à l'autre. La banque revient
donc sur `https://badlen.fr/bank-return/`, une page statique qui lit quelle instance a lancé la
connexion et lui transmet la réponse. Elle ne garde rien. La première fois qu'un navigateur revient
vers une adresse d'instance donnée, la page nomme cette adresse et attend que vous la confirmiez ;
ensuite, elle transmet d'elle-même. Votre instance refuse alors une réponse qu'elle n'a pas signée,
qui date de plus d'une heure, ou qui a été lancée dans un autre navigateur.

Une personne qui gère son instance et préfère une page à elle règle `BANK_SYNC_RELAY_URL` sur son
adresse, et enregistre cette adresse-là dans l'application.

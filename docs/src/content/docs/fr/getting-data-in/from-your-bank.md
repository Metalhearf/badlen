---
title: Depuis votre banque
description: La lecture facultative d'un compte courant chez sa banque, par une application à vous, ce qu'elle lit, comment la mettre en place, à quel rythme elle lit, et où voir son état.
sidebar:
  order: 6
---

Badlen peut lire les opérations comptabilisées d'un compte courant chez sa banque, par une
application à vous chez Enable Banking, un service de lecture qui détient l'agrément que les
banques exigent. La lecture est éteinte tant que la personne qui gère l'instance ne l'allume pas,
et chaque lecteur apporte sa propre application : sa clé reste sur votre instance, et aucun compte
d'autrui n'y passe.

## Les comptes courants seulement

Elle lit les **comptes courants** seulement : leurs opérations comptabilisées et leur solde
comptable. Les opérations en attente sont laissées de côté, parce que leur libellé change une fois
comptabilisées.

Les banques n'ouvrent pas par ce canal les livrets, les PEA, les contrats d'assurance vie ni les
comptes de carte. Ceux-là restent sur les soldes que vous indiquez chaque mois,
[à la main](/fr/getting-data-in/by-hand/) ou [par relevé](/fr/getting-data-in/from-a-statement/).
Une carte qui répète chaque achat sur son compte courant n'est jamais lue comme un compte à part.

## La mettre en place

La personne qui gère l'instance l'allume d'abord :

1. Mettez `BANK_SYNC_ENABLED=true` dans `.env` et redémarrez (voir
   [Configuration](/fr/install/configuration/)).
2. Dans **Réglages → Administration**, l'interrupteur **Connexion bancaire** est actif par défaut.
   L'éteindre ferme la lecture pour tous les lecteurs sans toucher au fichier.

Puis chaque lecteur :

1. Créez votre propre application dans l'espace de gestion d'Enable Banking, en mode **production
   restreinte**. Elle lit vos propres comptes, ce qui suffit à Badlen, et ne demande aucun examen.
2. Ajoutez `https://badlen.fr/bank-return/` à ses **Redirect URLs**. Laissez vides les origines du
   widget et des webhooks.
3. Dans l'espace de gestion, rattachez à cette application les comptes bancaires à lire.
4. Dans Badlen, sous **Réglages → Synchronisations**, **Clé de lecture bancaire**, saisissez l'**Identifiant
   d'application** et choisissez la clé privée de l'application, le fichier `.pem`. La clé est
   enregistrée chiffrée, et aucun de ses caractères n'est réaffiché.
5. Dans le même onglet, appuyez sur **Connecter un compte courant**, choisissez
   le compte si vous en avez plusieurs, puis le pays et le nom de votre banque. La page de votre
   banque s'ouvre ; une fois l'accès accordé, elle vous renvoie vers Badlen.

Quand la banque ouvre plusieurs comptes courants à la fois, Badlen relie celui qu'il connaît déjà
par son identifiant bancaire, ou le seul compte courant. Sinon il demande lequel est celui-ci, dans
l'heure que la banque accorde.

## Comment se passent les lectures

- **La première lecture** prend tout l'historique que la banque sert dans l'heure qui suit votre
  accord. Sur un compte dont les opérations sont déjà arrivées par relevé, elle commence le
  lendemain de la dernière, pour qu'une ligne que la banque libelle autrement ne soit pas écrite
  deux fois.
- **Ensuite** Badlen lit chaque compte relié quatre fois par jour, à 1 h, 7 h, 13 h et 19 h à
  l'heure du serveur, ce que la banque permet en votre absence. **Synchroniser** lit tout de suite.
  Chaque lecture reprend une semaine avant la précédente, parce qu'une banque liste certaines
  opérations plusieurs jours après leur date comptable ; le contrôle des doublons de l'import de
  relevé les garde en un seul exemplaire.
- **L'accès dure** ce que la banque l'accorde, 180 jours au plus. Deux semaines avant son terme, un
  bandeau en haut de chaque page propose de le renouveler. Le renouvellement retourne directement à
  la même banque, et les comptes qu'il lit gardent leur historique. Une banque qui retire l'accès
  avant son terme est signalée de la même façon, comme un compte à reconnecter.

## La règle du solde

Le solde comptable de la banque devient le solde du jour du compte seulement s'il est égal à celui
de Badlen : le dernier solde plus toutes les opérations depuis, au centime près. Sinon rien n'est
écrit, et le chiffre de la banque est affiché à côté de celui de Badlen, avec l'écart. Un écart de
moins d'un jour vient en général d'une opération que la banque compte sans l'avoir encore listée ;
un écart qui dure plus d'un jour de lectures peut venir d'une opération absente de Badlen, ou
présente deux fois.

## L'onglet Synchronisations

**Réglages → Synchronisations** (`/reglages/synchronisations`) liste toutes les sources qui
tiennent un compte à jour seules, et les clés avec lesquelles Badlen les lit. Chaque connexion
bancaire indique sa banque, la fin de l'accès et les jours restants, puis chaque compte qu'elle
lit : sa valeur, son état (à jour, en attente de la banque, écart de solde, à renouveler, à
reconnecter, lecture en échec avec son motif, ou compte à choisir), sa dernière lecture, la
prochaine, le nombre d'opérations importées à la dernière lecture et le nombre de lectures
programmées qui restent sur les quatre du jour.

De là, vous lisez un compte tout de suite, renouvelez l'accès avant son terme ou le reconnectez
une fois terminé, déconnectez un compte, l'ouvrez, ou en connectez un autre. Les actions d'une
ligne sont des icônes, nommées pour un lecteur d'écran et au survol ; reconnecter un accès terminé
est écrit en toutes lettres, puisque c'est alors la seule chose à faire sur cette carte. Déconnecter arrête les lectures et garde toutes les
opérations déjà importées ; quand plus aucun compte ne passe par cet accès, la banque est priée de
le fermer.

Le même onglet liste les [adresses crypto](/fr/your-wealth/crypto-wallet/) que Badlen suit. L'onglet
**Réglages** d'un compte garde une ligne qui dit si une banque le lit, avec un lien vers cet
onglet.

## Pourquoi la banque revient par badlen.fr

Une banque ne renvoie qu'à une adresse `https` enregistrée dans l'application, et une instance
auto-hébergée n'en a souvent aucune, ou une qui change d'un lecteur à l'autre. La banque revient
donc sur `https://badlen.fr/bank-return/`, une page statique qui lit quelle instance a lancé la
connexion et lui transmet aussitôt la réponse. Elle ne garde rien. Le code qu'elle transmet ne sert
qu'avec votre clé privée, qui reste sur votre instance, et votre instance refuse une réponse qu'elle
n'a pas signée ou qui date de plus d'une heure.

Une personne qui gère son instance et préfère une page à elle règle `BANK_SYNC_RELAY_URL` sur son
adresse, et enregistre cette adresse-là dans l'application.

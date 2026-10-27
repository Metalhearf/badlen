---
title: FAQ
description: Des réponses courtes aux questions que le reste de ce site laisse ouvertes, chacune renvoyant à la page qui la développe.
sidebar:
  order: 1
---

Chaque réponse ici est courte et finit sur un lien ; une réponse qui demande un paragraphe
se trouve sur la page derrière le lien, et c'est cette page qu'il faut lire.

## Avant d'installer

**Est-ce que quelque chose sort de ma machine, et vers qui ?** Ce que vous enregistrez, jamais.
Pour valoriser un titre, une cryptomonnaie ou un portefeuille, le serveur envoie son ISIN, son
ticker ou son adresse publique à quelques services publics.
[D'où viennent les données](/fr/docs/how-it-works/data-sources/) les nomme un par un.

**C'est gratuit ? Sous quelle licence ?** Gratuit, sous AGPL-3.0 : vous pouvez le faire tourner,
le lire, le modifier, et publier vos modifications si vous servez une copie modifiée à d'autres.
[La licence](https://github.com/Metalhearf/badlen/blob/main/LICENSE) en donne le texte complet.

**Est-ce que ça marche hors de France ?** Il tourne partout, mais tout total est en euros, et le
cours comme plusieurs simulateurs suivent les règles fiscales et les chiffres français.
[Comment tout reste à jour](/fr/docs/how-it-works/limits/#pas-encore) dit ce qu'une seule devise
laisse de côté.

**Est-ce que je peux l'installer sur mon téléphone ?** Oui, comme application web : le
navigateur du téléphone l'ajoute à l'écran d'accueil et elle s'ouvre dans sa propre fenêtre. Il
lui faut du HTTPS avec un certificat auquel le téléphone se fie.
[Derrière un proxy](/fr/docs/install/behind-a-proxy/#la-boucle-de-connexion) dit pourquoi.

**Est-ce que je peux l'installer sans Docker ?** Par aucune voie documentée : chaque page
d'installation lance les deux conteneurs de Docker Compose, et aucune autre façon n'est testée.
[Prérequis](/fr/docs/install/requirements/) énumère ce que la machine doit avoir.

## Faire entrer les données

**Où est-ce que je dépose mon CSV ?** Nulle part : aucun lecteur CSV, OFX ou QIF, et aucun
écran de dépôt. Les opérations se saisissent une à une, ou se poussent par paquets.
[Les cinq voies d'entrée](/fr/docs/getting-data-in/ways-in/) montre comment.

**Est-ce que Badlen se synchronise avec ma banque ?** Non : il n'utilise ni agrégateur,
ni robot de collecte d'écran, ni open banking. La seule chose qu'il lit tout seul est un
portefeuille crypto, depuis son adresse publique.
[Sans synchronisation bancaire](/fr/docs/how-it-works/why-no-bank-sync/) explique ce que le
droit exige et ce que fait chaque logiciel comparable.

**Puis-je tenir un compte en dollars ?** Non. Rien ici ne convertit d'argent, donc un tel
compte est refusé à la création et un cours étranger n'entre dans aucun total.
[Comment tout reste à jour](/fr/docs/how-it-works/limits/#pas-encore) détaille ce que cela laisse de côté.

**À quoi sert la clé Moralis de Réglages → Accès ?** À trouver les jetons ERC-20 d'une adresse
Ethereum suivie ; sans elle, l'adresse ne rapporte que son ether. Un compte Moralis gratuit en
délivre une. [D'où viennent les données](/fr/docs/how-it-works/data-sources/#les-clés) en dit plus.

**Il n'y a pas d'entrée Ajouter dans le menu.** À la place, trois commandes mènent à l'écran
d'ajout, et deux d'entre elles sont temporaires.
[Votre premier compte](/fr/docs/first-steps/your-first-account/) vous fait passer par la
première.

## Des chiffres qui semblent faux

**Mon PEA vaut le double de ce qu'il devrait.** La case du montant demandait ses
_espèces_, et la valeur d'un compte est ce montant plus ses lignes.
[La case du montant](/fr/docs/first-steps/the-amount-field/) dit quelle case attend quoi.

**Une ligne ne vaut rien.** La source de cours n'a pas pu répondre, ou le cours est revenu
dans une devise que rien ne convertit. Les lignes sans cours comptent à part.
[Lignes](/fr/docs/your-wealth/holdings/) dit où elles vont.

**J'ai écrit une règle et rien n'a bougé.** Recatégoriser ne lit que ce qui n'est rangé
nulle part ; une opération déjà rangée n'est jamais réécrite.
[Catégories et règles](/fr/docs/your-wealth/categories-and-rules/) donne le moyen de contourner
cela.

**Performance et le tableau de bord ne sont pas d'accord.** Le tableau de bord lit tout
votre patrimoine net ; Performance ne lit que les lignes investies.
[Performance](/fr/docs/planning/performance/) explique l'écart.

**Tous les montants sont des tirets.** Masquer les montants est actif, et l'œil du
tableau de bord et l'entrée du menu utilisateur sont un seul interrupteur enregistré sur
votre compte. [Tableau de bord](/fr/docs/your-wealth/dashboard/) montre où il se trouve.

**La carte FIRE manque dans Projections.** Elle inverse une année de dépenses de compte
courant, donc sans aucune enregistrée elle n'est pas dessinée.
[Indépendance financière](/fr/docs/planning/financial-independence/) dit ce qu'il lui faut.

## Conserver vos données

**Sauvegarde ou export ?** Deux copies : l'export JSON, ce sont les données d'un lecteur,
le `pg_dump`, c'est toute la machine. Prenez les deux.
[Sauvegarder](/fr/docs/administration/backups/) les met côte à côte.

**Comment je ressors mes données si je pars ?** Réglages → Données → Vos données télécharge
tout ce que contient votre compte en un seul fichier JSON, lisible ou scellé par une phrase
de passe. Il n'existe aucun export CSV.
[Exporter vos données](/fr/docs/settings-and-security/export-your-data/) le déroule.

**Qu'est-ce qui se passe si je ne touche à rien pendant six mois ?** Rien ne casse : les cours
continuent de se rafraîchir chaque nuit, et chaque solde que vous saisissez reste à son dernier
chiffre, étiqueté de sa date. [Comment tout reste à jour](/fr/docs/how-it-works/limits/#votre-part)
explique pourquoi.

**Mes données sont-elles chiffrées ?** Deux colonnes le sont, votre secret de double
authentification et vos clés API de fournisseurs. Le reste est en clair.
[Ce qui est chiffré](/fr/docs/settings-and-security/encryption/) les nomme toutes.

**Mes chiffres de simulateur ont disparu sur un autre appareil.** Tous les simulateurs
sauf Monte-Carlo gardent ce que vous saisissez dans ce navigateur-là seulement, dans aucun
export. [Simulateurs](/fr/docs/planning/simulators/) dit lequel est lequel.

## L'instance elle-même

**Où est l'onglet Administration ?** Il n'est dessiné que pour un compte dont le rôle est
`admin`, qui sur une instance neuve est celui qui s'est inscrit le premier.
[Inscriptions ouvertes](/fr/docs/administration/registration/) porte la règle.

**J'ai oublié mon mot de passe.** Avec un serveur de messagerie configuré, le lien de
réinitialisation part par courriel vers le compte ; sans serveur, ce qui est l'état d'une
instance neuve, il part dans le journal de l'application, où quelqu'un ayant accès au
serveur le lit. [Premier démarrage](/fr/docs/install/first-start/) montre les deux, et
[Configuration](/fr/docs/install/configuration/) énumère les variables `SMTP_*`.

**Pourquoi la démo refuse-t-elle tout ?** Elle est en lecture seule pour chaque visiteur :
tout ce qui n'est pas une lecture répond `403`, hormis se déconnecter et l'export JSON.
[Le compte de démonstration](/fr/docs/administration/try-the-demo/) énumère les deux exceptions.

**Plusieurs personnes peuvent-elles partager une instance ?** Oui, chacune ne voyant que
ses propres données et aucune de celles des autres.
[Gérer les utilisateurs](/fr/docs/administration/users/) explique ce qu'un administrateur peut
voir et ne peut pas voir.

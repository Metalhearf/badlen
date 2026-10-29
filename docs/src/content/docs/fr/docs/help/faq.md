---
title: FAQ
description: Des réponses courtes aux questions que le reste du site laisse en suspens, chacune avec un lien vers la page qui la développe.
sidebar:
  order: 1
---

Les réponses sont courtes et se terminent par un lien : quand une question mérite plus de
quelques lignes, c'est la page liée qui y répond en détail.

## Avant d'installer

**Est-ce que des données quittent ma machine, et vers qui ?** Ce que vous enregistrez, jamais.
Pour valoriser un titre, une cryptomonnaie ou un portefeuille, le serveur envoie son ISIN, son
ticker ou son adresse publique à quelques services publics, que liste [D'où viennent les
données](/fr/docs/how-it-works/data-sources/).

**C'est gratuit ? Sous quelle licence ?** Gratuit, sous AGPL-3.0 : vous pouvez le faire tourner,
le lire, le modifier, et publier vos modifications si vous servez une copie modifiée à d'autres.
Le texte complet est dans [la licence](https://github.com/Metalhearf/badlen/blob/main/LICENSE).

**Est-ce que ça marche hors de France ?** Badlen tourne partout, mais tous les totaux sont en
euros, et le cours comme plusieurs simulateurs reposent sur la fiscalité et les chiffres
français. [Comment tout reste à jour](/fr/docs/how-it-works/limits/#pas-encore) explique ce
qu'implique une devise unique.

**Est-ce que je peux l'installer sur mon téléphone ?** Oui, comme application web : le
navigateur du téléphone l'ajoute à l'écran d'accueil, et elle s'ouvre dans sa propre fenêtre.
Il faut pour cela du HTTPS, avec un certificat reconnu par le téléphone ; [Derrière un
proxy](/fr/docs/install/behind-a-proxy/#la-boucle-de-connexion) explique pourquoi.

**Est-ce que je peux l'installer sans Docker ?** Pas de façon documentée : toutes les pages
d'installation lancent les deux conteneurs de Docker Compose, et aucune autre méthode n'est
testée. [Prérequis](/fr/docs/install/requirements/) liste ce dont la machine a besoin.

## Faire entrer les données

**Où est-ce que je dépose mon CSV ?** Nulle part : Badlen ne lit ni CSV, ni OFX, ni QIF, et
n'a pas d'écran de dépôt. Les opérations se saisissent une à une, ou s'envoient par lots ;
[Les cinq voies d'entrée](/fr/docs/getting-data-in/ways-in/) expliquent comment.

**Est-ce que Badlen se synchronise avec ma banque ?** Non : il n'utilise ni agrégateur, ni
robot qui aspire vos pages bancaires, ni open banking. Seul un portefeuille crypto se met à
jour tout seul, à partir de son adresse publique. [Sans synchronisation
bancaire](/fr/docs/how-it-works/why-no-bank-sync/) explique ce qu'exige la loi et ce que font
les logiciels comparables.

**Puis-je tenir un compte en dollars ?** Non. Badlen ne convertit aucun montant : un tel
compte est donc refusé à la création, et un cours en devise étrangère n'entre dans aucun
total.
[Comment tout reste à jour](/fr/docs/how-it-works/limits/#pas-encore) détaille ce que cela laisse de côté.

**À quoi sert la clé Moralis de Réglages → Accès ?** À récupérer les jetons ERC-20 d'une
adresse Ethereum suivie ; sans elle, seul l'ether est récupéré. Un compte Moralis gratuit
suffit pour en obtenir une. [D'où viennent les
données](/fr/docs/how-it-works/data-sources/#les-clés) donne plus de détails.

**Il n'y a pas d'entrée Ajouter dans le menu.** C'est normal : trois boutons mènent à
l'écran d'ajout, dont deux sont temporaires. [Votre premier
compte](/fr/docs/first-steps/your-first-account/) vous guide par le premier.

## Des chiffres qui semblent faux

**Mon PEA vaut le double de ce qu'il devrait.** La case du montant demandait ses
_espèces_, et la valeur d'un compte correspond à ce montant plus ses lignes. [La case du
montant](/fr/docs/first-steps/the-amount-field/) précise ce qu'attend chaque case.

**Une ligne ne vaut rien.** La source de cours n'a pas répondu, ou le cours est arrivé dans
une devise que Badlen ne convertit pas. Les lignes sans cours sont comptées à part ;
[Lignes](/fr/docs/your-wealth/holdings/) explique où elles apparaissent.

**J'ai écrit une règle et rien n'a changé.** Recatégoriser ne traite que les opérations sans
catégorie ; une opération déjà classée n'est jamais modifiée. [Catégories et
règles](/fr/docs/your-wealth/categories-and-rules/) explique comment faire autrement.

**Performance et le tableau de bord ne sont pas d'accord.** Le tableau de bord porte sur
tout votre patrimoine net ; Performance, seulement sur les lignes investies.
[Performance](/fr/docs/planning/performance/) explique l'écart.

**Tous les montants sont remplacés par des tirets.** Masquer les montants est activé ; l'œil
du tableau de bord et l'entrée du menu utilisateur commandent le même réglage, enregistré
dans votre compte. [Tableau de bord](/fr/docs/your-wealth/dashboard/) indique où il se
trouve.

**La carte FIRE manque dans Projections.** Elle se calcule à partir d'une année de dépenses
sur compte courant : sans aucune dépense enregistrée, elle ne s'affiche pas.
[Indépendance financière](/fr/docs/planning/financial-independence/) précise ce dont elle a
besoin.

## Conserver vos données

**Sauvegarde ou export ?** Ce sont deux copies différentes : l'export JSON contient les
données d'un utilisateur, le `pg_dump` toute l'instance. Faites les deux.
[Sauvegarder](/fr/docs/administration/backups/) les compare.

**Comment récupérer mes données si je pars ?** Réglages → Données → Vos données télécharge
tout le contenu de votre compte en un seul fichier JSON, en clair ou scellé par une phrase
de passe. Il n'existe pas d'export CSV. [Exporter vos
données](/fr/docs/settings-and-security/export-your-data/) détaille la marche à suivre.

**Que se passe-t-il si je ne touche à rien pendant six mois ?** Rien ne casse : les cours
continuent d'être mis à jour chaque nuit, et chaque solde saisi garde sa dernière valeur,
avec sa date. [Comment tout reste à jour](/fr/docs/how-it-works/limits/#votre-part) explique
pourquoi. Seule exception, un relais que vous avez mis en place : 90 jours sans connexion
(60 ou 180 si vous l'avez choisi) déclenchent ses relances.

**Badlen peut-il dire à mes proches où sont mes comptes ?** Réglages → Transmission rédige une
lettre pour eux, imprimée en PDF, et peut la leur envoyer par e-mail si vous ne répondez plus
pendant longtemps. Elle n'ouvre aucun compte et ne remplace ni un testament ni un notaire.
[Transmettre à un proche](/fr/docs/settings-and-security/hand-over/) explique l'un et l'autre.

**Mes données sont-elles chiffrées ?** Trois colonnes le sont : votre secret de double
authentification, vos clés API de fournisseurs et le code d'ouverture d'un relais. Le reste est en clair. [Ce qui est
chiffré](/fr/docs/settings-and-security/encryption/) donne le détail.

**Mes chiffres de simulateur ont disparu sur un autre appareil.** Tous les simulateurs, sauf
Monte-Carlo, conservent vos saisies dans ce navigateur seulement, et aucun export ne les
inclut. [Simulateurs](/fr/docs/planning/simulators/) précise lequel fait quoi.

## L'instance elle-même

**Où est l'onglet Administration ?** Il n'apparaît que pour un compte qui a le rôle `admin`,
c'est-à-dire, sur une instance neuve, le premier inscrit. [Inscriptions
ouvertes](/fr/docs/administration/registration/) détaille la règle.

**J'ai oublié mon mot de passe.** Si un serveur de messagerie est configuré, le lien de
réinitialisation part par courriel à l'adresse du compte ; sinon, comme sur une instance
neuve, il est écrit dans le journal de l'application, où une personne ayant accès au
serveur peut le lire. [Premier démarrage](/fr/docs/install/first-start/) décrit les deux
cas, et [Configuration](/fr/docs/install/configuration/) liste les variables `SMTP_*`.

**Pourquoi la démo refuse-t-elle tout ?** Le compte de démonstration d'une instance est en
lecture seule pour tous les visiteurs : toute action autre qu'une lecture reçoit une `403`, sauf
la déconnexion et l'export JSON. [Le compte de démonstration](/fr/docs/administration/try-the-demo/)
présente ces deux exceptions. La [démo en ligne](/fr/docs/start-here/online-demo/) n'est
partagée avec personne : elle accepte vos modifications, jusqu'au rechargement de la page.

**Plusieurs personnes peuvent-elles partager une instance ?** Oui : chacune ne voit que ses
propres données, jamais celles des autres. [Gérer les
utilisateurs](/fr/docs/administration/users/) explique ce qu'un administrateur peut voir ou
non.

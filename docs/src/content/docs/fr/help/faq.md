---
title: FAQ
description: Des réponses courtes aux questions que le reste du site laisse en suspens, chacune avec un lien vers la page qui la développe.
sidebar:
  order: 1
---

Chaque réponse est courte et renvoie à la page qui la développe. Un message d'erreur, ou
quelque chose qui a cessé de marcher, se cherche plutôt dans [Dépannage](/fr/help/troubleshooting/).

## Avant d'installer

**Des données quittent-elles ma machine, et vers qui ?** Ce que vous enregistrez, jamais.
Pour valoriser un titre, une cryptomonnaie ou un portefeuille, le serveur envoie son ISIN, son
ticker ou son adresse publique à quelques services publics, que liste [D'où viennent les
données](/fr/how-it-works/data-sources/).

**C'est gratuit ? Sous quelle licence ?** Oui, et open source, sous la GNU AGPL-3.0 : vous
pouvez l'utiliser, l'étudier, le modifier et le partager. Quiconque distribue Badlen ou le
propose comme service en ligne doit publier ses modifications sous la même licence. Pour un
autre arrangement, écrivez à license@badlen.fr. Le texte complet est dans [la
licence](https://github.com/Metalhearf/badlen/blob/main/LICENSE).

**Badlen marche-t-il hors de France ?** Badlen tourne partout, mais tous les totaux sont en
euros, et le cours comme plusieurs simulateurs reposent sur la fiscalité et les chiffres
français. [Comment tout reste à jour](/fr/how-it-works/limits/#pas-encore) explique ce
qu'implique une devise unique.

**Puis-je l'installer sur mon téléphone ?** Oui, comme application web : le
navigateur du téléphone l'ajoute à l'écran d'accueil, et elle s'ouvre dans sa propre fenêtre.
Il faut pour cela du HTTPS, avec un certificat reconnu par le téléphone ; [Derrière un
proxy](/fr/install/behind-a-proxy/#la-boucle-de-connexion) explique pourquoi.

**Puis-je l'installer sans Docker ?** Pas de façon documentée : toutes les pages
d'installation lancent les deux conteneurs de Docker Compose, et aucune autre méthode n'est
testée. [Prérequis](/fr/install/requirements/) liste ce dont la machine a besoin.

## Faire entrer les données

**Où déposer mon CSV ?** Sur la tuile **Relevé de compte** de l'écran d'ajout, ou
par **Importer un relevé** dans l'onglet **Mouvements** d'un compte. Il lit les fichiers OFX, QFX,
QIF et CSV, et montre ce qu'il a trouvé avant d'écrire quoi que ce soit. [Depuis un
relevé](/fr/getting-data-in/from-a-statement/) le décrit, et [Les six voies
d'entrée](/fr/getting-data-in/ways-in/) les autres voies.

**Des lignes de mon relevé ne sont pas entrées.** L'aperçu les liste sous **Lignes
illisibles**, chacune avec son numéro et la valeur qui n'a pas pu être lue ; les lignes **Déjà
dans le compte** ou **Supprimées auparavant** sont ignorées exprès. Un fichier refusé en entier
dit pourquoi. [Quand le fichier est
refusé](/fr/getting-data-in/from-a-statement/#quand-le-fichier-est-refusé) donne chaque message
et la marche à suivre.

**Badlen se synchronise-t-il avec ma banque ?** Pour un compte courant, oui, si l'instance
l'active : par une application que vous créez vous-même chez Enable Banking, jusqu'à quatre fois
par jour, comme le décrit [Depuis votre banque](/fr/getting-data-in/from-your-bank/). L'épargne,
les comptes-titres et l'assurance vie restent sur les soldes que vous indiquez. [Comment Badlen se connecte
à une banque](/fr/how-it-works/reading-a-bank/) explique ce qu'exige la loi et pourquoi il faut
votre propre application.

**Ma banque ne se synchronise plus.** **Réglages → Synchronisations** donne l'état de chaque
compte relié et le motif d'un échec de synchronisation. Le plus souvent, l'accès accordé par la banque,
180 jours au plus, a pris fin et le compte est à reconnecter. [Depuis votre
banque](/fr/getting-data-in/from-your-bank/#quand-quelque-chose-bloque) liste chaque message.

**Puis-je tenir un compte en dollars ?** Non. Badlen ne convertit aucun montant : un tel
compte est donc refusé à la création, et un cours en devise étrangère n'entre dans aucun
total. [Comment tout reste à jour](/fr/how-it-works/limits/#pas-encore) détaille ce que cela
laisse de côté.

**À quoi sert la clé Moralis de Réglages → Synchronisations ?** À récupérer les jetons ERC-20 d'une
adresse Ethereum suivie ; sans elle, seul l'ether est récupéré. Un compte Moralis gratuit
suffit pour en obtenir une. [D'où viennent les
données](/fr/how-it-works/data-sources/#les-clés) donne plus de détails.

**Il n'y a pas d'entrée Ajouter dans le menu.** C'est normal : trois boutons mènent à
l'écran d'ajout, dont deux sont temporaires. [Votre premier
compte](/fr/first-steps/your-first-account/) vous guide par le premier.

## Des chiffres qui semblent faux

**Mon PEA vaut le double de ce qu'il devrait.** La case du montant demandait ses
_espèces_, et la valeur d'un compte correspond à ce montant plus ses lignes. [La case du
montant](/fr/first-steps/the-amount-field/) précise ce qu'attend chaque case.

**Une ligne ne vaut rien.** La source de cours n'a pas répondu, ou le cours est arrivé dans
une devise que Badlen ne convertit pas. Les lignes sans cours sortent des totaux et sont
comptées à part, et l'administrateur peut corriger un mauvais rapprochement ou saisir un cours
à la main. [Un cours manquant ou faux](/fr/your-wealth/holdings/#un-cours-manquant-ou-faux)
traite les deux cas.

**J'ai écrit une règle et rien n'a changé.** Recatégoriser ne traite que les opérations sans
catégorie ; une opération déjà classée n'est jamais modifiée. [Catégories et
règles](/fr/your-wealth/categories-and-rules/) explique comment faire autrement.

**Performance et le tableau de bord ne sont pas d'accord.** Le tableau de bord porte sur
tout votre patrimoine net ; Performance, seulement sur les lignes investies.
[Performance](/fr/planning/performance/) explique l'écart.

**Tous les montants sont remplacés par des tirets.** Masquer les montants est activé ; l'œil
du tableau de bord et l'entrée du menu utilisateur commandent le même réglage, enregistré
dans votre compte. [Tableau de bord](/fr/your-wealth/dashboard/) indique où il se
trouve.

**La carte FIRE manque dans Projections.** Elle se calcule à partir d'une année de dépenses
sur compte courant : sans aucune dépense enregistrée, elle ne s'affiche pas.
[Indépendance financière](/fr/planning/financial-independence/) précise ce dont elle a
besoin.

## Conserver vos données

**Sauvegarde ou export ?** Ce sont deux copies différentes : l'export JSON contient les
données d'un utilisateur, le `pg_dump` toute l'instance. Faites les deux.
[Sauvegarder](/fr/administration/backups/) les compare, et [Restaurer un
export](/fr/administration/restore/) explique comment en ramener un, et [Quand le fichier est
refusé](/fr/getting-data-in/from-a-file/#quand-le-fichier-est-refusé) explique un refus.

**Comment récupérer mes données si je pars ?** Réglages → Données → Vos données télécharge
tout le contenu de votre compte en un seul fichier JSON, en clair ou scellé par une phrase
de passe. Il n'existe pas d'export CSV. [Exporter vos
données](/fr/settings-and-security/export-your-data/) détaille la marche à suivre.

**Que se passe-t-il si je ne touche à rien pendant six mois ?** Rien ne casse : les cours
continuent d'être mis à jour chaque nuit, et chaque solde saisi garde sa dernière valeur,
avec sa date. [Comment tout reste à jour](/fr/how-it-works/limits/#votre-part) explique
pourquoi. Seule exception, un relais que vous avez mis en place : 90 jours sans connexion
(60 ou 180 si vous l'avez choisi) déclenchent ses relances.

**Badlen peut-il dire à mes proches où sont mes comptes ?** Réglages → Transmission rédige une
lettre pour eux, imprimée en PDF, et peut la leur envoyer par e-mail si vous ne répondez plus
pendant longtemps. Elle n'ouvre aucun compte et ne remplace ni un testament ni un notaire.
[Transmettre à un proche](/fr/settings-and-security/hand-over/) explique l'un et l'autre.

**Mes données sont-elles chiffrées ?** Six secrets le sont : votre secret de double
authentification, vos clés API de fournisseurs, le code d'ouverture d'un relais, l'adresse et le code d'un lien en lecture seule et le mot de passe
du serveur de messagerie. Le reste est en clair. [Ce qui est chiffré](/fr/settings-and-security/encryption/) donne le détail.

**Mes chiffres de simulateur ont disparu sur un autre appareil.** Tous les simulateurs, sauf
Monte-Carlo, conservent vos saisies dans ce navigateur seulement, et aucun export ne les
inclut. [Simulateurs](/fr/planning/simulators/) précise lequel fait quoi.

## L'instance elle-même

**Où est l'onglet Administration ?** Il n'apparaît que pour un compte qui a le rôle `admin`,
c'est-à-dire, sur une instance neuve, le premier inscrit. [Inscriptions
ouvertes](/fr/administration/registration/) détaille la règle.

**J'ai perdu le téléphone qui porte mon second facteur.** Connectez-vous avec un code de
récupération, puis régénérez la série. Passer la double authentification sur un nouveau
téléphone demande un code de l'ancien ou la clé imprimée sous le QR code ; sans téléphone ni
code, seule la personne qui gère le serveur peut la désactiver. [Téléphone
perdu](/fr/settings-and-security/security/#téléphone-perdu) détaille chaque issue.

**J'ai oublié mon mot de passe.** Si un serveur de messagerie est configuré, le lien de
réinitialisation part par e-mail à l'adresse du compte ; sinon, comme sur une instance
neuve, il est écrit dans le journal de l'application, où une personne ayant accès au
serveur peut le lire. [Premier démarrage](/fr/install/first-start/) décrit les deux
cas, et [Configuration](/fr/install/configuration/) liste les variables `SMTP_*`.

**Plusieurs personnes peuvent-elles partager une instance ?** Oui : chacune ne voit que ses
propres données, jamais celles des autres. [Gérer les
utilisateurs](/fr/administration/users/) explique ce qu'un administrateur peut voir ou
non.

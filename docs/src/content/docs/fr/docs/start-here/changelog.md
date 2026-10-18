---
title: Journal des versions
description: "Badlen n'a pas encore été publié : aucune étiquette, aucune version à installer, et une seule entrée qui nomme ce qui a été construit avant une première version."
---

Badlen n'a jamais été publié. Le dépôt ne porte aucune étiquette, donc chaque instance fait
tourner une construction issue de `main`, que **Réglages → À propos** affiche avec le suffixe
`-dev`. Il n'existe aucun numéro de version à installer, aucun auquel comparer une instance,
et aucune date annoncée pour l'un ou l'autre.

C'est ce que cette page peut dire de plus utile aujourd'hui, et c'est pourquoi ce qui suit
n'est pas une liste de versions. C'est une seule entrée, qui nomme ce qui a été construit
jusqu'ici, par capacité plutôt que dans l'ordre où le travail s'est fait. Les versions
viendront se poser au-dessus, la plus récente en premier, le jour où il y en aura.

:::note[La conséquence sur une instance qui tourne]
Entre deux constructions issues de `main`, la version ne bouge pas : un onglet resté ouvert
n'a rien à comparer et ne reçoit pas la proposition de rechargement qu'une version publiée
lui vaudrait. [Mettre à jour une instance](/fr/docs/administration/updating/) dit quoi en
faire en attendant.
:::

## L'entrée que reçoit une version

Un titre par version publiée, avec le jour où elle a été coupée, et dessous ce qui change
pour qui se sert du produit : la capacité qu'elle ajoute, le comportement qu'elle modifie, et
ce qu'un exploitant doit faire au passage, par exemple une variable à renseigner avant que la
nouvelle image démarre. Ce qui n'a bougé qu'à l'intérieur du code n'y figure pas. Un lecteur
qui a sauté trois versions doit pouvoir lire trois entrées et savoir ce qui a changé sur son
écran.

## Avant la première version

Tout ce qui suit est dans le produit aujourd'hui, et la page liée depuis chaque paragraphe le
décrit en entier. Rien n'est daté ci-dessous, parce que rien n'appartient encore à une
version.

### Les comptes, et ce qu'ils portent

Les familles de comptes couvrent les formes ordinaires d'un foyer français : comptes courants
et livrets, PEA, comptes-titres, assurance-vie, portefeuilles crypto, crowdlending, biens
immobiliers, prêts et objets. Ils sont rangés par catégories, chacune avec son écran, et
chaque compte ouvre une fiche à lui. [Comptes](/fr/docs/your-wealth/accounts/) est la porte
d'entrée. Un compte-titres porte des [lignes](/fr/docs/your-wealth/holdings/) déclarées par
leur ISIN, chacune avec ses lots datés d'achat et de vente derrière elle ; un bien porte sa
description et le prêt qui le finance, dans
[Immobilier](/fr/docs/your-wealth/real-estate/) ; un
[portefeuille crypto](/fr/docs/your-wealth/crypto-wallet/) se déclare par sa chaîne et son
adresse publique, et lit son solde sur la chaîne.

### Les opérations, et les catégories où elles se rangent

Chaque compte porte un registre d'opérations, cherchable et filtrable par compte, catégorie,
sens et période, chaque opération prenant une note que vous écrivez vous-même.
[Opérations](/fr/docs/your-wealth/transactions/) le décrit. L'arbre des catégories est livré
rempli, revenus et transferts internes compris, et les règles que vous écrivez une fois
rangent en une passe ce qui arrive ensuite, comme l'explique
[Catégories et règles](/fr/docs/your-wealth/categories-and-rules/).

### Les cours, de sources qui ne vous demandent rien

Une ligne déclarée par son ISIN est valorisée sans que vous saisissiez quoi que ce soit, par
une chaîne de sources publiques, et une crypto comme un portefeuille surveillé de la même
façon. Chaque total dit l'âge du cours qui le porte, une ligne sans cours est comptée à part
plutôt que comme un zéro, et un cours qui revient dans une autre devise est tenu hors des
chiffres au lieu d'y être additionné. [Limites](/fr/docs/start-here/limits/) nomme chaque
serveur qu'une instance appelle et ce qui lui est demandé.

### L'historique, et ses trois lectures

Une instance enregistre son propre patrimoine net chaque nuit et reconstruit l'historique
d'une ligne à partir de ses lots datés. [Évolution](/fr/docs/planning/evolution/) dessine la
dérive de la répartition et la variation du portefeuille ;
[Performance](/fr/docs/planning/performance/) propose les deux lectures qui répondent à des
questions différentes, le patrimoine entier en euros et le portefeuille investi en
pourcentage, face à un indice de référence que vous choisissez ;
[Frais](/fr/docs/planning/fees/) rassemble ce que chaque plateforme et chaque produit vous a
coûté.

### Budget, objectifs et projections

[Budget](/fr/docs/planning/budget/) lit un périmètre de comptes que vous choisissez sur les
fenêtres que vous choisissez. [Objectifs](/fr/docs/planning/goals/) s'ouvre sur le matelas de
sécurité auquel le reste du produit renvoie, et porte les objectifs que vous financez en y
rattachant des comptes. [Projections](/fr/docs/planning/projections/) fait composer ce que
vous détenez face aux jalons que vous posez, et énonce un chiffre
d'[indépendance financière](/fr/docs/planning/financial-independence/). À côté, les
[simulateurs](/fr/docs/planning/simulators/) répondent chacun à une question sans toucher à
vos données.

### Les conseils, et le cours à côté d'eux

[Conseils](/fr/docs/your-wealth/advice/) lit des règles sur les chiffres que vous avez
saisis et écrit des cartes triées par gravité, avec un score de santé au-dessus. Aucun appel
externe n'est fait et aucun modèle n'intervient. [Apprendre](/fr/docs/planning/learn/) est un
cours de finances personnelles avec ses quiz, un glossaire et une pyramide du patrimoine,
écrit sur la fiscalité française, et [Progression](/fr/docs/first-steps/progress/) compte les
petites choses qui restent à faire, chacune nommant ce que l'application pourra vous dire une
fois faite.

### Vos données, et toutes les portes de sortie

L'[export JSON](/fr/docs/settings-and-security/export-your-data/) sort vos données, en clair
ou scellé par une phrase de passe, et le même fichier revient par la même porte. Un
exploitant dispose à côté de la
[sauvegarde de la base](/fr/docs/administration/backups/), de la procédure de
[restauration](/fr/docs/administration/restore/) et d'un exercice pour éprouver la sauvegarde
avant d'en avoir besoin. Effacer vos données financières sans supprimer votre compte, et
[supprimer le compte](/fr/docs/settings-and-security/delete-your-account/) lui-même, sont
deux gestes qui vous appartiennent.

### La connexion, et ce qu'une clé d'API ouvre

Une politique de mot de passe qui refuse un mot de passe devinable, l'authentification à deux
facteurs par TOTP avec ses codes de secours, la liste de vos sessions ouvertes, et une
réinitialisation qui part par courriel quand un serveur est configuré et dans le journal de
l'application quand il n'y en a pas :
[Mot de passe et 2FA](/fr/docs/settings-and-security/security/) les couvre. Les
[clés d'API](/fr/docs/automation/api-keys/) s'émettent par portée et sont ce avec quoi le
[serveur MCP](/fr/docs/automation/mcp-server/) et
l'[import de relevés](/fr/docs/automation/import-statements/) sont atteints.

### L'interface, en deux langues et sur un téléphone

L'application entière se lit en français ou en anglais, au choix dans les Réglages, et
[Apparence et langue](/fr/docs/settings-and-security/appearance/) porte les palettes, chacune
dans une variante claire et une sombre. Un seul interrupteur masque tous les montants de
l'application. Les dates se lisent et s'écrivent dans la notation que vous avez choisie, les
écrans tiennent sur un téléphone comme sur une tablette, et les contrastes, les cibles
tactiles, les anneaux de focus et les noms qu'une synthèse vocale prononce sont mesurés
plutôt que supposés, comme l'énonce
[Accessibilité](/fr/docs/help/accessibility/).

### Faire tourner une instance

Une seule image sert l'interface et l'API, applique ses propres migrations avant de servir, et
refuse de répondre sur une migration échouée. [Installer](/fr/docs/install/requirements/) est
le chemin d'entrée. Un administrateur ouvre ou ferme les inscriptions, allume le compte de
démonstration en lecture seule, et liste les utilisateurs de l'instance, dont chacun tient un
patrimoine que les autres ne voient pas.
[Administration](/fr/docs/administration/users/) est leur moitié du produit.

### Cette documentation

Le site que vous lisez fait partie du même travail : chaque page en anglais et en français,
une galerie des écrans du produit, et une référence de l'API publique engendrée depuis le
code plutôt qu'écrite à la main.

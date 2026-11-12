---
title: Feuille de route
description: Les idées à l'étude aujourd'hui, et ce qui a été écarté, avec la raison de chaque refus.
---

Cette page présente la vision du mainteneur pour le projet. Rien n'y est confirmé ni promis, et
chaque entrée peut changer ou disparaître. Aucune n'est datée ni rattachée à une version.

La première partie rassemble les idées que le mainteneur aimerait réaliser, la seconde ce qui a
été refusé et pourquoi. Lisez cette seconde partie avant d'installer : ces fonctions ont été
envisagées puis écartées, elles n'arriveront pas. Quand un sujet a été débattu publiquement, son
entrée renvoie au fil de discussion.

## À l'étude

- Une présentation vidéo du produit, pour ceux qui préfèrent regarder plutôt que lire.
- Lire depuis l'interface le relevé que votre banque vous fournit, sans passer par le serveur
  MCP. [Comment tout reste à jour](/fr/how-it-works/limits/#pas-encore) explique ce qui
  manque aujourd'hui.
- Une première version étiquetée.

## Écarté, et pourquoi

### Aucun accès bancaire détenu par Badlen

Badlen ne détiendra jamais d'agrément bancaire, ne livrera aucune clé à lui, et ne vous demandera
jamais le mot de passe de votre banque. Un compte courant se synchronise par une application que chaque
lecteur crée pour lui-même ([Depuis votre banque](/fr/getting-data-in/from-your-bank/)) ; un
connecteur tenu par les auteurs de Badlen, ou qui ferait passer tous les utilisateurs par une
seule société, est écarté.

<details>
<summary>Pourquoi une banque ne répond pas à un logiciel installé chez vous</summary>

Dans l'Union européenne, accéder aux comptes de paiement de quelqu'un est une activité
réglementée. Une banque ne répond qu'à une entité enregistrée, assurée et supervisée, et
vérifie cet enregistrement par la cryptographie à chaque appel. Derrière un programme que
mille personnes installent sur mille machines, il n'y a aucune entité de ce genre.

La synchronisation passe donc par un prestataire agréé, sous une application qui est la vôtre : vous vous
inscrivez, vous accordez l'accès chez votre banque, et la clé reste sur votre machine. Rien de
ce qui est à vous ne passe par les auteurs de Badlen.

[Comment Badlen se connecte à une banque](/fr/how-it-works/reading-a-bank/) détaille
l'argument, textes de loi et sources à l'appui.

</details>

### Aucune source derrière un contrat payant

Une source de cours n'est intégrée que si un auto-hébergeur peut y accéder sans rien signer.
Une clé facultative qui se contente de relever une limite de débit gratuite est acceptée.

<details>
<summary>Pourquoi une source payante priverait tous les autres d'une fonction</summary>

Un fournisseur derrière un contrat payant, ou qui n'ouvre l'accès à une application qu'après
avoir vérifié une société, ne peut pas être ajouté, quelles que soient ses qualités. La
fonction marcherait pour ceux qui paient et échouerait pour tous les autres.

</details>

### Aucun conseil en investissement

Conseils applique des règles aux chiffres que vous avez saisis et vous dit ce qu'il en
conclut. Il ne recommandera ni un produit, ni un achat, ni une vente, et aucun écran ne classera
jamais un placement au-dessus d'un autre.

<details>
<summary>Pourquoi ce n'est pas un conseiller, et où le produit le rappelle</summary>

Le produit n'est pas un conseiller réglementé, et il ne sait de vous que ce que vous y avez
saisi. Le cours le rappelle sous ses chapitres, et les simulateurs le répètent sur la
page où un taux de réussite pourrait le plus facilement passer pour une promesse.

</details>

### Aucune mesure dans l'application

Une instance installée ne contacte aucun serveur du projet et n'envoie de mesure nulle part.
Il n'y a pas de réglage de télémétrie, parce qu'il n'y a pas de télémétrie : le projet ne
compte pas les personnes qui s'en servent pour suivre leur propre patrimoine. Le site que
vous lisez, lui, est en ligne et mesure ses visites ; la [page de confidentialité](https://badlen.fr/fr/privacy/)
explique ce qu'une visite y laisse.

### Aucun Badlen hébergé officiel

Il n'existe pas de Badlen public où s'inscrire. La [démo](/fr/start-here/demo/)
tourne dans votre navigateur et ne garde rien. Le mainteneur ne propose rien d'officiel :
méfiez-vous de tout ce qui se présente comme un Badlen hébergé officiel. Cette page le dira si
cela change.

## Faire une autre demande

La page [Obtenir de l'aide](/fr/help/getting-help/) indique à qui s'adresser selon votre
demande. S'il vous manque une fonction, ouvrez un ticket avec le modèle de demande de
fonctionnalité : il vous demande à quoi elle vous servirait. Si vous ne savez pas encore le
formuler ainsi, lancez plutôt une Discussion. Quand une discussion débouche sur une décision,
celle-ci est ajoutée ici, avec un lien vers le fil.

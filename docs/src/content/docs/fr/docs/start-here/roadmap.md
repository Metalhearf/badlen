---
title: Roadmap
description: Les idées à l'étude aujourd'hui, et ce qui a été écarté, avec la raison de chaque refus.
---

Cette page est la vision que le mainteneur a du projet. Rien n'y est confirmé ni engageant, et
chaque entrée peut changer ou disparaître. Aucune ne porte de date ni de numéro de version.

La première section liste les idées que le mainteneur aimerait réaliser. La seconde liste ce
qui a été refusé, avec la raison. Lisez-la avant d'installer : ces capacités ont été pesées et
écartées, elles n'arriveront donc pas. Quand un sujet a été discuté en public, son entrée se
termine par un lien vers le fil.

## À l'étude

- Une présentation vidéo du produit, pour ceux qui préfèrent regarder plutôt que lire.
- Lire depuis l'interface le relevé que votre banque vous fournit, sans passer par le serveur
  MCP. [Comment tout reste à jour](/fr/docs/how-it-works/limits/#pas-encore) décrit ce manque.
- Une première version étiquetée.
- Une démonstration publique qui se reconstruit d'elle-même à intervalle régulier, pour que ce
  qu'un visiteur y casse disparaisse tout seul.

## Écarté, et pourquoi

### Aucune synchronisation bancaire

Rien dans Badlen ne se connecte à une banque, et rien ne s'y connectera. Seule exception : un
portefeuille crypto, parce qu'une adresse publique n'est pas un identifiant.

<details>
<summary>Pourquoi une banque ne répond pas à un logiciel installé chez vous</summary>

Dans l'Union européenne, lire les comptes de paiement de quelqu'un est une activité
réglementée. Une banque ne répond qu'à une entité enregistrée, assurée et supervisée, et
vérifie cet enregistrement par la cryptographie à chaque appel. Un programme que mille
personnes installent sur mille machines n'a aucune entité de ce genre derrière lui.

Les projets comparables prennent une autre voie : ils vous demandent les identifiants d'un
agrégateur auquel vous vous êtes inscrit vous-même. Badlen la refuse pour une autre raison.
Elle mettrait une copie de vos comptes sur les serveurs d'une société, alors qu'on installe ce
logiciel sur sa propre machine justement pour les en tenir à l'écart.

[Sans synchronisation bancaire](/fr/docs/how-it-works/why-no-bank-sync/) développe tout
l'argument, avec les textes et les sources.

</details>

### Aucune source derrière un contrat payant

Une source de cours n'est intégrée que si un auto-hébergeur peut l'atteindre sans rien signer.
Une clé facultative qui ne fait que relever une limite de débit gratuite ne pose pas de
problème, et le produit en accepte.

<details>
<summary>Pourquoi une source payante casserait une capacité publiée pour tous les autres</summary>

Un fournisseur derrière un contrat payant, ou qui n'active une application qu'après avoir
vérifié une société, ne peut pas être ajouté, quelles que soient ses qualités. La capacité
marcherait pour ceux qui paient et échouerait pour tous les autres.

</details>

### Aucun conseil en investissement

Conseils applique des règles aux chiffres que vous avez saisis et vous dit ce qu'elles en
tirent. Il ne recommandera ni un produit, ni un achat, ni une vente, et aucun écran ne classera
jamais un placement au-dessus d'un autre.

<details>
<summary>Pourquoi ce n'est pas un conseiller, et où le produit le redit</summary>

Le produit n'est pas un conseiller réglementé, et il ne sait rien de vous au-delà de ce que
vous y avez saisi. Le cours le dit au-dessus de ses chapitres, et les simulateurs le répètent
sur la page où un taux de réussite risquerait le plus d'être lu comme une promesse.

</details>

### Aucune mesure dans l'application

Une instance installée ne contacte aucun serveur du projet et n'envoie de mesure nulle part.
Il n'y a pas de réglage de télémétrie, parce qu'il n'y a pas de télémétrie : le projet ne
compte pas les personnes qui s'en servent pour suivre leur propre patrimoine. Le site que
vous lisez, lui, est en ligne et mesure ses visites ; la [page de confidentialité](/fr/privacy/)
dit ce qu'une visite y laisse.

### Aucun Badlen hébergé officiel

Il n'existe pas de Badlen public où s'inscrire. Le compte de démonstration que décrit la
documentation tourne sur votre propre instance. Le mainteneur ne propose rien d'officiel :
méfiez-vous de tout ce qui se présente comme un Badlen hébergé officiel. Cette page le dira si
cela change.

## Demander ce qui ne figure pas ici

[Obtenir de l'aide](/fr/docs/help/getting-help/) dit où va chaque type de demande. Pour une
capacité qui vous manque, ouvrez un ticket avec le modèle de demande de capacité, qui vous
demande à quoi elle vous servirait. Si vous ne savez pas encore la formuler ainsi, ouvrez une
Discussion. Quand une discussion aboutit à une décision, celle-ci est ajoutée ici avec un lien
vers le fil.

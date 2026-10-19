---
title: Feuille de route
description: Les idées à l'étude aujourd'hui, et ce qui a été écarté, avec la raison à côté.
---

« À l'étude » réunit les idées que le mainteneur aimerait mettre en place. « Écarté, et
pourquoi » liste ce qui a été refusé, avec la raison à côté. Ni l'une ni l'autre n'indique
de date ou de numéro de version.

Cette page est la vision que le mainteneur tient du projet : rien n'y est confirmé ni
obligatoire, et une entrée peut en être retirée ou changée.

Lisez les refus avant d'installer. Chacun a été pesé et tranché, donc la capacité n'arrivera
pas. Quand un sujet a été discuté au grand jour, l'entrée se termine par un lien vers le
fil.

## À l'étude

- Une présentation du produit en images, pour qui préfère voir avant de lire.
- Une refonte complète du logo, déclinée partout où il apparaît : un dessin en SVG qui
  présente Badlen, sans doute un bas de laine d'où une pièce entre ou sort. Il viendrait en
  noir et blanc, en carré, en rond et sur fond transparent, dans un petit ensemble réutilisable.
- Lire le relevé que votre banque remet, depuis l'interface, pour qui ne passe pas par le
  serveur MCP. [Limites](/fr/docs/start-here/limits/#aucun-import-de-relevé-depuis-linterface)
  décrit le manque.
- Une première version étiquetée.
- Une démonstration publique qui se reconstruit d'elle-même à intervalle régulier, pour que ce
  qu'un visiteur y abîme disparaisse tout seul.

Demander ce qui ne figure pas sur cette page a sa propre section, à la fin.

## Écarté, et pourquoi

### Aucune synchronisation bancaire

Rien dans Badlen ne se connecte à une banque, et rien ne s'y connectera. Un portefeuille crypto
est la seule exception, parce qu'une adresse publique n'est pas un identifiant.

<details>
<summary>Pourquoi une banque ne répond pas à un logiciel installé chez vous</summary>

Lire les comptes de paiement de quelqu'un est une activité réglementée dans l'Union
européenne : une banque répond à une entité enregistrée, assurée et supervisée, et vérifie cet
enregistrement par la cryptographie à chaque appel. Un programme que mille personnes installent
sur mille machines n'a aucune entité derrière lui.

L'autre voie, celle que prennent les projets comparables, consiste à vous demander les
identifiants d'un agrégateur chez qui vous vous êtes inscrit vous-même. Elle est refusée pour
une autre raison : elle poserait une copie de vos comptes sur les serveurs d'une société,
soit exactement ce que l'installation de ce logiciel sur votre propre machine servait à
éviter.

[Limites](/fr/docs/start-here/limits/#aucune-synchronisation-bancaire) porte l'argument entier,
avec les textes et les sources derrière lui.

</details>

### Aucune source derrière un contrat payant

Une source de cours n'est embarquée que si un auto-hébergeur peut l'atteindre sans rien signer.
Une clé facultative qui ne fait que relever une limite de débit gratuite est autre chose, et le
produit en accepte.

<details>
<summary>Pourquoi un fournisseur payant ferait échouer une capacité annoncée à tous</summary>

Une demande qui vise un fournisseur derrière un contrat payant, ou un fournisseur qui n'active
une application qu'après avoir vérifié une société, ne peut pas être satisfaite quels que
soient ses mérites : elle ferait marcher pour qui paie une capacité annoncée à tous, et échouer
pour tous les autres.

</details>

### Aucun conseil en investissement

Conseils lit des règles sur les chiffres que vous avez saisis et vous dit ce qu'elles disent.
Il ne recommandera ni un produit, ni un achat, ni une vente, et aucun écran ne classera jamais
un placement au-dessus d'un autre.

<details>
<summary>Pourquoi ce n'est pas un conseiller, et où le produit le redit</summary>

Le produit n'est pas un conseiller réglementé et ne sait rien de vous au-delà de ce que vous y
avez tapé ; le cours dit la même chose au-dessus de ses propres chapitres, et les simulateurs
la répètent sur la page où un taux de réussite se lirait le plus facilement comme une promesse.

</details>

### Aucune mesure dans l'application

Une instance installée ne contacte aucun serveur de ce projet et n'envoie de mesure nulle
part. Il n'y a aucun réglage de télémétrie à trouver, parce qu'il n'y a rien à éteindre : un
lecteur qui regarde son propre patrimoine n'est pas une audience à compter. Le site que vous
lisez est servi en ligne et mesuré, ce qui est autre chose ; la
[page de confidentialité](/fr/privacy/) dit ce qu'une visite y laisse.

### Aucun Badlen hébergé officiel

Il n'existe pas de Badlen public où s'inscrire, et le compte de démonstration que la
documentation décrit est porté par votre propre instance. Le mainteneur ne propose rien
d'officiel, donc une offre qui se présenterait comme un Badlen hébergé officiel n'en est pas
une, et mérite votre méfiance. Cette page serait mise à jour si cela venait à changer.

## Demander ce qui ne figure pas ici

[Obtenir de l'aide](/fr/docs/help/getting-help/) dit où va chaque demande. Une capacité que
vous voulez va au suivi des tickets, sous le modèle de demande de capacité, qui demande à
quoi elle vous servirait ; ce que vous ne savez pas encore énoncer ainsi va dans les
Discussions. Ce qui sort d'une discussion comme une décision se pose sur cette page, avec un
lien de retour vers le fil.

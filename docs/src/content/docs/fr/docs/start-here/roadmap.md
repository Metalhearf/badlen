---
title: Feuille de route
description: Ce qui a été écarté et pourquoi, la différence entre un refus et un manque qui n'est simplement pas encore comblé, et pourquoi rien ne figure à l'étude aujourd'hui.
---

Deux listes. La première porte ce que le mainteneur a l'intention de construire, et elle est
vide aujourd'hui ; la seconde porte ce qui a été écarté, avec la raison à côté. Aucune des
deux ne porte de date ni de numéro de version, et la première n'est pas un engagement : elle
dit ce que quelqu'un a l'intention de faire, ce qui n'est pas la même chose que ce que
quelqu'un a promis.

La seconde est la plus ferme des deux, et c'est celle qui vaut d'être lue avant d'installer.
Un refus qui y figure est une décision et non un oubli, et dans tous les cas il est là pour
que personne ne bâtisse un plan sur une capacité qui n'arrivera jamais.

Quand un sujet a été discuté au grand jour, l'entrée se termine par un lien vers le fil, pour
que l'argument se lise au lieu d'être résumé.

## À l'étude

Cette section portera ce que le mainteneur a l'intention de construire. Elle est vide
aujourd'hui, et c'est là son information : rien n'est décidé pour la suite, donc il n'y a
rien ici à lire comme un plan.

Une entrée s'y posera quand une intention sera prise, pas avant. Demander ce qui ne figure
pas sur cette page a sa propre section, à la fin.

## Écarté, et pourquoi

### Aucune synchronisation bancaire

Rien dans Badlen ne se connecte à une banque, et rien ne s'y connectera. Lire les comptes de
paiement de quelqu'un est une activité réglementée dans l'Union européenne, et la serrure
est une identité plutôt qu'un prix : une banque répond à une entité enregistrée, assurée et
supervisée, et vérifie cet enregistrement par la cryptographie à chaque appel. Un programme
que mille personnes installent sur mille machines n'a aucune entité derrière lui.

L'autre voie, celle que prennent les projets comparables, consiste à vous demander les
identifiants d'un agrégateur chez qui vous vous êtes inscrit vous-même. Elle est refusée pour
une autre raison : elle poserait une copie de vos comptes sur les serveurs d'une société,
soit exactement ce que l'installation de ce logiciel sur votre propre machine servait à
éviter.

[Limites](/fr/docs/start-here/limits/#aucune-synchronisation-bancaire) porte l'argument
entier, avec les textes et les sources derrière lui. Un portefeuille crypto est la seule
exception, et uniquement parce qu'une adresse publique n'est pas un identifiant.

### Aucune source derrière un contrat payant

Une source de cours n'est embarquée que si un auto-hébergeur peut l'atteindre sans rien
signer. Un fournisseur derrière un contrat payant, ou qui n'active une application qu'après
avoir vérifié une société, est une demande qui ne peut pas être prise quels que soient ses
mérites : elle ferait marcher pour qui paie une capacité annoncée à tous, et échouer pour
tous les autres. Une clé facultative qui ne fait que relever une limite de débit gratuite est
autre chose, et le produit en accepte.

### Aucun conseil en investissement

Conseils lit des règles sur les chiffres que vous avez saisis et vous dit ce qu'elles
disent. Il ne recommandera ni un produit, ni un achat, ni une vente, et aucun écran ne
classera jamais un placement au-dessus d'un autre. Le produit n'est pas un conseiller
réglementé et ne sait rien de vous au-delà de ce que vous y avez tapé ; le cours dit la même
chose au-dessus de ses propres chapitres, et les simulateurs la répètent sur la page où un
taux de réussite se lirait le plus facilement comme une promesse.

### Aucune mesure dans l'application

Une instance installée ne contacte aucun serveur de ce projet et n'envoie de mesure nulle
part. Il n'y a aucun réglage de télémétrie à trouver, parce qu'il n'y a rien à éteindre : un
lecteur qui regarde son propre patrimoine n'est pas une audience à compter. Le site de
documentation, lui, est mesuré, ce qui est autre chose sur une autre machine, et la
[page de confidentialité](/fr/privacy/) dit exactement ce qu'une visite y laisse.

### Aucune instance hébergée

Il n'existe pas de Badlen public où s'inscrire, et le compte de démonstration que la
documentation décrit est porté par votre propre instance. Une instance hébergée voudrait dire
tenir les chiffres d'autrui sur une machine du projet, ce qui contredit la seule promesse que
le produit fait sur l'endroit où vivent ses données.

## Pas refusé, seulement pas construit

Les deux listes ci-dessus ne couvrent pas tout, et l'écart entre elles compte. Une capacité
absente aujourd'hui n'est pas refusée par cette absence :
[Limites](/fr/docs/start-here/limits/) trie ce que Badlen ne fait pas entre les limites de
structure dont il ne sortira pas et les manques qui ne sont simplement pas construits, et
c'est la page à lire avant de conclure que quelque chose est hors de portée.

## Demander ce qui ne figure pas ici

[Obtenir de l'aide](/fr/docs/help/getting-help/) nomme les deux portes. Une capacité que vous
voulez va au suivi des tickets, sous le modèle de demande de capacité, qui réclame le besoin
plutôt que la mise en œuvre ; ce que vous ne savez pas encore énoncer ainsi va dans les
Discussions. Ce qui sort d'une discussion comme une décision se pose sur cette page, avec un
lien de retour vers le fil.

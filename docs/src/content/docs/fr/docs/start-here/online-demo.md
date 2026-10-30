---
title: Essayer en ligne
description: "demo.badlen.fr : toute l'application dans votre navigateur, sur des données d'exemple. Ce qu'on peut y faire, et pourquoi rien de ce que vous saisissez ne quitte la page."
---

[demo.badlen.fr](https://demo.badlen.fr), c'est Badlen lui-même, avec le patrimoine d'un foyer
d'exemple : seize ans d'historique, une douzaine de comptes, dix-huit mois d'opérations, un
budget et des objectifs. Rien à installer, aucun compte à créer : la page s'ouvre sur la
synthèse, dans la langue de votre navigateur.

## Vos données restent dans votre navigateur

Toute l'application tourne dans la page, y compris la partie qu'une instance installée fait
tourner sur son serveur, et sa base de données avec. Les données d'exemple sont générées à
l'ouverture de la page, datées du jour. Ce que vous lisez et ce que vous saisissez reste dans
cet onglet : la page n'envoie rien nulle part, pas même une demande de cours.

Une seule chose sort : le compte des visites. La démo charge le compteur Umami du projet, qui
reçoit l'adresse de la page, la langue et la taille de l'écran, sans cookie et sans aucun chiffre
du patrimoine. Rien n'est revendu ni partagé, et les comptes ne sont conservés que pour une durée
limitée. Le lien **Ne pas compter mes visites**, sous **Démo** au milieu de la barre du haut, l'arrête, tout comme le
réglage « Ne pas me suivre » de votre navigateur.

La première visite télécharge environ 8 Mo, puis la préparation de la démo prend quelques
secondes ; un anneau montre où elle en est.

## Tout ce qui ne touche que le patrimoine

Toute modification qui reste dans le patrimoine fonctionne, avec les mêmes règles qu'une
instance installée :

- ajouter, modifier et supprimer des opérations, des comptes, des lignes et des biens ;
- fixer des objectifs et un budget, et en voir l'effet sur chaque écran ;
- renommer, ajouter et réorganiser les catégories, et recatégoriser les opérations ;
- renseigner votre situation dans **Réglages**, que lisent les projections et les conseils ;
- suivre le parcours et le cours ;
- exporter le patrimoine dans un fichier JSON.

Passer d'un écran à l'autre garde vos modifications. **Recharger la page les efface**, et la
démo repart des données d'exemple. La mention **Démo**, au milieu de la barre du haut, le
rappelle ; un clic dessus affiche la phrase entière.

## Verrouillé, comme sur tout compte de démonstration

Ce qui n'a pas de sens sans serveur, ou vous laisserait croire que ça a marché :

- le mot de passe, la double authentification, les sessions, l'identifiant et l'adresse
  e-mail, et la suppression du compte ;
- les clés d'API et les clés des fournisseurs de données ;
- la transmission : la lettre, sa version imprimable et le relais vers un proche ;
- la restauration d'une sauvegarde et l'export scellé par une phrase de passe ;
- l'actualisation des cours, et la reconstruction de l'historique à partir d'eux ;
- l'administration.

Dans les réglages, ces cartes restent visibles sous un voile, avec la mention _Verrouillé pour
le compte de démonstration_ posée dessus. **Voir quand même** retire le voile pour les lire,
sans rien déverrouiller ; il revient à votre prochain passage sur la page.

## À ne pas confondre avec le compte de démonstration

[Le compte de démonstration](/fr/docs/administration/try-the-demo/) est autre chose : un
compte qu'un administrateur active sur sa propre instance, partagé par tous ceux qui arrivent
sur son écran de connexion, et en lecture seule pour cette raison.

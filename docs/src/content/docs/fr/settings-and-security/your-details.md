---
title: Vos informations
description: Le nom d'utilisateur et l'adresse e-mail qui servent à vous connecter, et le questionnaire facultatif qui affine le matelas de sécurité et le ratio d'endettement.
sidebar:
  order: 1
---

**Réglages** s'ouvre sur deux cartes qui vous concernent. La première présente le compte
lui-même ; la seconde, un questionnaire dont se sert le reste de l'application.

## Compte Badlen

Votre **nom d'utilisateur** et votre **email**, modifiables directement et enregistrés
ensemble. Le nom d'utilisateur vous sert à vous connecter, et c'est aussi lui qu'il faut
retaper pour supprimer le compte : si vous le changez, les deux changent.

Ni l'un ni l'autre ne peut être déjà pris sur l'instance. Si un autre compte utilise déjà
ce nom ou cette adresse, la modification est refusée et rien n'est enregistré.

Au-dessus, la carte montre la pastille ronde qui vous représente à droite de la barre du
haut. Elle porte d'abord votre initiale ; vous pouvez la remplacer par l'une de 24 icônes,
et choisir l'une des sept couleurs du thème : ses quatre couleurs d'accent, qui dessinent
l'icône, ou trois couleurs de ses graphiques, qui teintent la pastille derrière elle. La
pastille change à mesure que vous choisissez, et ce choix s'enregistre avec le reste de la
carte, part dans vos exports et revient avec une restauration.

C'est à l'adresse email que part le lien de réinitialisation du mot de passe : en changer
demande donc les mêmes preuves que le mot de passe. Dès que l'adresse diffère, la carte demande votre
**mot de passe actuel**, et un code de votre application d'authentification si la double
authentification est active. La nouvelle adresse reçoit ensuite un lien, valable une heure,
et le compte garde l'ancienne tant que ce lien n'est pas ouvert ; en attendant, la carte
indique que le changement attend sa confirmation, à côté d'un bouton **Annuler ce
changement**. Sur une instance sans serveur de messagerie, le lien est écrit dans le journal
du serveur, où la personne qui administre le serveur peut le lire, comme un lien de
réinitialisation.

Un changement encore en attente prend fin aussi quand le mot de passe change, quand il est
réinitialisé, quand vous déconnectez un appareil ou tous les autres, quand vous activez la double
authentification et quand vous tirez de nouveaux codes de récupération : celui qui l'a demandé
avec votre mot de passe le perd en même temps que sa session. Une fois la nouvelle adresse confirmée,
l'ancienne reçoit un message qui le dit.

C'est aussi l'adresse où vous écrit le [relais](/fr/settings-and-security/hand-over/), si vous en mettez un en place, et celle qui vous signale une série de [codes de double authentification erronés](/fr/settings-and-security/security/#double-authentification). Badlen n'y envoie rien d'autre.

## Ma situation

Neuf champs facultatifs, dont Badlen n'a besoin d'aucun pour fonctionner :

- Prénom et nom ; le prénom, s'il est renseigné, remplace le nom d'utilisateur en haut à
  droite de la barre
- Date de naissance, affichée ensuite sous forme d'âge
- Situation professionnelle, au choix : CDI, CDD, Intérim, Indépendant, Sans emploi,
  Retraité et Autre
- Salaire net mensuel
- Dépenses mensuelles incompressibles, hors remboursements de crédits
- Taux de prélèvement à la source, en pourcentage
- Personnes à charge
- Âge de départ à la retraite, qui fixe la date de votre retraite sur
  [Parcours](/fr/planning/journey/) ; si vous le laissez vide, la page prend l'âge
  légal de votre génération quand Badlen le connaît

Ces informations sont enregistrées sur votre compte et non dans le navigateur : vous les
retrouvez sur tous vos appareils. Rien de ce qu'elles contiennent ne quitte votre
instance.

## Les chiffres qu'il alimente

Le pied de la carte nomme les deux chiffres que ces champs affinent, chacun avec un lien vers son
écran :

- Le **matelas de sécurité** : le nombre de mois que son formulaire propose augmente avec votre
  situation professionnelle, vos personnes à charge, votre âge et la présence d'une résidence principale
  parmi vos biens, et le coût d'un mois part de vos charges fixes augmentées de vos mensualités de
  prêt. Il apparaît sur la Synthèse et sur Objectifs ; la page [Votre matelas de
  sécurité](/fr/first-steps/your-safety-net/) explique comment le renseigner.
- Le **ratio d'endettement** : vos mensualités de prêt rapportées à votre salaire, une tuile de la
  Synthèse dès qu'un prêt comporte un échéancier.

Votre date de naissance et votre âge de départ à la retraite situent aussi votre vie sur
[Parcours](/fr/planning/journey/). La tuile du profil de risque de la Synthèse ne lit rien ici,
seulement le poids de chaque classe d'actifs dans votre patrimoine, et la page Conseils non plus.

Si un champ reste vide, le chiffre qui en dépend n'est pas affiché, plutôt que d'être
deviné.

## Enregistrer

Pendant que vous tapez, la carte garde un brouillon et affiche **Modifications non
enregistrées** jusqu'à ce que vous appuyiez sur Enregistrer. Si vous quittez la page
sans avoir enregistré, le navigateur vous demande d'abord de confirmer.

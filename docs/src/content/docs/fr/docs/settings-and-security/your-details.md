---
title: Vos informations
description: Le nom d'utilisateur et l'email avec lesquels le compte se connecte, et le questionnaire facultatif qui personnalise le profil de risque, le matelas de sécurité et la page Conseils.
sidebar:
  order: 1
---

**Réglages** s'ouvre sur deux cartes qui parlent de qui vous êtes. La première est le
compte lui-même ; la seconde est un questionnaire que lit le reste de l'application.

## Compte Badlen

Votre **nom d'utilisateur** et votre **email**, chacun modifiable sur place, enregistrés
ensemble. Le nom d'utilisateur est ce que vous tapez pour vous connecter, et c'est aussi ce
que la suppression du compte vous demande de retaper : le renommer change les deux.

L'un comme l'autre doit être libre sur l'instance. Prendre un nom ou une adresse qu'un
autre compte détient déjà est refusé, et rien n'est enregistré.

Ni l'un ni l'autre ne sert à vous contacter. Un Badlen auto-hébergé n'envoie aucun
courriel ; une réinitialisation de mot de passe écrit son lien dans le journal du serveur,
où la personne qui a accès au serveur peut le lire.

## Ma situation

Neuf champs facultatifs, dont aucun n'est nécessaire à Badlen pour fonctionner :

- Prénom et nom
- Date de naissance, qui vous est réaffichée sous forme d'âge
- Situation professionnelle, parmi CDI, CDD, Intérim, Indépendant, Sans emploi, Retraité
  et Autre
- Salaire net mensuel
- Dépenses mensuelles incompressibles, hors remboursements de crédits
- Taux de prélèvement à la source, en pourcentage
- Personnes à charge
- Âge de départ à la retraite, qui date votre départ sur
  [Parcours](/fr/docs/planning/journey/) ; laissé vide, la page retient l'âge légal de votre génération quand Badlen le connaît

Ils sont enregistrés sur votre compte et non dans le navigateur, de sorte qu'ils vous
suivent d'un appareil à l'autre. Rien de ce qu'ils contiennent ne sort de votre instance.

## Profil de risque, matelas de sécurité et Conseils

Trois endroits, et ce sont eux qui font que le questionnaire vaut d'être rempli :

- Le **profil de risque** sur la même page, qui note votre exposition de 0 à 100 et ne lit
  rien d'autre que le poids de chaque classe d'actifs dans votre patrimoine. Le
  questionnaire ne déplace pas ce score, il l'encadre.
- Le **matelas de sécurité**, dont la cible conseillée monte avec les personnes à charge,
  le fait d'être propriétaire et l'âge. [Votre matelas de
  sécurité](/fr/docs/first-steps/your-safety-net/) est la page qui parle de le renseigner.
- La page **Conseils**, qui lit votre situation pour décider quelles règles s'appliquent à
  vous.

Un champ laissé vide veut dire que le chiffre qui en dépend n'est pas affiché plutôt que
deviné.

## L'enregistrement

La carte garde un brouillon au fil de la frappe et affiche **Modifications non
enregistrées** jusqu'à ce que vous appuyiez sur Enregistrer. Quitter la page avec un
brouillon encore ouvert demande d'abord confirmation au navigateur.

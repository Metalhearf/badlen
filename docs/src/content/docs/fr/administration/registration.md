---
title: Inscriptions ouvertes
description: L'interrupteur qui permet ou non à un visiteur de créer un compte sur votre instance, où ce réglage est enregistré, et pourquoi l'onglet qui le contient peut être absent.
---

**Réglages → Administration → Inscriptions ouvertes.** Tant que l'interrupteur est activé,
tout visiteur qui atteint l'instance peut y créer son propre compte. Désactivez-le une fois
que chacun de ceux qui doivent en avoir un l'a créé : pour une instance familiale, après la
deuxième ou la troisième inscription.

Le changement s'applique immédiatement. Une instance fermée répond `403 Les inscriptions
sont désactivées` à toute tentative d'inscription, et l'écran de connexion ne propose plus
le lien ; les sessions déjà ouvertes ne sont pas affectées.

## Valeur par défaut dans `.env`, valeur forcée dans la base

:::caution
Une fois l'interrupteur basculé à l'écran, `.env` ne compte plus : y fermer les inscriptions
puis redémarrer ne change rien. Fermez-les depuis l'écran, ou vérifiez-y le réglage après
avoir modifié le fichier.
:::

`REGISTRATION_ENABLED`, dans `.env`, n'est que la **valeur par défaut**, lue tant que
personne n'a touché à l'interrupteur. Le premier basculement enregistre le choix dans la
base sous la clé `registration_enabled`, et c'est cette valeur qui l'emporte ensuite, à
travers les redémarrages, les reconstructions et les mises à jour.

## Pourquoi l'onglet peut être absent

L'onglet Administration ne s'affiche que pour un compte qui a le rôle `admin`. Sans ce
rôle, un lecteur voit neuf onglets au lieu de dix et aucun de ces interrupteurs, et c'est
voulu.

L'adresse, elle, existe pour tout le monde, mais `/reglages/administration`, ouverte depuis
un compte qui n'est pas administrateur, renvoie vers l'onglet d'accueil plutôt que
d'afficher une page vide sans issue. Vu du navigateur, "je ne trouve pas le réglage" et "je
ne suis pas administrateur de cette instance" se ressemblent donc trait pour trait.

Le rôle revient à la personne qui a créé le premier compte de l'instance, comme
l'explique [Premier démarrage](/fr/install/first-start/).

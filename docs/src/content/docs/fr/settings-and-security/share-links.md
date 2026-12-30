---
title: Partager un lien en lecture seule
description: Un lien vers quelques graphiques de votre patrimoine pour quelqu'un sans compte, avec une date de fin, un code facultatif et un bouton pour le retirer.
sidebar:
  order: 8
---

**Réglages → Accès → Partager en lecture seule.** Un lien ouvre une page avec les graphiques que
vous avez choisis, pour quelqu'un qui n'a pas forcément de compte sur cette instance : un
comptable, un proche, une notaire. La page ne modifie rien et n'atteint rien d'autre.

## Créer un lien

Chaque lien a ses propres réglages :

- **Pour qui.** Une note pour vous seul, afin que la liste des liens se lise comme une liste de
  personnes. La personne qui ouvre le lien ne la voit jamais.
- **Quels graphiques.** Le patrimoine net et sa courbe sur un an, la répartition par classe
  d'actifs, et les dépenses par catégorie sur un an. Les deux premiers sont cochés, et un au
  moins doit le rester.
- **Proportions ou montants.** Les proportions sont le choix par défaut. La page ne contient
  alors aucun montant : la variation est un pourcentage, la courbe un indice qui part de 100,
  la répartition et les dépenses des parts en pourcent. Les montants ne quittent pas
  l'instance. Choisissez **Montants** pour ajouter les chiffres en euros.
- **Combien de temps.** 7, 30 ou 90 jours, 30 par défaut. La page nomme la date de fin.
- **Un code à 6 chiffres.** Activé par défaut. Donnez-le séparément du lien, dans un autre
  message. Cinq codes faux ferment le lien pour la journée.

Créer un lien demande votre mot de passe, parce qu'un lien survit à la session qui l'a créé. Aucun
code de double authentification n'est demandé. L'instance retrouve un lien par une empreinte de
son secret, et garde aussi le secret lui-même chiffré : la liste redonne donc l'adresse depuis
n'importe quel navigateur, y compris après une déconnexion.

## La liste

La carte liste vos liens actifs, chacun avec sa note, ses graphiques, son mode, sa date de fin,
le nombre d'ouvertures et la dernière, son code, **Copier**, **Ouvrir** (la page telle que la
personne la voit) et **Retirer**.

**Retirer** prend effet à la requête suivante : la page cesse de s'ouvrir tout de suite. Un lien
envoyé ne se modifie jamais, pour que la personne ne voie jamais plus que ce qu'elle a reçu.
Pour changer les graphiques, retirez le lien et créez-en un autre.

## La page vue de l'extérieur

L'adresse ressemble à `https://votre-instance/lien#…`. Le long secret est après le `#`, qu'un
navigateur n'envoie jamais à un serveur : il reste hors des journaux du serveur et du proxy, et
des aperçus de lien d'une messagerie. La page demande ses graphiques à l'instance avec le secret
dans le corps d'une seule requête, et dit de qui est le patrimoine et jusqu'à quand. Elle ne
demande aucune connexion et prie les moteurs de recherche de ne pas l'indexer. Un lien expiré,
un lien retiré et un lien inconnu reçoivent la même réponse : _Ce lien ne marche plus._

## L'accès à la page

Un lien ne s'ouvre que pour quelqu'un qui peut joindre l'instance. Sur un réseau domestique, cela
veut dire votre réseau ou votre VPN. Atteindre une personne à l'extérieur demande que l'instance
soit exposée à une adresse de votre choix ; voyez [Derrière un proxy](/fr/install/behind-a-proxy/)
avant d'envoyer un lien hors de votre réseau.

---
title: Gérer les utilisateurs
description: L'onglet d'administration liste chaque compte de l'instance, ce que chacun porte, qui l'administre, et les deux suppressions qu'il refuse.
---

**Réglages → Administration.** L'onglet n'est dessiné que pour un compte dont le rôle est `admin` ;
[Inscriptions ouvertes](/fr/docs/administration/registration/) dit d'où vient ce rôle et pourquoi
l'onglet peut n'être pas là du tout.

## Une ligne par compte

Une ligne par compte de l'instance, le plus ancien d'abord :

| Colonne            | Contenu                                                                            |
| ------------------ | ---------------------------------------------------------------------------------- |
| Utilisateur        | le nom d'utilisateur, le nom complet et l'email, avec `(vous)` sur votre ligne     |
| Rôle               | `Admin`, `Utilisateur`, ou `Démo` pour le compte de démonstration en lecture seule |
| Sécurité           | `2FA active` ou `2FA inactive`, en bouclier coché ou barré                         |
| Créé le            | le jour où le compte a été ouvert                                                  |
| Dernière connexion | la date de la session la plus récente, et combien de sessions sont encore vivantes |
| Clés API           | combien de ses clés n'ont pas été révoquées                                        |
| Comptes            | combien de comptes de patrimoine il possède                                        |
| Opérations         | combien d'opérations sur l'ensemble de ces comptes                                 |

Une session compte tant que son jeton de rafraîchissement n'est ni révoqué ni expiré, si bien que ce
chiffre est celui des sessions vivantes, et non celui de toutes les connexions passées. Un compte
qui ne s'est jamais connecté affiche `Jamais`.

## Nommer un administrateur

Sous le rôle de chaque autre compte réel se trouve un geste : **Nommer admin** sur un utilisateur
ordinaire, **Retirer admin** sur un administrateur. Chacun demande confirmation et nomme le nom
d'utilisateur. Un administrateur peut tout ce que vous pouvez sur cet onglet, y compris vous retirer
le rôle.

Trois changements sont refusés :

- **Votre propre rôle.** `Vous ne pouvez pas changer votre propre rôle.` Demandez-le à un autre
  administrateur.
- **Le dernier administrateur.** `Le dernier administrateur ne peut pas redevenir simple utilisateur.`
  Compté comme pour la suppression ci-dessous, sans le compte de démonstration.
- **Le compte de démonstration.** `Le compte de démonstration ne change pas de rôle.`

C'est la sortie d'un administrateur qui veut partir : nommez quelqu'un d'autre, puis supprimez
votre propre compte depuis Réglages → Données.

## Supprimer un compte

La corbeille au bout d'une ligne demande confirmation, nomme le nom d'utilisateur, et supprime ce
compte avec tout ce qu'il possède. Il n'y a pas de retour en arrière, et rien n'est exporté au
passage : si les données comptent, prenez un export depuis la session de ce lecteur-là d'abord.

Deux suppressions sont refusées net :

- **La vôtre.** `Vous ne pouvez pas supprimer votre propre compte ici.` Réglages → Données porte
  celle qui supprime le vôtre, et elle demande votre mot de passe.
- **Le dernier administrateur.** `Impossible de supprimer le dernier administrateur.` Le décompte
  ignore le compte de démonstration, qui est en lecture seule et n'administre rien, si bien qu'un
  badge d'admin sur lui ne tient jamais lieu d'un vrai.

## La promotion automatique au démarrage

À chaque démarrage l'application compte les
administrateurs réels, hors démonstration, et quand il n'y en a aucun elle promeut le plus ancien
compte de l'instance et le dit dans `docker compose logs app` :

```
Promoted "<username>" to admin (no admin existed)
```

C'est ainsi qu'une installation à un seul lecteur plus ancienne que cet écran finit par en avoir un.
Le contrôle est sauté plutôt que fatal quand la base n'est pas encore démarrée, et il recommence au
démarrage suivant.

## Les routes qui sont derrière

| Route                           | Ce qu'elle fait                                         |
| ------------------------------- | ------------------------------------------------------- |
| `GET /api/admin/users`          | le tableau ci-dessus                                    |
| `PUT /api/admin/users/:id/role` | `{ "role": "admin" }` ou `"user"`, avec les trois refus |
| `DELETE /api/admin/users/:id`   | une suppression, avec les deux refus                    |
| `GET /api/admin/settings`       | les deux interrupteurs de cet onglet                    |
| `PUT /api/admin/settings`       | bascule celui des deux qui a été envoyé                 |

Toutes les cinq répondent `403 Réservé à l'administrateur` à quiconque d'autre, quoi que porte la
session.

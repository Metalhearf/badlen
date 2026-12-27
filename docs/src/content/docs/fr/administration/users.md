---
title: Gérer les utilisateurs
description: L'onglet d'administration liste tous les comptes de l'instance, ce que chacun contient, qui les administre, et les deux suppressions qu'il refuse.
---

**Réglages → Administration**, carte **Utilisateurs**. L'onglet ne s'affiche que pour un compte
qui a le rôle `admin` ; [Inscriptions ouvertes](/fr/administration/registration/) explique d'où
vient ce rôle et pourquoi l'onglet peut être absent. Le même onglet porte l'interrupteur des
inscriptions, celui de la connexion bancaire, le [serveur de
messagerie](/fr/install/configuration/#le-serveur-de-messagerie) et [Cours et
sources](/fr/administration/prices-and-sources/).

## Une ligne par compte

Du plus ancien au plus récent :

| Colonne            | Contenu                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------- |
| Utilisateur        | le nom d'utilisateur, le nom complet et l'adresse e-mail, avec `(vous)` sur votre ligne |
| Rôle               | `Admin` ou `Utilisateur`                                                                |
| Sécurité           | `2FA active` ou `2FA inactive`, avec un bouclier coché ou barré                         |
| Créé le            | la date d'ouverture du compte                                                           |
| Dernière connexion | la date de la session la plus récente, et le nombre de sessions encore ouvertes         |
| Clés API           | le nombre de ses clés qui n'ont pas été révoquées                                       |
| Comptes            | le nombre de comptes de patrimoine qu'il possède                                        |
| Opérations         | le nombre d'opérations sur l'ensemble de ces comptes                                    |

Le nombre de sessions compte celles qui sont encore ouvertes, pas toutes les connexions
passées : une session compte tant que son jeton de rafraîchissement n'est ni révoqué ni
expiré. Un compte qui ne s'est jamais connecté affiche `Jamais`.

Rien dans cet onglet ne désactive le second facteur d'un autre compte. Un lecteur bloqué par
un téléphone perdu rentre avec un code de récupération ou, à défaut, grâce à la commande en
base que [Téléphone perdu](/fr/settings-and-security/security/) donne à qui gère le serveur.

## Nommer un administrateur

Sous le rôle de chacun des autres comptes, une seule action : **Nommer administrateur** pour
un utilisateur ordinaire, **Retirer le rôle** pour un administrateur. Chacune demande une
confirmation qui rappelle le nom d'utilisateur, avec votre mot de passe et, si vous avez activé
la double authentification, votre code. Un administrateur peut faire tout ce que vous
faites dans cet onglet, y compris vous retirer le rôle.

Deux changements sont refusés :

- **Votre propre rôle.** `Vous ne pouvez pas changer votre propre rôle.` Demandez à un
  autre administrateur de le faire.
- **Le dernier administrateur.** `Le dernier administrateur ne peut pas redevenir simple utilisateur.`

Pour partir quand vous êtes administrateur, nommez d'abord quelqu'un d'autre, puis supprimez
votre propre compte depuis Réglages → Données.

## Supprimer un compte

La corbeille, au bout de la ligne, demande une confirmation qui rappelle le nom
d'utilisateur, avec votre mot de passe et, si vous avez activé la double authentification, votre
code, puis supprime le compte avec tout ce qu'il contient. C'est irréversible, et
rien n'est exporté au passage : si les données comptent, faites d'abord un export depuis la
session de ce lecteur.

Deux suppressions sont refusées d'emblée :

- **La vôtre.** `Vous ne pouvez pas supprimer votre propre compte ici.` Supprimez-le depuis
  Réglages → Données, qui demande votre mot de passe.
- **Le dernier administrateur.** `Impossible de supprimer le dernier administrateur.`

## La promotion automatique au démarrage

À chaque démarrage, l'application compte les administrateurs. S'il n'y en a aucun, elle
promeut le plus ancien compte de l'instance et l'indique dans `docker compose logs app` :

```
Promoted "<username>" to admin (no admin existed)
```

C'est ainsi qu'une installation à un seul lecteur, antérieure à cet écran, obtient un
administrateur. Si la base ne répond pas encore, la vérification est sautée sans bloquer le
démarrage, et recommence au démarrage suivant.

## Les routes correspondantes

| Route                            | Ce qu'elle fait                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| `GET /api/admin/users`           | le tableau ci-dessus                                                                               |
| `PUT /api/admin/users/:id/role`  | `{ "role": "admin" }` ou `"user"`, avec les refus ci-dessus                                        |
| `DELETE /api/admin/users/:id`    | une suppression, avec les deux refus                                                               |
| `GET /api/admin/settings`        | les interrupteurs des inscriptions et de la connexion bancaire, et l'état du serveur de messagerie |
| `PUT /api/admin/settings`        | bascule l'interrupteur envoyé                                                                      |
| `PUT /api/admin/smtp`            | enregistre le serveur de messagerie ; refusé tant que `SMTP_HOST` est renseignée                   |
| `DELETE /api/admin/smtp`         | oublie le serveur enregistré ; refusé tant que `SMTP_HOST` est renseignée                          |
| `POST /api/admin/smtp/test`      | **Envoyer un essai**, à votre propre adresse                                                       |
| `GET /api/admin/quotes`          | le tableau de [Cours et sources](/fr/administration/prices-and-sources/)                           |
| `POST /api/admin/quotes/refresh` | **Relancer** pour un titre                                                                         |
| `PUT /api/admin/quotes/symbol`   | le symbole enregistré par **Corriger**, ou aucun                                                   |
| `POST /api/admin/quotes/price`   | un cours saisi sous **Corriger**                                                                   |

Toutes répondent `403 Réservé à l'administrateur` à tout autre compte, quelle que soit
la session.

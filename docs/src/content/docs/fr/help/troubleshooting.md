---
title: Dépannage
description: "Ce qui coince dans une application en marche : des refus, un relevé qui ne s'importe pas, un cours manquant, une banque qui ne se synchronise plus, un second facteur perdu, une restauration, et où se règle chacun."
sidebar:
  order: 2
---

Cette page concerne une instance **démarrée et qui répond**. Une pile qui ne démarre pas du
tout relève d'[Échecs au démarrage](/fr/administration/startup-failures/).

| Message affiché                                                                       | Explication                                                                                        |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `Trop de tentatives. Réessayez dans …`                                                | La limite de débit des routes qui vérifient un secret : dix tentatives par minute et par adresse   |
| `Déjà rafraîchi : réessayez dans n secondes`                                          | Le délai de deux minutes entre deux rafraîchissements manuels d'un cours                           |
| `… est injoignable pour l'instant. Aucune valeur n'a été inventée`                    | Une source de cours extérieure n'a pas répondu ; rien n'a été inventé à sa place                   |
| `La clé enregistrée est illisible`                                                    | Une clé de fournisseur chiffrée avec une `SECRET_ENCRYPTION_KEY` que cette instance n'utilise plus |
| `Code requis`, avec un code correct                                                   | La même cause, pour votre secret de double authentification                                        |
| `Ce fichier est trop volumineux pour être envoyé d'un seul tenant (25 Mo au maximum)` | Un export qui dépasse la taille maximale d'une requête                                             |

## La connexion vous ramène à la page de connexion

La connexion réussit, l'application s'ouvre, et la première navigation vous ramène à la page
de connexion, sans explication. C'est `COOKIE_SECURE=true` sur une adresse en clair : le
navigateur garde le cookie sur une origine HTTPS et le jette sur une origine non chiffrée,
sauf `localhost`. Passez par le proxy, ou réglez la variable à `false` tant qu'aucun HTTPS
n'est en place, comme l'explique [Derrière un proxy](/fr/install/behind-a-proxy/).

## Une faute de frappe bloque toute la maison

La limite ci-dessus se compte par adresse, et derrière un reverse proxy toutes les requêtes
arrivent du proxy : tout le foyer se partage donc les mêmes dix tentatives. Pour la même
raison, toutes les sessions de **Réglages → Sécurité** affichent la même adresse.
`TRUSTED_PROXY_HOPS` rétablit la vraie adresse dans les deux cas, et [Derrière un
proxy](/fr/install/behind-a-proxy/) explique quelle valeur choisir et ce qu'une valeur
positive suppose de votre réseau.

## Téléphone perdu avec le second facteur

Connectez-vous avec un code de récupération, puis régénérez la série. Passer la double
authentification sur un nouveau téléphone, ou entrer sans téléphone ni code, relève de
[Téléphone perdu](/fr/settings-and-security/security/#téléphone-perdu).

## Un relevé ne s'importe pas

Les lignes écartées comme **Déjà dans le compte** ou **Supprimées auparavant** ne sont pas des
échecs. Pour une ligne parmi les **Lignes illisibles** ou un fichier refusé en entier, voyez
[Quand le fichier est refusé](/fr/getting-data-in/from-a-statement/#quand-le-fichier-est-refusé).

## Un cours manque ou ne bouge pas

Sur une ligne, trois situations se ressemblent. Un **rafraîchissement demandé deux fois**
impose un délai de deux minutes et affiche le temps restant. Une **source en panne** est
nommée, et aucun chiffre n'est inventé à sa place. Un **cours dans une autre devise** est
enregistré mais jamais converti : aucun total ne l'utilise, et la devise est affichée à côté
de la ligne.

Une ligne sans aucun cours sort de tous les totaux au lieu d'y compter pour zéro, et le total
indique combien de lignes lui manquent. Quand le titre a été rapproché de la mauvaise cotation,
ou qu'aucune source ne le cote, l'administrateur impose son symbole ou saisit son cours dans
[Cours et sources](/fr/administration/prices-and-sources/).
[Un cours manquant ou faux](/fr/your-wealth/holdings/#un-cours-manquant-ou-faux) passe en
revue chaque mention qu'une ligne peut porter.

## Un compte ne se synchronise plus avec sa banque

**Réglages → Synchronisations** affiche l'état de chaque compte relié et, quand une synchronisation
échoue, son motif. L'accès accordé par une banque dure 180 jours au plus : deux semaines avant
son terme, un bandeau au-dessus de chaque page propose de le renouveler, et une fois l'accès
terminé, le compte est signalé à reconnecter. Une banque qui refuse d'autres synchronisations pour la
journée est interrogée de nouveau à la synchronisation programmée suivante.
[Depuis votre banque](/fr/getting-data-in/from-your-bank/#quand-quelque-chose-bloque) liste
chaque message. Si aucune synchronisation bancaire n'est proposée, c'est que l'instance ne l'a pas
activée.

## Une restauration arrêtée à mi-chemin

Une restauration n'est pas atomique : elle écrit les tables l'une après l'autre, et une
restauration interrompue laisse certaines tables restaurées et d'autres non, sans page
d'erreur. **Importez de nouveau le même fichier** : chaque rangée est rapprochée par une clé
naturelle, si bien que ce qui est arrivé est ignoré et que le reste est écrit. [Restaurer un
export](/fr/administration/restore/). Un fichier Badlen refusé d'emblée relève de [Quand le
fichier est refusé](/fr/getting-data-in/from-a-file/#quand-le-fichier-est-refusé).

## Deux choses qu'une instance restaurée ne peut pas ouvrir

Une instance restaurée avec une autre `SECRET_ENCRYPTION_KEY` contient une clé de fournisseur et un
secret de double authentification qu'elle ne peut pas lire, alors que tous les chiffres autour
reviennent. [Restaurer sous une autre clé](/fr/administration/reload-dump/#sous-une-autre-clé)
explique comment se sortir de l'un comme de l'autre.

## L'interface a une version de retard

Après une mise à jour, un onglet déjà ouvert est servi depuis le cache par son service worker,
et une ligne en bas de l'écran propose de recharger. Acceptez : le worker est mis à jour
d'abord, et c'est donc bien la nouvelle version qui revient. [Mettre à jour une
instance](/fr/administration/updating/) explique quand cette proposition ne peut pas
apparaître.

Si votre problème ne figure pas ici, [Obtenir de l'aide](/fr/help/getting-help/) explique où
le signaler.

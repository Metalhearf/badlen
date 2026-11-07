---
title: Restaurer sous une autre clé
description: Ce qui survit, et ce qui ne survit pas, quand un dump est restauré dans une instance qui a une autre SECRET_ENCRYPTION_KEY, et comment vous connecter malgré tout.
---

Restaurer un `pg_dump` dans une instance dont le `.env` contient une autre
`SECRET_ENCRYPTION_KEY` ne fonctionne qu'à moitié. Tous les chiffres reviennent, votre mot de
passe aussi. Quatre secrets, eux, ne reviennent pas : vos clés de fournisseur, votre second
facteur, le code d'ouverture de votre relais et le mot de passe du serveur de messagerie. Le
dump les contient chiffrés, mais pas la clé, qui se trouve dans votre `.env` et nulle part
ailleurs.

Les chiffres reviennent intacts parce qu'aucun n'a jamais été chiffré : comptes, soldes,
opérations, lignes, cours, points d'historique, catégories, succès. Vous vous connectez
normalement, sauf si la 2FA est active sur votre compte.

## Vos clés de fournisseur

La ligne est bien là, avec ses quatre derniers caractères en clair, mais la valeur est
illisible. Réglages → Synchronisations signale une telle clé comme **illisible** au lieu de
configurée, et vous invite à la coller de nouveau ; une synchronisation de portefeuille ou de
banque échoue avec la même phrase, sans mettre en cause le fournisseur. Supprimez la ligne,
collez la clé, et le problème est réglé.

## Votre second facteur

Sur un compte où la 2FA est active, l'application d'authentification ne permet plus de se
connecter : le code est juste, mais le secret auquel il faut le comparer ne peut pas être
déchiffré. La réponse est donc `Code requis`, la même que pour un champ vide.

Il ne reste qu'un moyen d'entrer : l'un des **codes de récupération** affichés à
l'activation de la 2FA.

Chaque connexion consomme un code de récupération : une fois connecté, désactivez donc la
2FA. Réglages → Sécurité indique que le secret enregistré est illisible et vous demande
votre **mot de passe** au lieu d'un code, puisque plus aucun code ne peut être vérifié.
Confirmez, et le second facteur est désactivé ; le secret illisible et les codes de
récupération restants disparaissent avec lui. Vous vous connectez ensuite avec votre seul
mot de passe, et vous pouvez réactiver la 2FA quand vous voulez : un nouveau secret est
alors créé, chiffré avec la clé qu'utilise réellement cette instance.

Seul ce compte est concerné, et seulement tant que son secret reste illisible : partout
ailleurs, désactiver la 2FA demande toujours un code.

Pour garder plutôt le second facteur tel quel, générez une nouvelle série de codes de
récupération depuis le même écran avant d'épuiser la vôtre. Là non plus, aucun code n'est
demandé : la session ouverte suffit.

## Le code d'ouverture de votre relais

Un [relais](/fr/settings-and-security/hand-over/) réglé avec un code d'ouverture continue de
tourner, mais le code avec lequel il scellerait la lettre ne se lit plus. Réglages → Transmission
le dit sur la carte du relais. **Papier du code**, avec votre mot de passe, en tire un nouveau ;
imprimez-le et remettez-le : l'ancien papier n'ouvre plus rien. D'ici là, la nuit où la lettre
doit partir, l'envoi échoue et recommence la nuit suivante, ce que montre le journal de la carte.

## Le mot de passe du serveur de messagerie

Seulement si le serveur de messagerie a été enregistré dans Réglages → Administration plutôt
que dans `.env`. La carte **Serveur de messagerie** signale que le mot de passe enregistré est
illisible, et un message de réinitialisation du mot de passe ou une lettre échoue tant qu'un
administrateur ne l'a pas saisi de nouveau sur cette carte. `SMTP_PASSWORD`, dans `.env`, n'est
pas chiffré et n'est pas concerné.

## Le coût d'une clé perdue

Perdre la clé vous coûte vos clés de fournisseur, un nouveau code pour un relais qui en avait
un, le mot de passe du serveur de messagerie s'il était enregistré à l'écran, et un passage par
la 2FA pour les comptes qui l'avaient activée. Aucun chiffre n'est perdu.

:::danger
`SECRET_ENCRYPTION_KEY` reste la ligne à conserver avec le dump. Sans elle, la
restauration décrite ci-dessus est le meilleur scénario ; avec elle, vous n'avez rien à
faire.
:::

Un export JSON scellé par une phrase de passe n'a pas ce problème. Ses secrets sont
rechiffrés avec la clé de l'instance qui le restaure : c'est pourquoi une sauvegarde
scellée s'ouvre sur une machine qui n'a jamais connu l'ancienne.

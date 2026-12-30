---
title: Recharger un dump
description: Recharger un pg_dump dans un volume vide, les deux options qui distinguent une vraie restauration d'une restauration qui n'en a que l'apparence, et ce qui revient sous une autre SECRET_ENCRYPTION_KEY.
---

Cette copie sert à remettre une machine sur pied : toute la base, tous les lecteurs, dans
un volume vide. Le fichier d'un seul lecteur se restaure, lui, depuis l'interface, comme
l'explique [Restaurer un export](/fr/administration/restore/).

## Les commandes

```bash
export PGPASSWORD=$(grep -m1 '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
docker compose down
docker volume rm badlen_pgdata
docker compose up -d --wait db
docker run --rm -i --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h db -U badlen -d badlen -v ON_ERROR_STOP=1 < badlen-2026-08-01.sql
docker run --rm --network badlen_default -e PGPASSWORD postgres:18-alpine \
  psql -h db -U badlen -d badlen -tAc \
  'select (select count(*) from "User"), (select count(*) from "Account"), (select count(*) from "Transaction")'
docker compose up -d app
```

## Le rôle de chaque ligne

La première ligne est aussi celle par laquelle commençait le dump. Elle est répétée parce
qu'on restaure en général dans un terminal ouvert longtemps après la sauvegarde, où la
variable que transmet `-e PGPASSWORD` n'existe pas. Sans elle, vous obtenez
`password authentication failed for user "badlen"`, qui fait penser à un mauvais mot de
passe dans `.env`, alors qu'il manque simplement l'export dans ce shell.

`--wait` est nécessaire parce que la base démarre sur un volume vide et recrée son cluster
de zéro, ce qui prend une dizaine de secondes pendant lesquelles le conteneur tourne mais
le serveur n'écoute pas encore. Sans cette option, `up -d` vous rend la main dès que le conteneur
existe, et `psql` se heurte à `Connection refused`.

`ON_ERROR_STOP=1` est tout aussi nécessaire : sans lui, `psql` affiche chaque erreur mais
se termine quand même avec le code 0, et une restauration qui a échoué en cours de route a
l'air réussie.

Le décompte joue pour la restauration le rôle de la marque de fin pour le dump : lecteurs,
comptes, opérations. Trois zéros, ou une erreur signalant une relation inexistante,
signifient que rien n'a été restauré. Il se fait avant de démarrer l'application, car une
application démarrée sur une base vide applique les migrations et affiche une page
d'inscription, exactement comme lors d'une première installation.

:::caution
Une fois le volume supprimé, le fichier de dump est la seule copie. Gardez-le tant que
vous ne vous êtes pas connecté pour vérifier vos chiffres.
:::

## Sous une autre clé

Restaurer un `pg_dump` dans une instance dont le `.env` contient une autre
`SECRET_ENCRYPTION_KEY` ne fonctionne qu'à moitié. Tous les chiffres reviennent, votre mot de
passe aussi. Six secrets, eux, ne reviennent pas : vos clés de fournisseur, votre second
facteur, le code d'ouverture de votre relais, l'adresse et le code de vos liens en lecture seule et le mot de passe du serveur de messagerie. Le
dump les contient chiffrés, mais pas la clé, qui se trouve dans votre `.env` et nulle part
ailleurs.

Les chiffres reviennent intacts parce qu'aucun n'a jamais été chiffré : comptes, soldes,
opérations, lignes, cours, points d'historique, catégories, succès. Vous vous connectez
normalement, sauf si la 2FA est active sur votre compte.

### Vos clés de fournisseur

La ligne est bien là, avec ses quatre derniers caractères en clair, mais la valeur est
illisible. Réglages → Synchronisations signale une telle clé comme **illisible** au lieu de
configurée, et vous invite à la coller de nouveau ; une synchronisation de portefeuille ou de
banque échoue avec la même phrase, sans mettre en cause le fournisseur. Supprimez la ligne,
collez la clé, et le problème est réglé.

### Votre second facteur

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

### Le code d'ouverture de votre relais

Un [relais](/fr/settings-and-security/hand-over/) réglé avec un code d'ouverture continue de
tourner, mais le code avec lequel il scellerait la lettre ne se lit plus. Réglages → Transmission
le dit sur la carte du relais. **Code sur papier**, avec votre mot de passe, en génère un nouveau ;
imprimez-le et remettez-le : l'ancien papier n'ouvre plus rien. D'ici là, la nuit où la lettre
doit partir, l'envoi échoue et recommence la nuit suivante, ce que montre le journal de la carte.

### L'adresse et le code de vos liens en lecture seule

Un [lien](/fr/settings-and-security/share-links/) déjà envoyé continue d'ouvrir la page, mais son
adresse et son code ne peuvent plus vous être redonnés, et un code que personne ne peut saisir compte
quand même chaque essai vers le verrou. Réglages → Accès écrit **Adresse ou code illisible** sur la
ligne du lien. Retirez-le et créez-en un autre.

### Le mot de passe du serveur de messagerie

Seulement si le serveur de messagerie a été enregistré dans Réglages → Administration plutôt
que dans `.env`. La carte **Serveur de messagerie** signale que le mot de passe enregistré est
illisible, et un message de réinitialisation du mot de passe ou une lettre échoue tant qu'un
administrateur ne l'a pas saisi de nouveau sur cette carte. `SMTP_PASSWORD`, dans `.env`, n'est
pas chiffré et n'est pas concerné.

### Le coût d'une clé perdue

Perdre la clé vous coûte vos clés de fournisseur, un nouveau code pour un relais qui en avait
un, un nouveau lien pour chaque lien en lecture seule que vous aviez créé, le mot de passe du serveur de messagerie s'il était enregistré à l'écran, et un passage par
la 2FA pour les comptes qui l'avaient activée. Aucun chiffre n'est perdu.

:::danger
`SECRET_ENCRYPTION_KEY` reste la ligne à conserver avec le dump. Sans elle, la
restauration décrite ci-dessus est le meilleur scénario ; avec elle, vous n'avez rien à
faire.
:::

Un export JSON scellé par une phrase de passe n'a pas ce problème. Ses secrets sont
rechiffrés avec la clé de l'instance qui le restaure : c'est pourquoi une sauvegarde
scellée s'ouvre sur une machine qui n'a jamais connu l'ancienne.

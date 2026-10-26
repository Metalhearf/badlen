---
# Cette page est écrite en Markdown et doit le rester : `.md`, jamais `.mdx`.
#
# `apps/api/src/common/cited-routes.test.ts` balaie tout l'arbre `docs/` à la recherche des
# routes que la prose cite et confronte chacune aux décorateurs du contrôleur, et le filtre
# avec lequel il balaie est `/\.(ts|tsx|md)$/`. Une page `.mdx` lui échappe. Cinq routes
# sont nommées ci-dessous et toutes les cinq sont confrontées aux décorateurs aujourd'hui ;
# renommer ce fichier les ferait sortir de ce garde-fou sans que rien ne rougisse, ce qui
# est exactement la perte que ce garde-fou existe pour empêcher.
#
# Rien sur cette page n'a besoin d'un composant : l'extension ne coûte rien à garder. Les
# tableaux, les blocs de code et les encarts `:::` ci-dessous sont tous du Markdown nu, et
# le reste du site les écrit aussi dans des pages `.md`.
title: Architecture
description: "La carte du code pour qui le modifie : les modules NestJS et les adaptateurs derrière eux, le modèle de données Prisma, comment une requête est authentifiée et limitée, comment les valeurs et l'historique sont calculés, et où un chiffre lu des deux côtés est écrit une seule fois."
sidebar:
  order: 2
---

Cette page s'adresse à qui modifie le code : ce que chaque module possède, ce que la base contient,
comment une requête est authentifiée, comment une valeur est calculée, et où un chiffre lu de plus
d'un côté est écrit une fois pour toutes. Si vous êtes venu vous servir de Badlen plutôt que le
modifier, l'[introduction](/fr/docs/introduction/) est la page qu'il vous faut, et
[Contribuer](/fr/docs/contributing/) est celle d'à côté si ce qu'il vous manque est une copie qui
tourne.

Badlen est un gestionnaire de patrimoine personnel auto-hébergé, bâti comme un monorepo pnpm :

```
apps/api         l'API NestJS, avec le schéma Prisma et ses migrations
apps/web         l'application web React
packages/shared  les types du domaine, le schéma d'import canonique, la monnaie en Decimal,
                 les fonctions de valorisation et de performance
packages/mcp     le serveur MCP qu'un client MCP pilote
docs             ce site de documentation
```

Tout est rattaché à un `userId` dans la base, si bien que l'application mono-utilisateur peut
devenir multi-utilisateur sans réécriture. Les montants sont stockés en `Decimal`, jamais en
flottants, avec l'euro comme base de valorisation.

## Ports et adaptateurs

Un module par domaine, les SDK des fournisseurs tenus derrière des adaptateurs, et l'arithmétique
partagée dans un paquet que les deux bouts appellent.

### Les modules

L'API est organisée en un module NestJS par domaine. `app.module.ts` en est la liste, et la voici,
avec le préfixe de chemin sur lequel chacun répond :

| Module            | Répond sur                                |
| ----------------- | ----------------------------------------- |
| `auth`            | `/auth`                                   |
| `accounts`        | `/accounts`, `/dashboard`, `/snapshots`   |
| `transactions`    | `/transactions`                           |
| `movements`       | `/movements`                              |
| `categories`      | `/categories`                             |
| `budget`          | `/budget`                                 |
| `analytics`       | `/analytics`                              |
| `insights`        | `/insights`                               |
| `positions`       | `/positions`                              |
| `real-estate`     | `/real-estate`                            |
| `fees`            | `/fees`                                   |
| `scope-analysis`  | `/analysis`                               |
| `recommendations` | `/recommendations`                        |
| `goals`           | `/goals`                                  |
| `profile`         | `/profile`                                |
| `course`          | `/course`                                 |
| `achievements`    | `/achievements`                           |
| `credentials`     | `/credentials`                            |
| `api-keys`        | `/api-keys`, et la surface `/v1` plus bas |
| `data-io`         | `/data`                                   |
| `admin`           | `/admin`                                  |
| `import`          | rien en propre ; piloté par `/v1`         |
| `integrations`    | rien ; les adaptateurs de fournisseurs    |
| `crypto`          | rien ; les deux chiffrements              |
| `demo`            | rien ; le jeu de départ et son recalage   |
| `settings`        | rien ; lit et écrit `AppSetting`          |
| `prisma`          | rien ; le client de base de données       |

`/health` et `/version` pendent à `AppModule` lui-même et n'appartiennent à aucun module.

### Les adaptateurs

Les fournisseurs de données externes sont isolés derrière des adaptateurs sous
`apps/api/src/integrations`. Les modules du domaine dépendent de ces services d'adaptation plutôt
que des SDK des fournisseurs, si bien qu'un fournisseur peut être remplacé sans toucher à la
logique métier. Les calculs partagés (l'arithmétique monétaire, la valorisation, la performance, la
mensualité de prêt de `packages/shared/src/loan.ts`) vivent dans `packages/shared` et servent à
plusieurs modules.

### Un chiffre lu de plus d'un côté

Un chiffre lu de plus d'un côté y vit aussi, et là seulement, pour que l'API et l'application web
ne puissent jamais l'énoncer différemment. `assumptions.ts` porte ceux que le produit a choisis :
le taux de croissance de la projection, le rendement réel des actions, l'inflation et le taux de
retrait, chacun disant d'où il vient, le passage du cours qui l'ancre ou qu'aucune source n'est
revendiquée. `external-rules.ts` porte ceux que quelqu'un d'autre fixe : le plafond de taux
d'effort du HCSF, les plafonds de versement du PEA et du PEA-PME et ceux des livrets réglementés,
chacun avec le texte qui l'a fixé et le jour de son entrée en vigueur.

:::tip[La place d'un nouveau chiffre partagé]
Ces deux fichiers portent la règle qui dit auquel des deux appartient un nouveau chiffre ; un
chiffre qui n'a qu'un lecteur reste à côté de ce lecteur, avec la même source et la même date.
:::

## Requête et authentification

Comment un appelant est reconnu, ce qui est refusé avant que le gestionnaire ne tourne, et ce qui
reste chiffré une fois rangé.

L'authentification hache les mots de passe avec Argon2. À la connexion, l'API émet un jeton d'accès
JWT de courte durée livré dans un cookie HttpOnly, plus un jeton de rafraîchissement opaque dont
l'empreinte SHA-256 est stockée en base (`RefreshToken`, avec un `userAgent` et une `ip` pour la
liste des sessions). Les jetons de rafraîchissement tournent à chaque usage et peuvent être
révoqués un par un ou en bloc (révoquer les autres sessions). La durée de vie du jeton d'accès et
celle du rafraîchissement sont configurables (`ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS`).

### Les mots de passe

La politique de mot de passe est un seul objet, `packages/shared/src/password.ts`, lu par les DTO
de l'API et par les trois écrans qui dessinent un champ de mot de passe. Douze caractères au
minimum et deux cents au maximum, aucune règle de composition, aucune expiration, aucune question
secrète, tout caractère Unicode accepté et rien de rogné ; ce fichier cite les publications du
NIST, de l'ANSSI, de la CNIL et de l'OWASP dont vient chaque chiffre et dit ce qui a été écarté. Le
minimum ne s'applique que là où un mot de passe est choisi, si bien que les comptes créés sous une
règle plus ancienne continuent de se connecter ; le maximum s'applique partout où un mot de passe
est lu, y compris sur les routes qui ne le prennent que comme preuve, parce que sans lui la limite
de taille du corps JSON est la vraie borne et Argon2 reçoit ce qui arrive.

Une borne de longueur ne peut pas dire que `motdepasse1234!` ne vaut rien, alors les trois routes
qui laissent choisir un mot de passe le notent aussi.
`apps/api/src/auth/password-strength.ts` fait tourner zxcvbn-ts dans le service, embarqué et sans
aucun appel réseau sur aucun chemin, face aux dictionnaires courants et français. En dessous
d'une note de 4 le mot de passe est refusé, et le refus nomme le plus long motif non issu de la
force brute qu'il contient plutôt que de dire « trop faible », si bien que le lecteur apprend ce
qu'il doit cesser de faire et rien d'autre : il n'enchaîne pas sur une façon d'en choisir un autre.
Ce que le NIST demande ici est une liste de mots de passe compromis connus ; le choix consigné dans
ce fichier est la notation à la place.

La note ne sait pas qui demande, et rien sur le serveur ne refuse un mot de passe parce qu'il
ressemble au lecteur. La ressemblance est un avertissement et rien de plus : `passwordEchoes` dans
`@badlen/shared` est un simple test d'inclusion que le navigateur passe à chaque frappe, et les
trois écrans affichent une phrase sous le champ quand le mot de passe contient le nom
d'utilisateur, le nom du produit ou l'année. Rien sur le serveur ne la lit et aucun bouton ne
l'attend.

### Le second facteur

La double authentification est un TOTP facultatif (otplib). Le secret TOTP chiffré et les
empreintes des codes de récupération à usage unique sont stockés sur le `User` ; la connexion
devient un parcours en deux temps quand la 2FA est activée. Un code est dépensé dès qu'il est
accepté : `User.totpLastStep` porte le pas de temps du dernier code pris et tout ce qui lui est
inférieur ou égal est refusé, si bien qu'un code intercepté en vol ne peut pas être rejoué tant
qu'il est encore à l'écran du lecteur.

### Les gardes, et l'ordre dans lequel ils passent

Un `AppThrottlerGuard` global passe en premier, puis un `JwtAuthGuard` global protège toutes les
routes par défaut et une route s'en exclut avec un décorateur `@Public()`, puis un `ReadOnlyGuard`
global tient le compte de démonstration en lecture. La limite de débit vient en trois paliers, les
deux plus stricts surchargeant le budget global sur les routes d'authentification :

| Palier             | Budget               | Sur                                                                                   |
| ------------------ | -------------------- | ------------------------------------------------------------------------------------- |
| Global             | 300 par minute       | toutes les routes, comptées par route et par IP                                       |
| Identifiants       | 10 par minute        | les six routes qui vérifient un mot de passe, un code TOTP ou un code de récupération |
| Demandes de compte | 10 par quart d'heure | l'inscription et les deux bouts d'une réinitialisation                                |

Le budget global est généreux exprès, compté par route et par IP plutôt qu'à l'échelle de l'API
entière, ce qui convient à l'auto-hébergement et se resserre facilement en cas d'exposition
publique. Quelle IP c'est derrière un reverse proxy relève de la déclaration de l'exploitant et non
de la parole de l'en-tête : `TRUSTED_PROXY_HOPS` compte les proxies de confiance devant, et
`common/throttling.ts` dit quelle adresse de la chaîne `X-Forwarded-For` il lit alors et ce qu'il
fait quand la chaîne est plus courte que déclaré. La liste des sessions sous Réglages puis Sécurité
demande cette même lecture pour l'adresse qu'elle enregistre, parce qu'un visiteur qui pourrait la
choisir serait capable de se connecter en portant l'adresse du propriétaire sur l'écran bâti pour
s'en apercevoir.

### Chiffré au repos

Deux choses sont chiffrées au repos en AES-256-GCM, avec la clé `SECRET_ENCRYPTION_KEY` : le secret
TOTP d'un compte dont la 2FA est activée, et les clés API de fournisseur qu'un lecteur colle dans
l'écran des réglages. L'adresse d'un portefeuille crypto n'en fait pas partie ; elle est publique
par construction et est stockée en clair.

### Administration, démonstration et lecture seule

Un utilisateur porte un `role`. `AdminGuard` garde `/api/admin` sur `role === 'admin'`, et au
démarrage le module d'administration promeut le plus ancien compte non démonstration s'il n'existe
aucun administrateur, si bien qu'une installation mono-utilisateur existante ne laisse pas son
propriétaire dehors. La surface d'administration liste les utilisateurs avec leur activité
(comptes, opérations, sessions vivantes, clés API, état de la 2FA) et bascule les inscriptions et
le mode démonstration par `AppSetting`, qui l'emporte sur `REGISTRATION_ENABLED` et
`DEMO_SEED_ENABLED`.

Le compte de démonstration est un utilisateur ordinaire marqué `isDemo`, posé au démarrage quand le
mode démonstration est actif (sans effet une fois qu'il existe) avec un portefeuille multi-actifs
synthétique. Couper le mode démonstration depuis le panneau d'administration refuse la connexion de
démonstration et arrête le recalage nocturne, mais ne supprime rien, si bien que le rallumer ne
fait que recaler les données existantes sur aujourd'hui ; l'allumer sans compte en pose un, ce qui
prend un moment. `ReadOnlyGuard` rejette toute requête d'écriture venant de lui, si bien qu'une
démonstration publique peut être offerte avec une connexion en un clic sans exposer quoi que ce
soit à changer : le nom, le mot de passe, les sessions, le second facteur et les préférences du
compte partagé restent tels que le jeu de départ les a laissés. Les captures d'écran du README
viennent de ce compte.

:::caution[La liste autorisée fait deux routes, et une nouvelle sous /auth/ n'y est pas]
Ce qui passe est une liste de deux routes autorisées, et c'est une liste de routes plutôt qu'une
règle sur les verbes parce que ce qu'il faut refuser est une écriture et que `POST` n'en est qu'une
approximation : `POST /auth/logout`, pour que le visiteur puisse se déconnecter, et
`POST /data/export`, qui lit les lignes du compte lui-même et répond avec elles sous une phrase de
passe facultative que le corps garde hors de l'URL. Cette seconde route n'écrit rien : sa jumelle
sans risque `GET /data/export?scope=full` n'a jamais été refusée, et l'unique écriture derrière
elle lit `isDemo` elle-même et s'arrête là. Sans elle, le visiteur rencontrait un refus sur un
écran qui lui offrait un fichier, et le jalon de palier 4 qui nomme l'export ne pouvait jamais être
obtenu. Une route ajoutée sous `/auth/` demain est refusée à la démonstration tant que personne ne
l'a inscrite sur cette liste.
:::

## Le modèle de données

Le schéma Prisma (`apps/api/prisma/schema.prisma`) est centré sur le `User`, qui possède toutes les
autres entités par des relations en cascade.

- **User** : les identifiants (`passwordHash`), le `role` (`user` ou `admin`), un prénom et un
  nom facultatifs, le questionnaire `investorProfile` (JSON), les `preferences` d'affichage qui
  suivent le compte plutôt que le navigateur (JSON), le drapeau `isDemo` du compte de
  démonstration en lecture seule, le `totpSecret` chiffré avec `totpEnabled`, les empreintes
  `recoveryCodes` et le repère `totpLastStep` qui rend un code à usage unique, et le
  `resetTokenHash` à usage unique avec son expiration pour la réinitialisation du mot de passe.
- **RefreshToken** : les jetons de rafraîchissement hachés et tournants des sessions, avec un
  `userAgent` et une `ip` facultatifs.
- **ApiKey** : des clés révocables et à portée limitée pour la surface `/v1`, surtout des
  portées de lecture mais aussi les deux d'écriture dont les outils MCP ont besoin.
  Seuls l'empreinte SHA-256 et un préfixe d'affichage sont stockés, aux côtés de `scopes`,
  `expiresAt`, `lastUsedAt` et `revokedAt`.
- **Account** : un compte financier avec un `type` (checking, savings, cto, pea, av,
  crypto_wallet, crowdlending, real_estate, loan, object, other), un `syncMode` (manual ou
  connector), un `connectorMeta` qui porte la chaîne et l'adresse d'un portefeuille en clair,
  `openedAt` (la date d'où court le compte à rebours vers la maturité fiscale d'un PEA ou d'une
  assurance-vie, les seuils eux-mêmes étant ceux de `tax.ts`, plus bas), `archivedAt` (les
  comptes fermés restent dans l'historique) et un `costBasis` facultatif au niveau du compte.
- **Asset** : un titre ou une crypto (`kind` parmi etf, fund, stock ou crypto) avec un `isin`,
  un `ticker` et un `coingeckoId` facultatifs, les frais courants du fonds (`ter`) et une
  `composition` mise en cache paresseusement (pondérations sectorielles et principales lignes)
  avec l'horodatage de sa récupération.
- **Holding** : une ligne d'un `Asset` à l'intérieur d'un `Account`, avec `quantity`,
  `costBasis` et les `feesTotal` cumulés.
- **Trade** : un lot daté d'achat ou de vente (`side`, `quantity`, `unitPrice`, `amount`,
  `fee`), qui porte l'historique des lots d'une ligne et sa quantité réelle au fil du temps. Il
  garde `isin` et `securityName` pour qu'une ligne entièrement vendue conserve son identité une
  fois son lien vers `Asset` disparu.
- **ManualBalance** : des points de solde datés pour les comptes simples (courants, livrets),
  uniques par compte et par date.
- **Transaction** : une ligne de flux signée (négatif veut dire argent sorti) avec un `label`,
  un `type` facultatif, `fee`, `tax`, un `categoryId` et un `dedupHash` unique par compte (la
  clé de déduplication).
- **DeletedTransaction** : la pierre tombale d'une ligne que le lecteur a supprimée, une par
  `dedupHash` et par compte. C'est elle qui empêche un import ultérieur de réécrire la ligne ;
  la ligne qu'elle nomme n'existe plus, c'est donc une copie de l'empreinte et non une clé
  étrangère.
- **Category** et **CategoryRule** : un arbre de catégories par lecteur, plus des règles de
  sous-chaîne définies par lui (comparées sans tenir compte des accents ni de la casse) qui
  passent avant le jeu de mots-clés générique. Une catégorie issue de l'arbre par défaut porte
  un `seedKey`, unique par lecteur, et c'est lui que nomment le jeu de mots-clés et l'exclusion
  des catégories qui ne sont pas des dépenses : le nom appartient au lecteur et il peut le
  changer, si bien que nommer une catégorie par son libellé faisait produire un doublon à
  chaque renommage. La clé est dérivée plutôt que déclarée (`adoptSeedKeys` la déduit du nom de
  la ligne elle-même et de la forme de ce qui pend en dessous), si bien qu'une catégorie que le
  lecteur a bâtie lui-même en reçoit une quand ce qu'elle porte dit de quelle branche de l'arbre
  elle relève, et une clé nulle veut dire que rien n'a permis d'identifier la ligne, et non que
  le lecteur l'a créée.
- **PriceHistory** : des cours datés par actif et par devise, uniques par actif, date et devise.
- **NetWorthSnapshot** : un point quotidien de patrimoine brut, de passif et de patrimoine net
  avec un `breakdown` JSON, unique par lecteur et par date ; c'est lui qui alimente les
  graphiques d'évolution.
- **Goal** : une enveloppe nommée vers laquelle le lecteur épargne, avec un `targetAmount` et
  les comptes qui l'alimentent dans `accountIds`. Le matelas de sécurité en est un, avec un
  `kind` valant `cushion` et au plus un par lecteur, dont la cible est le produit de
  `monthlyExpenses` par `monthsCovered` plutôt qu'un chiffre à elle. Un compte alimente au plus
  un objectif : le relier ailleurs le détache, et c'est ce qui empêche un euro d'être compté
  sous deux cibles. `GoalsService` le fait respecter à chaque écriture.
- **Credential** : une clé de fournisseur par lecteur, stockée en `ciphertext`, `iv` et
  `authTag`. L'écran des réglages en propose une, Moralis, relue à la synchronisation d'un
  portefeuille. Il proposait CoinGecko et OpenFIGI aussi, et aucune de ces deux lignes n'a
  jamais été ouverte : les clés que ces deux API reçoivent vraiment viennent de
  `COINGECKO_DEMO_KEY` et `OPENFIGI_API_KEY` dans l'environnement, si bien que les champs
  promettaient une limite de débit qu'ils ne pouvaient pas relever. `CREDENTIAL_PROVIDERS`
  refuse désormais les deux noms, tandis que `list` et `remove` acceptent toujours n'importe
  quel nom, si bien qu'une ligne écrite par une version plus ancienne est montrée et peut être
  supprimée plutôt que retirée sous son propriétaire. L'adresse d'un portefeuille n'est pas une
  donnée de ce genre et n'est pas stockée ici : elle est en clair dans `Account.connectorMeta`.
- **CourseProgress** et **UserAchievement** : ce que le lecteur a lu et répondu dans le cours,
  et les déblocages datés des paliers de progression. Un critère que les propres chiffres du
  lecteur permettent de dériver est réévalué à chaque lecture, si bien que `UserAchievement` ne
  devient jamais la source de vérité d'un critère : il date le déblocage, retient si la
  célébration a été montrée, et porte les faits que seul le navigateur connaît (un thème choisi,
  un simulateur ouvert).
- **AppSetting** : une petite table clé/valeur pour les réglages d'instance qu'un administrateur
  peut changer à chaud (aujourd'hui si les inscriptions sont ouvertes et si le compte de
  démonstration est offert), et c'est pourquoi chaque réglage l'emporte sur sa valeur par défaut
  d'environnement.

:::note[Pas de zone d'attente, et pas de correspondance de colonnes]
Rien ne met un fichier en attente pour le relire ligne à ligne avant de le valider, et rien ne fait
correspondre les colonnes d'un CSV bancaire. L'import qui existe écrit d'un seul geste,
`POST /v1/import` prenant des opérations canoniques et les rangeant aussitôt, avec
`POST /v1/import/reconcile` comme passage à blanc qui rapporte ce qui arriverait et ne garde rien.
:::

## Les chiffres, et où chacun est calculé

Tout nombre que le produit affiche sort d'un des services ci-dessous, et chacun d'eux dit ce qu'il
suppose et ce qu'il refuse de deviner.

### Valorisation, historique et rattrapage

La couche de valorisation calcule la valeur en euros de chaque compte (les lignes valorisées depuis
`PriceHistory`, les soldes saisis pris tels quels), puis agrège le patrimoine net (le brut moins
les passifs comme les prêts) et l'allocation par actif, par type ou par classe, en réutilisant les
fonctions Decimal de `packages/shared`.

Un service d'historique écrit un `NetWorthSnapshot` quotidien (une tâche planifiée, un passage
après chaque écriture et une route à la demande). Comme un point réel ne peut pas être créé
rétroactivement, une étape de rattrapage reconstruit l'historique : elle récupère les cours passés
(CoinGecko pour les cryptos, Yahoo pour les ETF) et rebâtit les points anciens en valorisant les
lignes aux cours de l'époque, avec les quantités réelles datées de `Trade` quand elles existent. Le
rattrapage n'écrase jamais un point réel.

:::caution[Un point reconstruit peut valoriser une quantité que personne ne détenait]
Là où les lots datés ne sont _pas_ disponibles, et rien dans le produit n'en écrit, le point
reconstruit valorise la ligne à la quantité détenue **aujourd'hui** : la portion reconstruite
raconte alors que le lecteur a toujours possédé ce qu'il possède maintenant, et une ligne achetée
le mois dernier donne une courbe de patrimoine qui remonte jusqu'à la création du fonds.
:::

Chaque point reconstruit enregistre donc combien de ses lignes il a dû supposer
(`breakdown.quantities`), de la même façon qu'un point réel enregistre la fraîcheur des cours sur
laquelle il reposait (`breakdown.pricing`). `snapshot-pricing.ts` relit les deux : `seriesGapOf`
nomme les points dessinés pris alors qu'un cours manquait, `seriesAssumptionOf` les points dessinés
qui n'ont jamais vraiment été détenus, et tout lecteur de l'historique énonce sa réponse sur les
deux axes (tenu dans `snapshot-history.test.ts`). Un historique fait de soldes saisis datés est
exact et ne porte aucune réserve.

### Une seule devise, et ce qu'elle coûte

Rien ici ne convertit de l'argent : il n'y a aucune source de taux de change.
`VALUATION_CURRENCY` dans `common/valuation-currency.ts` nomme la devise unique dans laquelle tout
total est exprimé, et tout lecteur de `PriceHistory` filtre dessus, si bien qu'une clôture en
dollars ne peut jamais être additionnée dans un total en euros. Les cours sont stockés dans la
devise que la source a énoncée, et `Asset.currency` enregistre cette devise la première fois qu'un
cours arrive, ce qui est le seul endroit où elle est connue.

La conséquence est qu'un titre coté ailleurs est une ligne qu'aucun total ne peut valoriser,
définitivement. Elle est comptée dans `unpricedHoldings` comme toute autre ligne manquante, et la
devise est nommée à côté : chaque compte et chaque bloc de valorisation porte `foreignCurrency`,
chaque ligne de position porte `quoteCurrency`, et un rafraîchissement signale une telle ligne sous
`foreignCurrency` plutôt que comme rafraîchie. Un compte déclaré dans une autre devise est refusé à
la création, parce que ses soldes seraient sinon ajoutés au total un pour un.
`price-currency.test.ts` exige une décision écrite de tout fichier qui touche à une ligne de cours,
et interdit de filtrer sur une devise écrite en dur.

### Immobilier et prêts

L'immobilier et les prêts sont des comptes ordinaires avec une fiche dédiée : `real-estate` stocke
les détails du bien et les conditions du prêt, calcule le tableau d'amortissement (capital contre
intérêts, date de fin, capital constitué) et alimente la valorisation. Les prêts sont des passifs,
le patrimoine net est donc le brut moins leur solde.

:::caution[Un prêt doit le solde que son lecteur a énoncé, jamais celui que le tableau implique]
Le chiffre énoncé est une donnée, le tableau est un modèle, et `real-estate` publie les deux sous
des noms qu'on ne peut pas prendre l'un pour l'autre (`LoanRow.remainingBalance` contre
`LoanSchedule.modelledBalance`). Les deux services lisent le même périmètre, comptes archivés
compris, parce qu'archiver un prêt ne le solde pas. La règle, la raison et les six gestes de
lecteur qui la cassaient autrefois sont dans `real-estate.service.ts` et
`who-answers-the-debt.test.ts`.
:::

### Les frais

Le module des frais agrège ce qui a réellement été payé (les frais par ligne, plus `fee` et `tax`
sur les opérations) et le combine aux frais courants de chaque fonds pour projeter la ponction vers
l'avant. Tout chiffre d'euros payés est celui du portefeuille investi,
`apps/api/src/fees/invested-book.ts` : les lignes d'un compte-titres qui sont un fonds, un ETF ou
une action, les frais et taxes des opérations de ces comptes, et le courtage de leurs ordres datés.
Les deux moitiés de ce périmètre sont nécessaires, puisque la catégorie du compte à elle seule
laisse revenir une crypto achetée dans un CTO dans un total auquel elle n'apporte aucune valeur.
Les frais courants sont récupérés depuis la source de cours quand elle en publie, et saisis à la
main sinon ; ils sont informatifs, puisqu'un TER est déjà reflété dans le cours du fonds.

Ce que la plateforme prend elle-même (droits de garde, frais de tenue de compte) figure sur un
relevé et sur aucune opération, le lecteur déclare donc un frais annuel par compte :
`Account.platformFeeAnnual` en euros ou `Account.platformFeeAnnualPct` en pourcentage de la valeur
du compte, jamais les deux, nuls tant qu'il n'en a pas saisi un. Les frais de plateforme déclarés
sont le seul bloc qui liste encore tous les comptes. Aucune grille tarifaire de banque ou de
courtier n'est livrée, ni en valeur par défaut ni en texte d'exemple, parce qu'elles diffèrent
d'une plateforme à l'autre et se renégocient. Le frais annuel entre dans la projection à vingt
ans, un pourcentage à la valeur du compte aujourd'hui telle que la donne `ValuationService`. Il
n'y a pas de frais par opération : la commission réellement payée figure sur chaque ordre. Le
frais annuel n'entre pas dans ce qui a été payé : un tarif déclaré n'est pas un euro au dossier. Un compte pour
lequel rien n'est déclaré est compté comme sans réponse et dit comme tel, si bien qu'un total que
le module ne peut pas compléter ne se lit jamais comme complet.

### Le traitement fiscal d'une plus-value

Le traitement fiscal français d'une plus-value est déclaré une seule fois, dans
`packages/shared/src/tax.ts` : les prélèvements sociaux, l'impôt dû avant le seuil d'une enveloppe,
l'impôt restant une fois ce seuil passé, et les deux seuils eux-mêmes. Il était écrit à treize
endroits jusqu'au 6 septembre 2026, dont huit exécutables, et deux d'entre eux se contredisaient
déjà sur une assurance-vie mature. Tout lecteur des chiffres passe désormais par cette table :
l'estimation sur l'onglet d'un compte, la carte de maturité du moteur de conseils, et les taux de
départ du simulateur de patrimoine. Un endroit est laissé littéral exprès : le matériel
pédagogique, `course.json` et `learn.json` dans les deux langues, dont les chapitres expliquent ce
qu'est un taux et comment il en est venu à être ce qu'il est plutôt que de calculer quoi que ce
soit. Une partie de ces fichiers est tout de même sous test : les deux entrées de glossaire qui
récitent les chiffres sans aucune histoire autour sont confrontées à la table par
`apps/web/src/i18n/taxRates.test.ts`, si bien que déplacer un taux sans les déplacer fait rougir un
test, tandis que le corps des chapitres reste un résidu édité à la main. Le commentaire en tête de
`tax.ts` plaide cette exception et est la note à lire avant de déplacer un chiffre.

Ces taux sont une valeur par défaut que chaque compte peut surcharger. Trois colonnes nullables sur
le compte (`taxSocialPct`, `taxIncomePct`, `taxMaturedIncomePct`) les surchargent une par une, nul
voulant dire « le cas ordinaire » et jamais « rien de dû », et la carte qui dessine l'estimation
dit quels taux elle a appliqués. Ce qui n'est délibérément pas modélisé, c'est le reste du régime :
la date de chaque versement (la réforme de 2017 bascule au 27 septembre 2017 et sur le versement,
pas sur le contrat), le foyer dont dépend l'abattement annuel, et le total versé sur tous les
contrats que le lecteur détient où que ce soit. Aucun de ces trois n'est un fait que cette base
porte, si bien que l'estimation n'en devine aucun.

### Conseils et contenu pédagogique

Le module des conseils dérive ses cartes des agrégats du lecteur lui-même (épargne de précaution,
concentration, part de liquidités, niveau de frais et ainsi de suite). Rien n'est récupéré, rien
n'est stocké : les règles tournent à la lecture.

L'espace pédagogique (le cours, les concepts et leur vocabulaire, la pyramide des placements) est
un contenu entièrement côté navigateur, qui vit dans les espaces de noms i18n `course` et `learn`,
exclu du glob de langues chargé d'emblée et enregistré depuis le morceau Apprendre chargé
paresseusement, pour que le chemin de connexion reste léger.

## Fournisseurs, import et API publique

Tout ce qui franchit la frontière : les sources d'où vient un cours, la route unique par laquelle
arrive un envoi d'opérations, et la surface à portée limitée qu'un programme pilote.

### Intégrations

Les fournisseurs externes se passent de clé quand c'est possible, avec des clés facultatives pour
relever les limites de débit.

| Récupéré                               | Source                                | Clé                              |
| -------------------------------------- | ------------------------------------- | -------------------------------- |
| Soldes BTC                             | mempool.space, blockstream.info       | aucune                           |
| Solde ETH natif                        | un RPC public                         | aucune                           |
| Jetons ERC-20                          | Moralis                               | celle du lecteur                 |
| Cours et historique des ETF            | OpenFIGI, puis Yahoo                  | `OPENFIGI_API_KEY` facultative   |
| Composition des fonds                  | Yahoo `quoteSummary`                  | aucune                           |
| Cours et historique récent des cryptos | CoinGecko, en euros                   | `COINGECKO_DEMO_KEY` facultative |
| Historique crypto au-delà de 365 jours | bougies quotidiennes Binance en euros | aucune                           |

Un solde BTC, ce sont ses sorties reçues moins ses sorties dépensées. OpenFIGI résout un ISIN en
symbole Yahoo, en ajoutant le suffixe de place, par exemple `.PA` pour Euronext Paris, et Yahoo
répond le cours et l'historique. La clé Moralis est celle que le lecteur colle dans l'écran des
réglages ; les deux autres viennent de l'environnement et de nulle part ailleurs.

L'offre gratuite de CoinGecko répond sur 365 jours, et c'est pourquoi le rattrapage parcourt
Binance pour la portion antérieure, paginée sous un budget. On ne demande jamais à Binance le cours
du jour et elle n'est jamais la seule source : quand elle ne répond pas, le rattrapage se rabat sur
l'année de CoinGecko et le signale comme indisponible plutôt que de rendre une courbe plus courte
sans un mot.

### La chaîne d'import

Rien dans l'API ne lit de fichier. L'import prend des opérations canoniques que l'appelant a déjà
extraites, et la seule surface qui l'offre est le `/api/v1` à portée limitée ci-dessous : `POST
/v1/import/reconcile` est un passage à blanc qui n'écrit rien et rapporte ce qu'un envoi ferait,
`POST /v1/import` l'écrit. Les deux valident la charge avec le schéma canonique (zod) de
`packages/shared` et signalent les lignes que le compte porte déjà ; `reconcile` nomme en plus les
quasi-doublons relibellés et les questions qu'un appelant devrait d'abord poser au lecteur. À la
validation, les lignes sont insérées avec `createMany` et `skipDuplicates` en s'appuyant sur la
contrainte d'unicité `(accountId, dedupHash)`, si bien qu'envoyer deux fois le même envoi est sans
danger, et une ligne que le lecteur a supprimée après un import antérieur est retenue par sa pierre
tombale plutôt que réécrite.

Une ligne est nommée par `batchDedupKeys` (`packages/shared/src/canonical.ts`) : sa date, son
montant et son libellé, plus son rang parmi les lignes identiques du même envoi. C'est le rang qui
permet à un relevé portant deux fois la même opération le même jour de garder les deux lignes, ce
qu'un relevé fait couramment ; il vit dans l'empreinte et jamais dans le libellé, parce que le
libellé est le registre du lecteur. Le passage à blanc et la validation appellent cette unique
fonction sur le même envoi, si bien qu'un appelant qui relit un envoi avant de l'écrire relit
exactement ce qui sera écrit. Les appelants ne peuvent pas fournir une empreinte à eux.

Rien ici n'analyse un CSV ni n'extrait quoi que ce soit d'un relevé : la lecture est le travail du
client MCP. Votre client MCP analyse les relevés avec le modèle que vous payez ou faites déjà
tourner et appelle les deux routes ci-dessus, aucune clé pour cela n'est donc configurée dans
Badlen, et `ImportService` ne reçoit rien d'autre que Prisma.

### L'API /v1

Une surface publique à portée limitée vit sous `/api/v1` (`apps/api/src/api-keys`). Les requêtes
s'authentifient avec un jeton `ApiKey` en bearer plutôt qu'avec le cookie de session : un
`ApiKeyGuard` vérifie la clé, contrôle les `@Scopes` exigées et court-circuite le garde JWT.

| Portée               | Ouvre                                                      |
| -------------------- | ---------------------------------------------------------- |
| `dashboard:read`     | le patrimoine net et le tableau de bord                    |
| `accounts:read`      | les comptes                                                |
| `insights:read`      | les analyses                                               |
| `transactions:read`  | les opérations                                             |
| `prices:read`        | les cours                                                  |
| `positions:read`     | les lignes                                                 |
| `analytics:read`     | les statistiques                                           |
| `accounts:write`     | créer un compte, saisir un solde, ajouter une ligne        |
| `transactions:write` | importer des opérations, et le passage à blanc qui précède |

Les deux portées d'écriture sont ce qu'appelle le serveur MCP de `packages/mcp`. Les clés se créent
dans l'écran des réglages, s'affichent une seule fois, ne sont stockées que sous forme d'empreinte
SHA-256, et peuvent porter une expiration et être révoquées.

La surface elle-même est écrite route par route dans la
[référence de l'API REST](/fr/docs/automation/api-reference/) de ce site et sa jumelle anglaise :
le verbe, le chemin, la portée qu'une clé doit porter, le corps accepté et la forme répondue. Les
deux sont générées depuis le contrôleur par `pnpm api:reference` et régénérées par la suite de
l'API à chaque `pnpm test`, si bien qu'elles sont la seule description de ces routes qui ne puisse
pas prendre du retard sur elles.

Tout total que cette surface rend porte un bloc `pricing` disant sur combien de lignes il repose et
quel âge a le plus vieux cours, pour qu'un appelant distingue une panne d'un portefeuille qui a
fondu.

### Les montants sur le fil

Envoyez tout montant et toute quantité en **chaîne décimale**, avec un point comme séparateur et
aucun séparateur de milliers :

```
{ "amount": "1234.56", "quantity": "0.123456789012345678" }   accepté
{ "amount": 1234.56 }                                         400
```

Une chaîne atterrit dans sa colonne `Decimal` exactement telle qu'écrite.

:::caution[Un nombre JSON est refusé exprès]
Un nombre est passé par un double avant même que le serveur le lise, l'accepter reviendrait donc à
stocker le décimal que ce double est vraiment, arrondi à ce que la colonne garde, sans que rien à
l'entrée ne le dise. Le 400 dit pourquoi.
:::

Le nombre de décimales auquel les motifs tiennent un champ est celui des colonnes elles-mêmes (deux
décimales pour un montant, dix-huit pour une quantité détenue, quatre pour un taux), et ils vivent
dans `apps/api/src/common/decimal-input.ts`, une forme par forme de colonne.

## Le faire tourner, et le modifier

Cette page s'arrête au code. Le reste de ce site fait tourner ce qui est décrit plus haut :
[Configuration](/fr/docs/install/configuration/) est le fichier compose et l'environnement qu'il lit, [Mettre à jour une
instance](/fr/docs/administration/updating/) passe à une nouvelle image sans perdre le volume, et
[Sauvegarder](/fr/docs/administration/backups/) est l'export JSON, la copie `pg_dump` et ce que ni
l'un ni l'autre n'emporte.
[.github/CONTRIBUTING.md](https://github.com/Metalhearf/badlen/blob/main/.github/CONTRIBUTING.md)
sert à le modifier : l'installation locale, les contrôles de qualité, et les règles de migration
qui empêchent le schéma ci-dessus de dériver de la base.

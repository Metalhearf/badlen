# Traduire le site de documentation

L'anglais fait foi. Une page est écrite ou corrigée en anglais d'abord, et sa version
française est rattrapée ensuite. Ce document ne traduit rien : il fixe le vocabulaire que
les traductions suivent, et il dit comment savoir quelles pages ont pris du retard.

Badlen est un produit français dont l'interface est déjà traduite. Les mots que le lecteur
voit à l'écran viennent de deux endroits : les quinze fichiers de
`apps/web/src/i18n/locales/fr/` pour tout ce que l'application web dessine, et
`apps/api/src/common/errors.ts` pour les phrases que l'API renvoie. Ce sont eux qui font
autorité, pas l'anglais du site et pas l'intuition du traducteur. Une documentation qui écrirait
« positions » là où l'application affiche **Lignes** oblige le lecteur à traduire lui-même
entre les deux, ce qui est exactement le travail que la documentation existe pour lui
épargner.

La troisième colonne des tableaux n'est pas décorative : elle donne le fichier et la clé où
le terme a été lu. Elle prouve que le mot vient du produit. Si une de ces lignes contredit
l'interface d'aujourd'hui, c'est le fichier de langue qui a raison et cette ligne qui est à
corriger.

## Les pièges, avant tout le reste

Ce sont eux qui produisent les incohérences quand plusieurs personnes traduisent en
parallèle. Chacun est un cas où la correspondance n'est pas un à un.

| Le piège                                         | Ce qu'il faut savoir                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Overview**, trois fois                         | Le mot anglais désigne trois choses. L'entrée du menu de gauche, route `/`, s'affiche **Synthèse** (`common.json` `nav.dashboard`) ; le titre de cet écran est `Dashboard` et s'affiche **Tableau de bord** (`wealth.json` `dashboard.title`) ; l'onglet de l'écran du patrimoine, route `/patrimoine`, s'affiche **Vue d'ensemble** (`wealth.json` `accounts.railHome`). `your-wealth/accounts.mdx` signale déjà le piège en prose : reprenez ses mots.                                                                                                                      |
| **Analyse**, deux fois                           | Le mot anglais désigne deux choses, et le français les distingue. Le groupe du menu de gauche s'affiche **Analyser** (`common.json` `nav.section.analyse`), un infinitif comme ses deux voisins `Manage` et `Understand` ; la ligne de l'écran du patrimoine s'affiche **Analyse** (`wealth.json`). Ne les appariez pas. L'orthographe est britannique, celle de la page `your-wealth/advice.mdx` et de `advice.json` ; le `Analyzing` de ce même fichier a dérivé.                                                                                                           |
| **Operations / Transactions**                    | Un seul mot français, **Opérations**, pour deux mots anglais. L'écran s'appelle `Operations` dans le site et **Opérations** dans l'interface ; `transactions` ne survit que dans les adresses, les noms de fichiers et l'API, où il ne se traduit pas.                                                                                                                                                                                                                                                                                                                        |
| **Share / Split**                                | **Répartition** traduit les deux : `Share` est la colonne d'un tableau, `Split` est le titre de la carte. Gardez **Répartition** dans les deux cas, le contexte suffit.                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Spending / Expenses**                          | **Dépenses** pour les deux. Ne cherchez pas à les distinguer en français : le produit ne le fait pas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Type**                                         | **Type** pour une ligne ou un lot, **Nature** pour une opération du budget. Lisez l'écran dont parle la page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Tax**                                          | **Fiscalité** quand c'est l'onglet ou la vue d'un compte, **Impôt** quand c'est le champ d'une opération.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Cash**                                         | **Liquidités** dans une répartition ou un graphique, **Espèces** quand c'est le solde saisi sur un compte (« solde espèces »).                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Price**                                        | **Prix** pour un prix d'achat ou un prix unitaire, **Cours** pour la valeur de marché d'une ligne (« Cours indisponible », « Cours du … »).                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Gain**                                         | **Plus-value** dès qu'il s'agit d'un gain latent ou réalisé sur une ligne ; **Gain** seul ne subsiste que sur l'échelle d'un graphique mensuel.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Tier**                                         | **Étage** pour la pyramide des conseils, **Palier** pour les succès de la progression. Deux écrans, deux mots.                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Emergency fund / Safety cushion / safety net** | Quatre mots français pour une famille d'idées voisines, et il faut les tenir séparés. L'objet que le lecteur renseigne est le **Matelas de sécurité** (`goals.json` `cushion.title`) ; la carte qui le porte s'intitule **Votre socle** (`goals.json` `cushion.base`). Dans la pyramide des conseils, l'étage `Emergency fund` s'appelle **Épargne de précaution** et porte l'étiquette **Le coussin**, et l'étage au-dessus, `Euro funds`, porte l'étiquette **La sécurité** (`advice.json` `pyramid.levels.*`). La page `Your safety net` parle du matelas, pas de l'étage. |
| **Net worth / Wealth**                           | **Patrimoine net** est la valeur nette ; **Patrimoine** seul est le titre de l'écran que le menu ouvre sous **Comptes**. Ne les échangez pas : un écran n'est pas un chiffre.                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Correct / Repair**                             | **Corriger** pour les deux. Le produit emploie `Correct` sur un lot et `Repair` sur un solde, le français ne distingue pas.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Batch / Lot**                                  | Deux objets différents, et le français les avait collés sur un seul mot. **Lot** est la tranche datée que le produit nomme ainsi (`wealth.json` `positions.lotEdit.editTitle`) ; le paquet d'opérations qu'un appel à `/api/v1/import` porte, que l'anglais appelle _batch_, se dit **envoi**. N'écrivez jamais « lot » pour le second : un lecteur attentif croira lire le premier, et rien ne le détrompera.                                                                                                                                                                |
| **Stocks**                                       | **Actions** quand ce sont des titres, **Bourse** quand c'est une classe d'actifs dans un simulateur.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Settings**                                     | **Réglages**, jamais « Paramètres ». C'est le nom de l'écran et celui de l'onglet d'un compte.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| **Sign in**                                      | **Connexion** pour le titre de l'écran, **Se connecter** pour le bouton.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **PEA, PER, CTO**                                | Le français garde le sigle seul, sans glose : c'est le nom du produit. L'anglais peut le gloser (**Securities account** pour le CTO).                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Exotic assets**, deux fois                     | La tuile qui crée un compte s'affiche **Actifs exotiques** (`wealth.json` `add.tiles.exotic.title`) ; l'étage de la pyramide s'affiche **Placements exotiques** (`advice.json` `pyramid.levels.exotic.name`). Même anglais, deux écrans, deux français.                                                                                                                                                                                                                                                                                                                       |
| L'apostrophe                                     | Les fichiers de langue mélangent `'` et `’` (`Taux d’épargne` et `Taux d'épargne` coexistent). Le site écrit `'`. Reprenez le mot, pas son apostrophe.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Synchronise**                                  | Le site écrit `Synchronise` dans `start-here/limits.md` ; le bouton s'appelle `Sync` dans le produit et **Synchroniser** en français. Traduisez le bouton, pas la page. C'est l'anglais du site qui a dérivé, et le rattraper est un travail côté anglais.                                                                                                                                                                                                                                                                                                                    |
| Le glossaire du produit                          | Dans `learn.json`, les deux listes `glossary.list` sont triées par ordre alphabétique **de leur propre langue**. L'entrée numéro 21 anglaise et l'entrée numéro 21 française ne parlent pas de la même chose. Ne les appariez jamais par leur rang.                                                                                                                                                                                                                                                                                                                           |

## Le vocabulaire

### Les écrans

| Site (anglais)                   | Interface (français) | Lu dans                                   |
| -------------------------------- | -------------------- | ----------------------------------------- |
| Overview (menu, `/`)             | Synthèse             | `common.json` `nav.dashboard`             |
| Dashboard (titre de cet écran)   | Tableau de bord      | `wealth.json` `dashboard.title`           |
| Overview (onglet, `/patrimoine`) | Vue d'ensemble       | `wealth.json` `accounts.railHome`         |
| Your operations                  | Vos opérations       | `wealth.json` `accounts.operations.title` |
| Your lines                       | Vos lignes           | `wealth.json` `accounts.lines.title`      |
| Accounts (menu, `/patrimoine`)   | Comptes              | `common.json` `nav.accounts`              |
| Accounts (onglet d'un compte)    | Comptes              | `wealth.json` `accounts.tab.accounts`     |
| Advice                           | Conseils             | `advice.json` `title`                     |
| Goals                            | Objectifs            | `goals.json` `title`                      |
| Budget                           | Budget               | `common.json` `nav.budget`                |
| Evolution                        | Évolution            | `common.json` `nav.evolution`             |
| Performance                      | Performance          | `common.json` `nav.performance`           |
| Projections                      | Projections          | `common.json` `nav.projections`           |
| Fees                             | Frais                | `common.json` `nav.fees`                  |
| Simulators                       | Simulateurs          | `common.json` `nav.tools`                 |
| Concepts                         | Concepts             | `common.json` `nav.concepts`              |
| Learn                            | Apprendre            | `common.json` `nav.learn`                 |
| Progress                         | Progression          | `progress.json` `title`                   |
| Settings                         | Réglages             | `settings.json` `title`                   |
| Administration                   | Administration       | `common.json` `menu.admin`                |
| Investor profile                 | Profil investisseur  | `profile.json` `title`                    |

Les trois sections du menu : `Manage` → **Gérer**, `Analyse` → **Analyser**,
`Understand` → **Comprendre** (`common.json`, `nav.section.*`).

Les onglets d'un compte : `Accounts` → **Comptes**, `Lines` → **Lignes**, `Details` →
**Détails**, `Movements` → **Mouvements**, `Tax` → **Fiscalité**, `Settings` → **Réglages**,
`Properties` → **Biens** (`wealth.json`, `accounts.tab.*`).

Les onglets des réglages : `You` → **Vous**, `Appearance` → **Apparence**, `Categories` →
**Catégories**, `Security` → **Sécurité**, `Access` → **Accès**, `Data` → **Données**,
`About` → **À propos** (`settings.json`, `tabs.*`).

### Les familles de comptes

Ce sont les tuiles que le lecteur choisit pour créer un compte, et elles se citent mot pour
mot. Toutes dans `wealth.json`, `add.tiles.*.title`.

| Site (anglais)      | Interface (français) | Clé               |
| ------------------- | -------------------- | ----------------- |
| Current accounts    | Comptes courants     | `checking`        |
| Savings accounts    | Livrets              | `savings`         |
| PEA                 | PEA                  | `pea`             |
| Life insurance      | Assurance-vie        | `av`              |
| Securities account  | Compte-titres        | `cto`             |
| Employee savings    | Épargne salariale    | `employeeSavings` |
| Loans / liabilities | Prêts / passifs      | `loan`            |
| Stocks & funds      | Actions & fonds      | `securities`      |
| Crypto              | Crypto               | `crypto`          |
| Crypto wallet       | Portefeuille crypto  | `cryptoWallet`    |
| Crowdlending        | Crowdlending         | `crowdlending`    |
| Startups & SMEs     | Startups & PME       | `startups`        |
| Real estate         | Immobilier           | `realEstate`      |
| Paper real estate   | Pierre-papier        | `scpi`            |
| Precious metals     | Métaux précieux      | `metals`          |
| Exotic assets       | Actifs exotiques     | `exotic`          |

Les six étages de la pyramide des conseils (`advice.json`, `pyramid.levels.*`, chacun avec
un `name` et un `tag`) : `Main residence` / `The foundation` → **Résidence principale** /
**Le socle** ; `Emergency fund` / `The cushion` → **Épargne de précaution** / **Le coussin** ;
`Euro funds (life insurance)` / `The safety net` → **Fonds euros (assurance-vie)** / **La
sécurité** ; `Equities & funds` / `The engine` → **Actions & fonds** / **Le moteur** ;
`Income real estate` / `The income` → **Immobilier de rendement** / **Les revenus** ;
`Exotic assets` / `The peak` → **Placements exotiques** / **Le sommet**.

### Les objets que le lecteur manipule

| Site (anglais)      | Interface (français)    | Lu dans                                       |
| ------------------- | ----------------------- | --------------------------------------------- |
| Account             | Compte                  | `fees.json` `byAccount.account`               |
| Line / holding      | Ligne                   | `wealth.json` `accounts.tab.lines`            |
| Top holdings        | Principales lignes      | `wealth.json` `positions.topHoldings`         |
| Lot                 | Lot                     | `wealth.json` `positions.lotEdit.editTitle`   |
| Order               | Ordre                   | `wealth.json` `accounts.movements.order.save` |
| Movements           | Mouvements              | `wealth.json` `accounts.tab.movements`        |
| Operations          | Opérations              | `fees.json` `platform.operations`             |
| Balance             | Solde                   | `wealth.json` `accounts.balanceTitle`         |
| Cash balance        | Solde espèces           | `wealth.json` `accounts.cash.amount`          |
| Category            | Catégorie               | `pages.json` `transactions.filters.category`  |
| Categorization rule | Règle de catégorisation | `settings.json` `categories.rules.title`      |
| Goal                | Objectif                | `goals.json` `title`                          |
| Safety cushion      | Matelas de sécurité     | `goals.json` `cushion.title`                  |
| Milestone           | Jalon                   | `analytics.json` `projections.milestone`      |
| Achievement         | Succès                  | `progress.json` `toast.title_one`             |
| Property            | Bien                    | `wealth.json` `accounts.tab.properties`       |
| Loan                | Prêt                    | `realEstate.json` `edit.loanTitle`            |
| API key             | Clé API                 | `settings.json` `admin.colKeys`               |
| API access keys     | Clés d'accès API        | `settings.json` `apiKeys.title`               |
| Recovery code       | Code de récupération    | `auth.json` `field.recoveryCode`              |
| Passphrase          | Phrase de passe         | `settings.json` `data.passphraseLabel`        |
| Label               | Libellé                 | `pages.json` `transactions.form.label`        |
| Note                | Note                    | `pages.json` `transactions.form.note`         |
| Institution         | Établissement           | `realEstate.json` `edit.institution`          |
| Currency            | Devise                  | `wealth.json` `accounts.sheet.currency`       |
| Quantity            | Quantité                | `wealth.json` `addCrypto.quantity`            |

Les natures d'opération se citent telles quelles (`pages.json`, `transactions.type.*`) :
`Debit` → **Débit**, `Credit` → **Crédit**, `Buy` → **Achat**, `Sell` → **Vente**,
`Dividend` → **Dividende**, `Interest` → **Intérêts**, `Fee` → **Frais**, `Transfer` →
**Virement**.

### Les actions

Ce sont des libellés de boutons : une page qui dit au lecteur de cliquer doit employer le
mot qu'il voit sur le bouton.

| Site (anglais)   | Interface (français) | Lu dans                                                 |
| ---------------- | -------------------- | ------------------------------------------------------- |
| Add              | Ajouter              | `settings.json` `categories.add`                        |
| Edit             | Modifier             | `wealth.json` `accounts.sheet.edit`                     |
| Save             | Enregistrer          | `wealth.json` `save`                                    |
| Cancel           | Annuler              | `wealth.json` `cancel`                                  |
| Delete           | Supprimer            | `wealth.json` `accounts.manage.delete`                  |
| Correct          | Corriger             | `wealth.json` `accounts.movements.correctLot`           |
| Archive          | Archiver             | `wealth.json` `accounts.manage.archive`                 |
| Sync             | Synchroniser         | `wealth.json` `accounts.manage.sync`                    |
| Update           | Mettre à jour        | `wealth.json` `accounts.cap.update`                     |
| Refresh          | Rafraîchir           | `wealth.json` `freshness.refresh`                       |
| Search           | Rechercher           | `wealth.json` `accounts.assets.search`                  |
| Copy             | Copier               | `settings.json` `apiKeys.copy`                          |
| Close            | Fermer               | `progress.json` `toast.close`                           |
| Confirm          | Confirmer            | `settings.json` `password.confirm`                      |
| Show / Hide      | Afficher / Masquer   | `analytics.json` `insights.show`, `insights.hide`       |
| Enable / Disable | Activer / Désactiver | `settings.json` `twoFactor.enable`, `twoFactor.disable` |
| Export my data   | Exporter mes données | `settings.json` `data.export`                           |
| Import a file    | Importer un fichier  | `settings.json` `data.import`                           |
| Record an order  | Enregistrer un ordre | `wealth.json` `accounts.movements.order.open`           |
| Log out          | Se déconnecter       | `common.json` `menu.logout`                             |

### Les mots de la finance

Voici les mots que le site emploie. Ceux marqués « glossaire » viennent du glossaire
intégré au produit, soixante entrées sous `learn.json` `glossary.list[].term` ; les autres
d'un écran. Un terme de finance absent d'ici se cherche d'abord dans ce glossaire.

| Site (anglais)                        | Interface (français)                   | Lu dans                                                       |
| ------------------------------------- | -------------------------------------- | ------------------------------------------------------------- |
| Unrealized gain                       | Plus-value latente                     | `wealth.json` `positions.summaryUnrealized`                   |
| Unrealized gain on your envelopes     | Plus-value latente des enveloppes      | `wealth.json` `perf.unrealizedGain.label`                     |
| Realized gain                         | Plus-value réalisée                    | `wealth.json` `positions.summaryRealized`                     |
| Capital loss                          | Moins-value                            | `learn.json` glossaire                                        |
| Average cost                          | PRU                                    | `learn.json` glossaire                                        |
| Invested                              | Investi                                | `wealth.json` `perf.invested.label`                           |
| Net worth / Gross worth               | Patrimoine net / Patrimoine brut       | `wealth.json` `netWorth.net`, `netWorth.gross`                |
| TWR (time-weighted return)            | TWR (rendement pondéré par le temps)   | `learn.json` glossaire                                        |
| IRR (internal rate of return)         | TRI (taux de rendement interne)        | `learn.json` glossaire                                        |
| Total return                          | Dividendes réinvestis                  | `learn.json` glossaire                                        |
| Real return                           | Rendement réel                         | `learn.json` glossaire                                        |
| Drawdown                              | Drawdown                               | `learn.json` glossaire                                        |
| Volatility                            | Volatilité                             | `learn.json` glossaire                                        |
| Rebalancing                           | Rééquilibrage                          | `learn.json` glossaire                                        |
| Allocation                            | Allocation                             | `wealth.json` `allocation.title`                              |
| Ongoing charges                       | Frais courants                         | `wealth.json` `accounts.analysis.fees.title`                  |
| TER / ongoing charge                  | TER / frais courants                   | `learn.json` glossaire                                        |
| Entry load                            | Droits d'entrée                        | `learn.json` glossaire                                        |
| Transfer duty                         | Droits de mutation                     | `learn.json` glossaire                                        |
| Tracking difference                   | Écart de suivi                         | `learn.json` glossaire                                        |
| Market-cap weighted index             | Indice pondéré par les capitalisations | `learn.json` glossaire                                        |
| Net asset value                       | Valeur liquidative                     | `learn.json` glossaire                                        |
| Flat tax                              | PFU / flat tax                         | `learn.json` glossaire                                        |
| Social levies                         | Prélèvements sociaux                   | `learn.json` glossaire                                        |
| Marginal tax rate                     | Taux marginal d'imposition             | `learn.json` glossaire                                        |
| Holding period allowance              | Abattement pour durée de détention     | `learn.json` glossaire                                        |
| Taxable event                         | Fait générateur                        | `learn.json` glossaire                                        |
| Real estate wealth tax (IFI)          | Impôt sur la fortune immobilière (IFI) | `learn.json` glossaire                                        |
| Withdrawal rate                       | Taux de retrait                        | `tools.json` `sim.field.withdrawal`                           |
| Savings rate                          | Taux d'épargne                         | `pages.json` `budget.trends.savingsRate`                      |
| Effort ratio (debt to income)         | Taux d'effort                          | `learn.json` glossaire                                        |
| Risk-free rate                        | Taux sans risque                       | `learn.json` glossaire                                        |
| Risk premium                          | Prime de risque                        | `learn.json` glossaire                                        |
| Policy rate                           | Taux directeur                         | `learn.json` glossaire                                        |
| Annual percentage rate (APR)          | Taux annuel effectif global (TAEG)     | `learn.json` glossaire                                        |
| Compound interest                     | Intérêts composés                      | `learn.json` glossaire                                        |
| Leverage                              | Effet de levier                        | `learn.json` glossaire                                        |
| Sequence risk                         | Risque de séquence                     | `learn.json` glossaire                                        |
| Counterparty risk                     | Risque de contrepartie                 | `learn.json` glossaire                                        |
| Yield curve                           | Courbe des taux                        | `learn.json` glossaire                                        |
| Bond                                  | Obligation                             | `learn.json` glossaire                                        |
| Duration                              | Duration                               | `learn.json` glossaire                                        |
| Dividend                              | Dividende                              | `learn.json` glossaire                                        |
| Deposit guarantee                     | Garantie des dépôts                    | `learn.json` glossaire                                        |
| Regulated passbook account            | Livret réglementé                      | `learn.json` glossaire                                        |
| Precautionary reserve                 | Réserve de précaution                  | `learn.json` glossaire                                        |
| Euro fund / unit-linked               | Fonds euro / UC                        | `learn.json` glossaire                                        |
| Beneficiary clause                    | Clause bénéficiaire                    | `learn.json` glossaire                                        |
| Surrender (life insurance withdrawal) | Rachat (assurance vie)                 | `learn.json` glossaire                                        |
| Split ownership                       | Démembrement de propriété              | `learn.json` glossaire                                        |
| Micro-BIC (furnished lettings)        | Micro-BIC (location meublée)           | `learn.json` glossaire                                        |
| Revenus fonciers                      | Revenus fonciers (micro-foncier)       | `learn.json` glossaire                                        |
| Recovery phrase                       | Phrase de récupération                 | `learn.json` glossaire                                        |
| Distributed ledger                    | Registre distribué                     | `learn.json` glossaire                                        |
| Currency pegged token (stablecoin)    | Jeton indexé sur une devise            | `learn.json` glossaire                                        |
| DCA (regular investing)               | DCA (investissement régulier)          | `learn.json` glossaire                                        |
| Lump sum                              | Lump sum                               | `learn.json` glossaire                                        |
| FIRE                                  | FIRE                                   | `learn.json` glossaire                                        |
| ETF                                   | ETF                                    | `learn.json` glossaire                                        |
| Securities                            | Titres                                 | `analytics.json` `evolution.portfolio.securities`             |
| Contributions                         | Versements                             | `tools.json` `common.contributions`                           |
| Net withdrawal                        | Retrait net                            | `analytics.json` `evolution.contrib.withdrawal`               |
| Income / Expenses                     | Revenus / Dépenses                     | `pages.json` `budget.trends.income`, `budget.trends.expenses` |
| Two-factor authentication (2FA)       | Double authentification (2FA)          | `settings.json` `twoFactor.title`                             |

Un mot du produit à reprendre tel quel même s'il surprend : **Dividendes réinvestis**
traduit `Total return` dans le glossaire français. Si le mainteneur le corrige dans
`learn.json`, cette ligne est à reprendre.

### Les messages d'erreur

Les phrases que l'API renvoie ne sont pas dans les fichiers de langue : elles sont dans
`apps/api/src/common/errors.ts`, qui porte les deux langues côte à côte sous une même clé,
et `common/user-facing-text.test.ts` refuse qu'une des deux manque. Une page qui cite un
message en anglais doit citer le français de la même clé, au caractère près, sinon le
lecteur ne retrouvera pas le texte qu'il a sous les yeux.

Les messages que le site cite aujourd'hui :

| Site (anglais)                                               | Interface (français)                                                                 | Clé                         |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ | --------------------------- |
| Too many attempts. Try again in …                            | Trop de tentatives. Réessayez dans …                                                 | `throttle.tooManyAttempts`  |
| Registration is closed                                       | Les inscriptions sont désactivées                                                    | `auth.registrationClosed`   |
| The demonstration is read-only…                              | La démonstration est en lecture seule…                                               | `auth.demoReadOnly`         |
| Administrators only                                          | Réservé à l'administrateur                                                           | `admin.only`                |
| You cannot delete your own account here.                     | Vous ne pouvez pas supprimer votre propre compte ici.                                | `admin.cannotDeleteSelf`    |
| The last administrator cannot be deleted.                    | Impossible de supprimer le dernier administrateur.                                   | `admin.lastAdmin`           |
| This file is too large to be sent in one go (25 MB at most)… | Ce fichier est trop volumineux pour être envoyé d'un seul tenant (25 Mo au maximum)… | `body.tooLarge`             |
| The passphrase is … at the shortest.                         | La phrase de passe fait … au minimum.                                                | `backup.passphraseTooShort` |
| The passphrase is … at the longest.                          | La phrase de passe fait … au maximum.                                                | `backup.passphraseTooLong`  |

Notez `25 MB` qui devient `25 Mo` : les abréviations d'unités se traduisent, et la phrase
française est la seule référence pour savoir comment.

### Ce qui ne change pas d'une langue à l'autre

Trois ensembles de mots sont déjà français dans l'application anglaise. Les rencontrer dans
une page anglaise n'est pas une erreur, et les traduire en serait une.

**L'arbre des catégories par défaut.** Les dix-neuf familles (`Logement`, `Revenus`,
`Remboursements`, `Épargne et placements`, `Mouvements internes`, et les autres) sont des
données, pas des libellés d'interface : elles sont écrites une fois dans
`apps/api/src/categories/default-taxonomy.ts` et posées telles quelles dans le compte d'un
lecteur anglophone. Le site anglais les cite déjà en français. Reprenez-les au caractère
près, y compris dans une phrase française.

**Les puces de période.** `1J`, `7J`, `1M`, `3M`, `6M`, `YTD`, `1A`, `Tout` sont codées en
dur dans les composants, hors des fichiers de langue, et ne changent pas avec la langue
choisie. Seule `Custom` est traduite, en **Perso** (`pages.json` `budget.window.custom`).

**Les adresses de l'application.** `/patrimoine`, `/operations`, `/lignes` : les adresses
que sert l'application web sont françaises dans les deux langues. Ne les confondez pas avec
les adresses du site de documentation, qui restent anglaises. Une page qui cite les deux
cite donc `/docs/your-wealth/holdings/` pour elle-même et `/lignes` pour l'écran dont
elle parle.

## Termes sans équivalent dans le produit

Ces mots du site ne désignent rien que l'interface nomme : ils parlent de l'installation,
de l'exploitation ou du dépôt, pas d'un écran. Le mainteneur tranche, ou le traducteur suit
la proposition.

| Terme du site | Proposition        | Pourquoi                                                                                                                                                                                                         |
| ------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| self-hosted   | auto-hébergé       | Déjà employé par la vitrine française (`docs/src/components/vitrine/copy.ts`), donc décidé de fait.                                                                                                              |
| instance      | instance           | Le mot apparaît une fois dans l'interface, en français, dans `settings.json` `admin.usersDescription`. Déjà décidé.                                                                                              |
| backup        | sauvegarde         | Le produit ne nomme jamais ses sauvegardes : elles sont une procédure d'exploitation, pas une fonctionnalité.                                                                                                    |
| dump          | dump               | C'est la sortie de `pg_dump`, nommée par l'outil. Le traduire ferait perdre le lien avec la commande.                                                                                                            |
| restore       | restauration       | Même famille que « sauvegarde ». L'export de l'application, lui, garde **Importer un fichier**, qui est un bouton.                                                                                               |
| snapshot      | point d'historique | L'interface parle de **points d'historique** (`wealth.json` `freshness.backfillDone_other`) pour la même chose.                                                                                                  |
| backfill      | rattrapage         | `wealth.json` `freshness.backfill` affiche **Relancer le rattrapage** ; le site n'emploie pas encore le mot anglais.                                                                                             |
| reverse proxy | reverse proxy      | Terme d'exploitation, pas de produit. Le traduire en « mandataire inverse » rendrait la page introuvable par recherche.                                                                                          |
| seed          | jeu de départ      | Ne concerne que les données de démonstration ; aucun écran ne les nomme.                                                                                                                                         |
| batch         | envoi              | Le paquet d'opérations qu'un appel à `/api/v1/import` porte. Aucun écran ne le nomme, et « lot » est déjà pris par la tranche datée : voyez le piège plus haut.                                                  |
| statement     | relevé             | `Import statements` : le fichier que la banque fournit. Le produit ne nomme que le bouton **Importer un fichier**.                                                                                               |
| scope         | portée             | Ce qu'une clé API ouvre. L'interface ne nomme que les deux groupes, **Lecture** et **Écriture**.                                                                                                                 |
| sealed export | export scellé      | L'interface dit **Avec phrase de passe** (`settings.json` `data.sealedTitle`), qui est une description, pas un nom.                                                                                              |
| sign-up       | inscription        | L'écran d'administration dit **Inscriptions ouvertes** (`settings.json` `admin.registrationTitle`), d'où le nom.                                                                                                 |
| drill         | répétition         | `administration/backup-drill.mdx` appelle « the drill » la restauration d'essai. Le titre de la page, `Testing a backup`, dit déjà la chose ; employez-le et gardez « répétition » pour la phrase qui y renvoie. |
| ladder        | échelle            | L'interface n'a pas de mot pour l'empilement des jalons, mais elle en nomme le support : **Tous les jalons de l'échelle** (`analytics.json` `projections.leg.allPassed`). « Rung » devient **barreau**.          |
| migration     | migration          | Terme de base de données, nommé par Prisma. Le produit ne les montre jamais.                                                                                                                                     |
| schema        | schéma             | Idem : `schema.prisma` ne se traduit pas, la phrase autour si.                                                                                                                                                   |
| cookie        | cookie             | Mot courant en français et nom technique de la chose. Ne dites pas « témoin ».                                                                                                                                   |
| rate limit    | limite de débit    | L'application ne dit que le refus : **Trop de tentatives…**. La limite elle-même n'a pas de nom à l'écran.                                                                                                       |

## Les règles de rédaction française

**Les adresses restent anglaises.** `/fr/docs/your-wealth/holdings/` est l'adresse
française de la page des lignes. Le segment `/fr/` est le seul ajout. C'est la structure
du site, elle ne se traduit pas, et une adresse traduite casserait les liens entre les deux
langues ainsi que les renvois écrits dans le code. Les noms de fichiers sous
`docs/src/content/docs/fr/docs/` reprennent exactement ceux de leur original anglais :
`holdings.mdx` reste `holdings.mdx`.

**La typographie française s'applique.** Espace insécable avant `:`, `;`, `?` et `!`, et
à l'intérieur des guillemets français « … ». L'espace insécable s'écrit tel quel dans le
fichier, c'est un caractère (U+00A0) ; ne le remplacez pas par une entité HTML, et vérifiez
qu'il a survécu au copier-coller, puisque rien ne le distingue d'une espace ordinaire à
l'œil.

Une citation d'un message du produit garde en revanche l'espace qu'il écrit vraiment,
sans quoi elle ne serait plus une citation : l'application écrit U+202F, l'espace
insécable fine, devant ses deux-points. Les deux caractères sont donc attendus sur le
site, chacun à sa place.

`apps/api/src/common/french-spacing.test.ts` tient la règle sur les deux moitiés : il
refuse une espace ordinaire devant `:`, `;`, `?`, `!` et à l'intérieur des guillemets
sur une page française, et il refuse aussi une espace insécable sur une page anglaise.
La seule page française qu'il ne lit pas est `fr/docs/automation/api-reference.md`, qui
est engendrée et anglaise sous sa note d'ouverture.

**Ce qui ne se traduit jamais.** Les noms de fichiers, les commandes, les variables
d'environnement, les chemins, les identifiants, les noms de tables et de colonnes, les
clés de traduction, les en-têtes HTTP et les routes de l'API. Un lecteur francophone tape
`DATABASE_URL` comme tout le monde. La règle vaut aussi à l'intérieur d'une phrase : on
traduit la phrase autour de l'identifiant, pas l'identifiant.

**Les titres restent courts.** Deux à quatre mots, comme en anglais. `Taking backups`
devient « Sauvegarder », pas « Comment prendre des sauvegardes de son instance ». Un titre
long déborde dans la barre latérale et déséquilibre la liste.

**Chaque page garde une description.** Le `description:` du frontmatter se traduit comme le
reste : il alimente la balise de description de la page et l'aperçu des moteurs de
recherche. Une page française qui garde la description anglaise se présente en anglais dans
les résultats.

**Les libellés de la barre latérale se traduisent dans `astro.config.mjs`**, pas dans les
pages : les dix sections y sont écrites en anglais, et Starlight attend leur version
française dans un champ `translations` à côté de chaque `label`. Tant que ce champ n'existe
pas, un lecteur français voit un sommaire anglais au-dessus de pages françaises.

## La fraîcheur des traductions

`pnpm translations` dit quelles pages ont pris du retard. Il lit la date du dernier commit
qui a touché chaque page anglaise, celle du dernier commit qui a touché sa traduction, et
les compare :

```sh
pnpm translations          # le rapport
pnpm translations:check    # sort en erreur s'il reste quelque chose à faire
```

Il classe chaque page en **à jour**, **en retard**, **pas encore traduite** ou
**orpheline**. Orpheline veut dire : une page française dont l'original anglais a été
renommé ou supprimé, donc servie et parlant de rien.

Il ne lit que `src/content/docs`, donc quatre pages du site lui échappent : les quatre
pages d'erreur, qui ont quitté la collection pour que deux routes cessent de se disputer
`/404` (le fichier anglais dit pourquoi). Elles vont par paires, et chaque paire se relit
d'un coup :

- `src/pages/docs/404.astro` et `src/pages/fr/docs/404.astro`, celles de la documentation,
  dont le texte tient en trois phrases dans le fichier lui-même ;
- `src/pages/404.astro` et `src/pages/fr/404.astro`, celles de la vitrine, dont les phrases
  sont dans `src/components/vitrine/copy.ts` sous `notFound`, comme le reste de la vitrine
  — et là une phrase française manquante est une erreur de type, pas une page à relire.

C'est un rapport et pas un test, délibérément. Un test deviendrait rouge sur le commit qui
améliore une page anglaise, c'est-à-dire sur le commit qui n'a rien fait de mal, et il le
resterait jusqu'à ce que quelqu'un traduise. Une barrière qui se déclenche sur le geste
correct est une barrière qu'on apprend à contourner. `--check` existe pour qui voudrait en
faire une étape de CI un jour ; la commande ordinaire sort toujours à zéro.

Ce que la date du commit mesure est une approximation, et elle le sait : un commit qui
reformate une page anglaise sans en changer une phrase marque sa traduction en retard, et
un commit qui touche les deux d'un coup ne marque rien. Les deux erreurs sont bon marché.
Ce que la méthode ne peut pas manquer, c'est le cas cher : une page anglaise corrigée il y
a trois semaines et dont personne n'est revenu traduire la version française.

import type { Locale } from '@badlen/shared';
import { currentLocale } from './request-locale';

/**
 * Every message the API can put in front of a user, in both languages. Gathered here so a
 * missing translation is a type error rather than a surprise in production.
 */
const FR = {
  // Authentication and sessions
  'auth.missingAccessToken': "Jeton d'accès manquant",
  'auth.invalidAccessToken': "Jeton d'accès invalide",
  'auth.missingRefreshToken': 'Jeton de rafraîchissement manquant',
  'auth.invalidRefreshToken': 'Jeton de rafraîchissement invalide',
  'auth.identityTaken': 'Email ou identifiant déjà utilisé',
  'auth.invalidCredentials': 'Identifiants invalides',
  'auth.wrongPassword': 'Mot de passe incorrect',
  'request.crossSite': "Cette demande vient d'une page d'un autre site\u202f: elle est refusée.",
  'request.notAnObject': 'Cette demande attend un objet, pas une liste.',
  'request.hostNotAllowed':
    "Cette instance ne répond pas sous ce nom. S'il est le vôtre, ajoutez-le à ALLOWED_HOSTS.",
  'request.tooLarge': 'Cette demande compte trop de champs ou les imbrique trop profondément.',
  'auth.wrongCurrentPassword': 'Mot de passe actuel incorrect',
  'auth.resetLinkInvalid': 'Lien invalide ou expiré',
  'auth.emailLinkInvalid': 'Lien de confirmation invalide ou expiré',
  'auth.registrationClosed': 'Les inscriptions sont désactivées',
  'auth.noDemoAccount': 'Aucun compte de démonstration',
  'auth.demoDisabled': 'La démonstration est désactivée',
  'auth.demoCannotBeDeleted': 'Le compte de démonstration ne peut pas être supprimé',
  /** A weak password's advice, the same whatever the pattern; the fallback when none is named. */
  'auth.passwordGuessable': 'Ce mot de passe se devine trop vite.',
  'auth.lastAdminSelfDelete':
    "Vous êtes le dernier administrateur\u202f: nommez un autre utilisateur administrateur depuis l'onglet Administration avant de supprimer votre compte.",
  'auth.totpAlreadyEnabled': '2FA déjà active',
  'auth.totpNoPendingSetup': 'Aucune configuration 2FA en attente',
  'auth.totpSetupChanged':
    "La configuration 2FA a changé pendant la confirmation, par exemple dans un autre onglet : recommencez l'activation.",
  'auth.totpNotEnabled': "2FA n'est pas active",
  'auth.invalidCode': 'Code invalide',
  'auth.codeSpent':
    "Ce code vient d'être utilisé\u202f: attendez le suivant dans votre application.",
  'auth.codeRequired': 'Code requis',
  // The stored secret no longer decrypts, so the code may be right; the server accepts the password instead.
  'auth.totpSecretUnreadable':
    'Le secret de double authentification enregistré est illisible\u202f: il a été chiffré avec une autre clé de chiffrement que celle de cette instance. Aucun code ne peut plus être vérifié; saisissez votre mot de passe pour désactiver la double authentification.',
  // One sentence: only unspent codes' hashes are kept, so a spent code cannot be told from a wrong one.
  'auth.recoveryCodeSpent': 'Code de récupération inconnu ou déjà utilisé',
  'auth.sessionNotFound': 'Session introuvable',
  // A well-signed token whose row is gone (restored backup, rebuilt database): a session that is over.
  'auth.sessionUserGone': 'Votre session ne correspond à aucun compte\u202f: reconnectez-vous.',

  // What the sign-up and password forms refuse; those quoting a length live under PARAMETERIZED.
  'auth.emailInvalid': 'Adresse email invalide',
  'auth.usernameFormat': "L'identifiant n'accepte que lettres, chiffres, point, tiret bas et tiret",
  'auth.identifierNotText': "L'identifiant se transmet en texte.",
  'auth.usernameNotText': "L'identifiant se transmet en texte.",
  'auth.passwordNotText': 'Le mot de passe se transmet en texte.',
  'auth.currentPasswordNotText': 'Le mot de passe actuel se transmet en texte.',
  'auth.codeNotText': 'Le code se transmet en texte.',
  'auth.recoveryCodeNotText': 'Le code de récupération se transmet en texte.',
  'auth.rememberMeNotBoolean': 'L\'option "rester connecté" se transmet en booléen.',
  'auth.firstNameNotText': 'Le prénom se transmet en texte.',
  'auth.lastNameNotText': 'Le nom se transmet en texte.',
  'auth.resetTokenNotText': 'Le jeton de réinitialisation se transmet en texte.',

  // Display preferences (PATCH /auth/me/preferences).
  'preferences.skinNotText': 'La palette se transmet en texte.',
  'preferences.skinFormat':
    "L'identifiant de palette n'accepte que des minuscules, des chiffres et le tiret.",
  'preferences.hiddenTilesNotArray': 'Les tuiles masquées se transmettent en liste.',
  'preferences.hiddenTileNotText': 'Chaque tuile masquée se nomme en texte.',
  'preferences.hiddenTimelineNotArray': 'Les repères masqués se transmettent en liste.',
  'preferences.hiddenTimelineKeyNotText': 'Chaque repère masqué se nomme en texte.',
  'preferences.dismissedSuggestionsNotArray': 'Les suggestions écartées se transmettent en liste.',
  'preferences.dismissedSuggestionNotText': 'Chaque suggestion écartée se nomme en texte.',
  'preferences.dismissedRecurringNotArray':
    'Les dépenses écartées des récurrentes se transmettent en liste.',
  'preferences.dismissedRecurringNotText':
    'Chaque dépense écartée des récurrentes se nomme en texte.',
  'preferences.sidebarCollapsedNotBoolean': "L'état du menu se transmet en booléen.",
  'preferences.amountsHiddenNotBoolean': 'Le masquage des montants se transmet en booléen.',
  'preferences.overviewSplitNotWhole':
    'La part de la courbe dans la synthèse se transmet en pourcentage entier.',
  'preferences.whatsNewSeenNotText': 'La dernière version des nouveautés lue se transmet en texte.',
  'preferences.whatsNewSeenFormat':
    "La dernière version des nouveautés lue s'écrit comme un numéro de version, par exemple 0.2.0.",

  // Administration
  'admin.only': "Réservé à l'administrateur",
  'admin.registrationEnabledNotBoolean': "L'ouverture des inscriptions se transmet en booléen.",
  'admin.cannotDeleteSelf': 'Vous ne pouvez pas supprimer votre propre compte ici.',
  'admin.lastAdmin': 'Impossible de supprimer le dernier administrateur.',
  'admin.cannotChangeOwnRole': 'Vous ne pouvez pas changer votre propre rôle.',
  'admin.lastAdminDemote': 'Le dernier administrateur ne peut pas redevenir simple utilisateur.',
  'admin.demoRoleFixed': 'Le compte de démonstration ne change pas de rôle.',
  'quotes.keyNotText': 'Le titre se désigne par la clé de sa ligne, en texte.',
  'quotes.notFound': 'Plus personne ne détient ce titre.',
  'quotes.symbolFormat':
    'Un symbole ne prend que des lettres, des chiffres, le point, le tiret, ^ et =.',
  'quotes.symbolNeedsIsin': 'Seul un titre coté désigné par son ISIN prend un symbole forcé.',
  'quotes.manualNeedsNoSource':
    "Ce titre a une source\u202f: un cours saisi à la main serait remplacé. Retirez d'abord son symbole.",
  'quotes.dateFormat': "La date du cours s'écrit au format AAAA-MM-JJ.",
  'quotes.pricePositive': 'Un cours est strictement positif.',
  'user.notFound': 'Utilisateur introuvable',

  // Accounts, holdings and positions
  'account.notFound': 'Compte introuvable',
  'account.archived': 'Ce compte est archivé : réactivez-le pour y saisir quelque chose.',
  /** A day-shaped string that is not a day: `new Date` silently rolls `2026-02-31` to 3 March. */
  'date.notADay': "Ce jour n'existe pas au calendrier.",
  'account.cryptoNeedsAddress': 'Un compte crypto nécessite une chaîne et une adresse',
  'account.addressNeedsRead':
    'Créer un portefeuille avec une adresse demande une clé qui lit les comptes (accounts:read)\u202f: sans elle, la réponse dirait si cette adresse est déjà suivie.',
  'account.openedAtInTheFuture': 'Cette date ne peut pas être dans le futur.',
  'account.openedAtNotADay': "Ce jour n'existe pas au calendrier.",
  'account.platformFeeTwoUnits':
    'Les frais de plateforme par an sont en euros ou en pourcentage, pas les deux.',
  'account.notSyncableWallet': "Ce compte n'est pas un portefeuille crypto synchronisable",
  'holding.notFound': 'Ligne introuvable',
  'holding.quantityZero': 'Une quantité nulle ne se garde pas\u202f: supprimez la ligne',
  'holding.entryDayNeedsRead':
    "Une clé qui ne lit pas les lignes (positions:read) doit envoyer l'entryDate de chaque achat\u202f: sans elle, la réponse dirait si le compte détient déjà ce titre.",
  'holding.occurrenceNeedsRead':
    "Un rang d'achat au-delà du premier demande une clé qui lit les lignes (positions:read)\u202f: sans elle, la réponse dirait combien de lignes le compte détient.",
  // A line with lots reads these figures from them, so a typed one would have no effect.
  'holding.quantityFromLots':
    'La quantité de cette ligne se déduit de ses lots datés\u202f: corrigez le lot concerné.',
  'holding.costBasisFromLots':
    'Le montant investi de cette ligne se déduit de ses lots datés\u202f: corrigez le lot concerné.',
  'holding.feesFromLots':
    'Les frais de cette ligne se déduisent de ses lots datés\u202f: corrigez les frais du lot concerné.',
  'lot.notFound': 'Lot introuvable',
  'lot.quantityZero': "Un lot de quantité nulle n'enregistre rien\u202f: indiquez une quantité",
  'lot.oversold':
    "Ces lots vendraient un jour plus que la ligne n'a acheté jusque-là\u202f: vérifiez la quantité et la date, ou saisissez l'achat correspondant.",
  'lot.stillOnALine':
    'Cet ordre est sur une ligne\u202f: supprimez-le depuis la ligne, qui vérifie ses ventes.',
  'lot.twoLines':
    "Ce titre est sur deux lignes de ce compte\u202f: regroupez-les d'abord en une seule, puis saisissez l'ordre.",
  'holding.lineHasLots':
    'Ce titre a déjà des ordres sur ce compte\u202f: saisissez cet achat comme un ordre de la ligne existante.',
  'balance.notFound': 'Solde introuvable',
  'balance.dateTaken': 'Un solde existe déjà à cette date sur ce compte',
  'transaction.notFound': 'Opération introuvable',
  // Refused: keeping either filter in silence answers a question nobody asked.
  'transaction.categoryFilterConflict':
    'Choisissez une catégorie ou les opérations sans catégorie, pas les deux',
  'period.reversed': 'La fin de la période précède son début',

  // Categories and rules
  'category.invalid': 'Catégorie invalide',
  'category.notFound': 'Catégorie introuvable',
  'category.duplicate': 'Une catégorie porte déjà ce nom au même niveau',
  'category.parentInvalid': 'Catégorie parente invalide',
  'category.moveToInvalid': 'Catégorie de destination invalide',
  'category.depthLimit': 'Sous-catégorie sur 2 niveaux maximum',
  'rule.emptyPattern': 'Motif vide',
  'rule.notFound': 'Règle introuvable',

  // Import
  'import.noClaudeKey': 'Aucune clé Claude configurée (voir Réglages)',
  'import.badFormat': 'Opérations au mauvais format (schéma canonique attendu)',
  /** Ends every batch refusal: a refused batch writes nothing, so the caller corrects and resends. */
  'import.nothingWritten': "Rien n'a été écrit\u202f: corrigez ces lignes et renvoyez le lot.",

  // Restore (POST /data/import). Reasons a restore states instead of dropping in silence.
  'restore.notAFile': "Le fichier n'est pas un export Badlen",
  'restore.legacyFile':
    "Fichier de version 1\u202f: il ne portait ni le profil investisseur, ni les préférences d'affichage, " +
    'ni le détail des comptes ajouté depuis, ni les ordres, ni les suppressions, ni les tables dérivées. ' +
    "Rien n'a été écarté, il n'y avait rien.",
  'restore.v2File':
    'Fichier de version 2\u202f: il ne portait ni les frais courants des lignes détenues, ni les frais et ' +
    "taxes des opérations, ni le TER des supports, ni l'empreinte des opérations, ni les règles de " +
    "catégorisation, ni l'avancement dans le cours. Rien n'a été écarté, il n'y avait rien.",
  'restore.sharedAccountName':
    'Plusieurs comptes portent le même nom. Chacun a bien été restauré avec ses soldes et ses ' +
    'opérations, mais ce fichier ne désigne un compte que par son nom\u202f: les objectifs, ' +
    'événements et prêts liés à ce nom ont été rattachés au premier compte qui le porte.',
  'restore.v3File':
    'Fichier de version 3\u202f: les supports y voyageaient à travers les lignes détenues et les ordres ' +
    "qui les nommaient, donc un support que plus rien ne détient n'y figure pas, ni son TER saisi à " +
    "la main, ni son historique de cours. Rien n'a été écarté, il n'y avait rien.",
  'restore.neverCarried':
    "Un export ne porte jamais les clés d'API\u202f: une restauration n'en rend aucune, et il " +
    'faut créer une nouvelle clé pour le client qui utilisait la précédente.',
  'restore.plainFileNoSecrets':
    "Fichier non chiffré\u202f: il ne porte donc aucune clé d'API de fournisseur. Un export chiffré " +
    'par phrase de passe les porte, et lui seul. Vos adresses de portefeuille, elles, ne sont ' +
    'pas des secrets stockés\u202f: elles voyagent en clair avec vos comptes, dans les deux fichiers.',
  'restore.secretsInPlainFile':
    "Ce fichier n'est pas chiffré et porte pourtant un bloc de secrets\u202f: aucune clé n'en a " +
    'été écrite. Un export de cette application ne met les clés que dans un fichier scellé, ' +
    "donc celles-ci viennent d'ailleurs, et les restaurer remplacerait les vôtres.",
  'restore.secondFactor':
    'Un export ne porte jamais le second facteur\u202f: ni son secret, ni les codes de secours, dans ' +
    "un fichier chiffré comme dans un fichier nu. Le compte restauré n'a donc pas de double " +
    'authentification, et la remettre en place demande une nouvelle inscription dans votre ' +
    "application d'authentification.",
  'restore.secretUnreadableAtExport':
    "Secret que l'instance d'origine ne savait plus déchiffrer au moment de l'export, sa " +
    'clé de chiffrement ayant changé depuis\u202f: le fichier ne le porte pas.',
  'restore.namelessSecret': 'Secret sans fournisseur ou sans valeur\u202f: rien à restaurer.',

  // Passphrase-encrypted backup (POST /data/export, POST /data/import).
  'backup.passphraseRequired':
    'Ce fichier est chiffré\u202f: sa phrase de passe est nécessaire pour le lire.',
  'backup.wrongPassphrase':
    "Phrase de passe incorrecte, ou fichier abîmé\u202f: rien n'a été restauré. Une sauvegarde " +
    "chiffrée n'a aucun autre moyen d'être ouverte.",
  'backup.unreadableEnvelope':
    "L'enveloppe chiffrée de ce fichier est illisible\u202f: elle ne déclare pas comment sa clé a " +
    'été dérivée.',
  'restore.ruleWithoutCategory':
    'Règle de catégorisation dont la catégorie ne figure ni dans le fichier ni dans la base\u202f: non restaurée.',
  'restore.ruleUnreadable':
    "Règle de catégorisation au motif vide ou trop long, ou à la priorité qui n'est pas un entier accepté\u202f: non restaurée.",
  'restore.handOverTooLong':
    "Lettre aux proches dont une partie dépasse ce que l'écran Transmission accepte\u202f: la lettre déjà enregistrée est conservée.",
  'restore.goalWithoutAccount':
    "Compte lié à un objectif et absent du fichier comme de la base\u202f: l'objectif est restauré sans lui.",
  'restore.lifeEventUnreadable':
    'Événement de parcours sans type ou sans date réelle\u202f: non restauré.',
  'restore.lifeEventWithoutAccount':
    "Compte lié à un événement et absent du fichier comme de la base\u202f: l'événement est restauré sans lui.",
  'restore.personalFile':
    'Export "personal"\u202f: les points d\'historique du patrimoine, l\'historique des cours et les ' +
    'succès n\'y figurent pas. Ils se recalculent, un export "full" les porte.',
  'restore.noProfile': 'Le fichier ne porte aucun profil investisseur.',
  'restore.noPreferences': "Le fichier ne porte aucune préférence d'affichage.",
  'restore.preferencesOutOfBounds':
    "Préférence d'affichage hors des limites que les réglages acceptent\u202f: non restaurée.",
  'restore.unknownAvatar':
    "L'icône ou la couleur d'avatar du fichier n'est plus proposée\u202f: elle revient à l'initiale ou à la couleur principale.",
  'restore.namelessAccount': 'Compte sans nom ou sans type\u202f: rien ne permet de le restaurer.',
  'restore.orphanParent':
    'Catégorie parente absente du fichier comme de la base\u202f: restaurées à la racine.',
  'restore.coinIdUnreadable':
    "Identifiant de cours d'une cryptomonnaie qui n'a pas la forme attendue\u202f: l'actif est restauré sans lui.",
  'restore.detailsTooLarge':
    "Fiche d'un bien plus longue que ce que l'application accepte\u202f: la fiche déjà enregistrée est conservée.",
  'restore.unknownLinkedAccount':
    'Le compte financé nommé par ce prêt ne figure ni dans le fichier ni dans la base\u202f: lien non restauré.',
  'restore.buriedTransaction':
    "Supprimée par l'utilisateur\u202f: une pierre tombale de ce compte porte encore cette empreinte.",
  'restore.repeatedFingerprint':
    "Le fichier nomme deux fois la même opération, et un compte ne tient qu'une ligne par empreinte.",

  // API keys
  'apiKey.scopeRequired': 'Au moins un droit est requis.',
  'apiKey.invalidExpiry': "Date d'expiration invalide.",
  'apiKey.expiryInPast': "La date d'expiration doit être dans le futur.",
  'apiKey.notFound': 'Clé introuvable.',
  'apiKey.missing': 'Clé API manquante',
  'apiKey.invalidOrRevoked': 'Clé API invalide ou révoquée',

  // Provider credentials
  'credential.emptyValue': 'Valeur vide',
  'credential.notFound': 'Aucune clé enregistrée pour ce fournisseur',
  // Written under another SECRET_ENCRYPTION_KEY (a restored dump). Says the key is this instance's,
  // or the reader suspects the provider; the variable is not named, few readers can set it.
  'credential.unreadable':
    'La clé enregistrée est illisible\u202f: elle a été chiffrée avec une autre clé de chiffrement que celle de cette instance. Saisissez-la à nouveau dans Réglages > Synchronisations.',
  'bankSync.bankNotText': 'Le nom de la banque doit être du texte.',
  'bankSync.countryFormat': "Le pays de la banque s'écrit en deux lettres majuscules, comme FR.",
  'bankSync.disabled': 'La synchronisation bancaire est désactivée sur cette instance.',
  'bankSync.noKey': 'Aucune clé de synchronisation bancaire enregistrée.',
  'bankSync.keyRefused':
    "Le service de synchronisation bancaire refuse la clé enregistrée\u202f: vérifiez l'identifiant d'application et la clé privée.",
  'bankSync.unknownBank':
    'Le service de synchronisation bancaire ne connaît pas cette banque dans ce pays.',
  'bankSync.notLinked': "Ce compte n'est relié à aucune banque.",
  'bankSync.reconnect':
    "L'autorisation donnée à la banque a expiré ou a été retirée\u202f: reconnectez le compte.",
  'bankSync.rateLimited':
    'La banque refuse de nouvelles synchronisations pour le moment. Réessayez plus tard.',
  'bankSync.unavailable': "Le service de synchronisation bancaire n'a pas répondu correctement.",
  'bankSync.notCurrent': 'Seul un compte courant se relie à sa banque.',
  'bankSync.choiceExpired':
    "Ce choix n'est plus possible\u202f: reconnectez le compte à sa banque.",
  'bankSync.choiceFormat': "Le compte choisi se désigne par l'identifiant que la banque lui donne.",
  'credential.appIdFormat':
    "L'identifiant d'application s'écrit en lettres, chiffres et tirets, sans espace.",
  'credential.notPrivateKey': "Ce fichier n'est pas une clé privée au format PEM.",
  'admin.bankSyncEnabledNotBoolean': "L'ouverture de la connexion bancaire se transmet en booléen.",

  // The mail server. Each sentence names the kind of failure; the server's own words follow it.
  'mail.notConfigured':
    "Aucun serveur de messagerie n'est configuré sur cette instance : renseignez-le dans Réglages > Administration.",
  'mail.unreachable':
    "Le serveur de messagerie n'a pas répondu. Vérifiez l'hôte et le port, et que cette machine peut l'atteindre.",
  'mail.authRefused': 'Le serveur a refusé ces identifiants.',
  'mail.tlsRefused':
    'La connexion chiffrée a échoué. Le port 465 attend du TLS dès le premier octet (case cochée), le port 587 attend STARTTLS (case décochée), et un certificat auto-signé est refusé.',
  'mail.sendFailed': "Le message n'a pas pu être envoyé.",
  // As credential.unreadable.
  'mail.passwordUnreadable':
    'Le mot de passe du serveur de messagerie est illisible : il a été chiffré avec une autre clé de chiffrement que celle de cette instance. Saisissez-le à nouveau dans Réglages > Administration.',
  // A changed server with an empty password: the stored secret only goes to the host it was typed for.
  'mail.passwordNotCarried':
    'Le mot de passe enregistré vaut pour le serveur précédent : saisissez celui de ce serveur, de son port et de son identifiant pour enregistrer.',
  'mail.setByEnvironment':
    "Le serveur de messagerie est défini par les variables SMTP_ de l'environnement du serveur : retirez-les et redémarrez pour le régler depuis cet écran.",

  // A reset, an address change and a test; the relay's messages follow the letter's.
  'mail.resetSubject': 'Réinitialiser votre mot de passe Badlen',
  'mail.resetBodyBefore':
    'Une réinitialisation de mot de passe a été demandée pour votre compte. Ouvrez ce lien pour en choisir un nouveau :',
  'mail.resetBodyAfter':
    "Ce lien est valable une heure et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez ce message : votre mot de passe reste inchangé.",
  'mail.resetButton': 'Choisir un nouveau mot de passe',
  'mail.emailSubject': 'Confirmer votre nouvelle adresse Badlen',
  'mail.emailBodyBefore':
    "Cette adresse a été donnée pour un compte Badlen. Ouvrez ce lien pour confirmer qu'elle est bien la vôtre :",
  'mail.emailBodyAfter':
    "Ce lien est valable une heure et ne sert qu'une fois. Si vous n'avez rien demandé, ignorez ce message : l'adresse du compte ne change pas.",
  'mail.emailButton': 'Confirmer cette adresse',
  'mail.emailChangedSubject': "L'adresse de votre compte Badlen a changé",
  'mail.secondFactorGuessesSubject':
    'Des codes de double authentification erronés sur votre compte Badlen',
  'mail.resetFallback':
    "Si le bouton ne s'ouvre pas, copiez ce lien dans la barre d'adresse de votre navigateur :",
  'mail.testSubject': 'Badlen : essai du serveur de messagerie',
  'mail.testBody':
    "Si vous lisez ceci, votre instance Badlen sait envoyer un courriel. C'est tout ce que ce message avait à dire.",

  // AI extraction
  'ai.unsupportedFileType': 'Type de fichier non supporté (PDF ou image attendus)',
  'ai.noContent': 'Aucun contenu à analyser',
  'ai.invalidKey': 'Clé Claude invalide. Vérifiez-la dans Réglages.',
  'ai.noData': "L'IA n'a renvoyé aucune donnée exploitable",
  'ai.unparsable': "Réponse de l'IA non parsable",
  'ai.offSchema': "Réponse de l'IA hors schéma",

  // What a schema refuses. Several land in one banner, so each names its own field; those
  // quoting a bound live under PARAMETERIZED.

  // An amount, a quantity, a price; the shapes are under PARAMETERIZED.
  'decimal.numberRefused':
    'Cette valeur se transmet en texte et non en nombre JSON\u202f: "12.34" et non 12.34. ' +
    "Un nombre JSON est un flottant à l'arrivée, et il aurait déjà perdu ses derniers " +
    'chiffres avant même que le serveur ne le lise.',

  // Accounts (POST /accounts, PATCH /accounts/:id)
  'account.nameNotText': 'Le nom du compte se transmet en texte.',
  'account.institutionNotText': "L'établissement se transmet en texte.",
  'account.currencyNotText': 'La devise se transmet en texte.',
  // Names the check digits: the reader can find the typo digit by digit.
  'account.ibanInvalid':
    "Cet IBAN n'est pas valide\u202f: vérifiez sa clé de contrôle. Laissez le champ vide pour " +
    'ne pas le renseigner.',
  'account.bicInvalid':
    'Un BIC compte 8 ou 11 caractères (banque, pays, place, agence). Laissez le champ ' +
    'vide pour ne pas le renseigner.',
  'account.addressNotText': "L'adresse se transmet en texte.",
  'account.archivedNotBoolean': "L'archivage se transmet en booléen.",
  'account.archivedAtFormat': "La date de clôture s'écrit au format AAAA-MM-JJ.",
  'account.openedAtNotText': "La date d'ouverture se transmet en texte.",
  'account.areaSqmNotNumber': 'La surface se transmet en nombre de mètres carrés.',
  'account.builtYearNotNumber': "L'année de construction se transmet en nombre.",
  'account.loanTermMonthsNotNumber': 'La durée du prêt se transmet en nombre entier de mois.',
  'account.linkedAccountIdNotText': "L'identifiant du bien financé se transmet en texte.",
  'account.detailsNotObject': 'La fiche du bien se transmet en objet JSON.',

  // Dated balances (POST /accounts/:id/balance, PATCH /accounts/:id/balance/:balanceId)
  'balance.dateFormat': "La date du solde s'écrit au format AAAA-MM-JJ.",

  // Held lines (POST /accounts/:id/holdings, /crypto-holding, PATCH .../:holdingId)
  'holding.symbolNotText': 'Le ticker se transmet en texte.',
  'holding.isinNotText': "L'ISIN se transmet en texte.",
  'holding.worthlessNotBoolean': 'La mention "ne vaut plus rien" se transmet en booléen.',
  'holding.entryDateFormat': "La date d'entrée en portefeuille s'écrit au format AAAA-MM-JJ.",
  'holding.occurrenceNotNumber': "Le rang de l'achat se transmet en nombre entier.",

  // Dated lots (POST /positions/:id/lots, PATCH /positions/:id/lots/:lotId)
  'lot.dateFormat': "La date du lot s'écrit au format AAAA-MM-JJ.",

  // Operations (GET, POST /transactions, PATCH /transactions/:id)
  'transaction.accountIdNotText': "L'identifiant du compte se transmet en texte.",
  'transaction.idNotText': "L'identifiant de l'opération se transmet en texte.",
  'transaction.dateFormat': "La date de l'opération s'écrit au format AAAA-MM-JJ.",
  'transaction.labelNotText': 'Le libellé se transmet en texte.',
  'transaction.currencyNotText': 'La devise se transmet en texte.',
  'transaction.categoryIdNotText': "L'identifiant de la catégorie se transmet en texte.",
  'transaction.noteNotText': 'La note se transmet en texte.',
  'transaction.searchNotText': 'Le terme recherché se transmet en texte.',
  'transaction.uncategorizedNotBoolean': 'Le filtre "sans catégorie" se transmet en booléen.',
  'period.fromFormat': "Le début de la période s'écrit au format AAAA-MM-JJ.",
  'period.toFormat': "La fin de la période s'écrit au format AAAA-MM-JJ.",
  // Both shapes of a period at once: refused rather than resolved by precedence.
  'period.windowAndRange':
    'Une période se donne par une fenêtre ou par deux jours, jamais par les deux.',
  'period.halfRange': 'Une période donnée en jours porte ses deux bornes, "from" et "to".',
  'transaction.limitNotInteger': "Le nombre d'opérations par page se transmet en nombre entier.",
  'transaction.afterNotText': 'Le curseur de pagination se transmet en texte.',
  'transaction.overwriteNotBoolean':
    'L\'option "écraser les catégories déjà posées" se transmet en booléen.',
  'transaction.refileNotBoolean':
    'L\'option "reclasser les opérations déjà classées" se transmet en booléen.',
  'rule.idNotText': "L'identifiant de la règle se transmet en texte.",
  'transaction.stampNotText': "L'empreinte de l'opération se transmet en texte.",
  'transaction.choicesNotArray': 'Les propositions retenues se transmettent en liste.',
  'transaction.choicesRepeated': "Chaque opération ne figure qu'une fois parmi les propositions.",
  'transaction.choiceNotObject':
    'Chaque proposition retenue se transmet en objet portant son identifiant et son empreinte.',

  // Movements of a perimeter of accounts
  'movement.accountsNotText': 'Les identifiants des comptes se transmettent en texte.',
  'movement.limitNotInteger': 'Le nombre de mouvements par page se transmet en nombre entier.',

  // Categories and categorization rules
  'category.nameNotText': 'Le nom de la catégorie se transmet en texte.',
  'category.parentIdNotText': "L'identifiant de la catégorie parente se transmet en texte.",
  'rule.patternNotText': 'Le motif se transmet en texte.',
  'rule.categoryIdNotText': "L'identifiant de la catégorie se transmet en texte.",
  'rule.priorityNotInteger': 'La priorité se transmet en nombre entier.',

  // API keys (POST /api-keys)
  'apiKey.nameNotText': 'Le nom de la clé se transmet en texte.',
  'apiKey.scopesNotArray': 'Les droits se transmettent en liste.',
  'apiKey.scopesRepeated': "Chaque droit ne se déclare qu'une fois.",

  // POST /v1/import, and the pending batch its service reads back
  'import.accountIdNotText': "L'identifiant du compte se transmet en texte.",
  'import.transactionsNotArray': 'Les opérations se transmettent en liste.',
  'import.dateNotText': "La date de l'opération se transmet en texte.",
  'import.amountNotText': 'Le montant se transmet en texte.',
  'import.labelNotText': 'Le libellé se transmet en texte.',
  'import.currencyNotText': 'La devise se transmet en texte.',
  'import.feeNotText': 'Les frais se transmettent en texte.',
  'import.taxNotText': 'La taxe se transmet en texte.',
  'import.isDuplicateNotBoolean': 'Le marqueur de doublon se transmet en booléen.',
  'statement.fileNotBase64': 'Le fichier se transmet encodé en base64.',
  'statement.templateNotObject': 'La correspondance des colonnes se transmet en objet.',
  'statement.headerNotBoolean': "La présence d'une ligne d'en-tête se transmet en booléen.",
  'statement.columnNotIndex': 'Une colonne se désigne par son rang, un nombre entier.',
  'statement.unreadable':
    "Ce fichier ne se lit ni comme un relevé OFX ou QIF, ni comme un tableau CSV d'au moins trois colonnes.",
  'statement.nothingToImport':
    "Aucune opération lisible dans ce fichier\u202f: rien n'a été écrit.",

  // Achievements (POST /achievements/signal, /achievements/seen)
  'achievement.keyNotText': 'La clé du succès se transmet en texte.',
  'achievement.keysNotArray': 'Les clés se transmettent en liste.',
  'achievement.keyItemNotText': 'Chaque clé de succès se transmet en texte.',

  // Course (PUT /course/progress)
  'course.readNotObject': "L'avancement de lecture se transmet en objet JSON.",
  'course.quizNotObject': 'Les réponses au quiz se transmettent en objet JSON.',
  'course.lessonsNotObject': "L'avancement dans les leçons se transmet en objet JSON.",

  // Budget (GET /budget, GET /budget/series)
  'budget.startNotIso': "Le début de la période s'écrit au format ISO 8601.",
  'budget.endNotIso': "La fin de la période s'écrit au format ISO 8601.",
  'budget.accountIdNotText': "L'identifiant du compte se transmet en texte.",
  'budget.monthsNotInteger': 'Le nombre de mois se transmet en nombre entier.',

  // Analytics (GET /analytics, GET /analytics/performance)
  'analytics.rateNotNumber': 'Le taux se transmet en nombre.',
  'analytics.langNotText': 'La langue se transmet en texte.',

  // Investor profile (PUT /profile)
  'profile.birthDateNotText': 'La date de naissance se transmet en texte.',
  'profile.proNotText': 'La situation professionnelle se transmet en texte.',
  'profile.ownerNotBoolean': 'Le statut de propriétaire se transmet en booléen.',
  'profile.dependentsNotNumber': 'Le nombre de personnes à charge se transmet en nombre.',
  'profile.salaryNotNumber': 'Le revenu se transmet en nombre.',
  'profile.fixedExpensesNotNumber': 'Les charges fixes se transmettent en nombre.',
  'profile.taxRateNotNumber': "Le taux d'imposition se transmet en nombre.",
  'profile.retirementAgeNotNumber': "L'âge de départ à la retraite se transmet en nombre entier.",

  // Goals and the safety cushion (/goals)
  // Life events, on the Parcours page.
  'timeline.skipNotWhole': 'Le nombre de suggestions déjà vues se transmet en nombre entier.',
  'lifeEvent.notFound': 'Événement introuvable',
  'lifeEvent.typeNotText': "Le type d'événement se transmet en texte.",
  'lifeEvent.noteNotText': 'La note se transmet en texte.',
  'lifeEvent.startsOnFormat': "La date de l'événement s'écrit au format JJ/MM/AAAA.",
  'lifeEvent.endsOnFormat': "La date de fin s'écrit au format JJ/MM/AAAA.",
  'lifeEvent.approximateNotBoolean': 'Le caractère approximatif se transmet en booléen.',
  'lifeEvent.onChartsNotBoolean': "L'affichage sur les graphiques se transmet en booléen.",
  'lifeEvent.accountIdNotText': 'Un compte lié se désigne par son identifiant, en texte.',
  'lifeEvent.accountNotYours': "Le compte lié n'existe pas dans votre patrimoine.",
  'lifeEvent.endBeforeStart': 'La fin ne peut pas précéder le début.',
  'lifeEvent.endOnAMoment': "Cet événement est un moment\u202f: il n'a pas de fin.",
  'lifeEvent.outOfReach': 'Cette date est trop lointaine pour un événement de votre vie.',
  'goal.notFound': 'Objectif introuvable',
  'goal.cushionNotFound': 'Aucun matelas de sécurité à supprimer',
  // The cushion has its own route, the one that can state months.
  'goal.cushionIsNotAProject':
    'Le matelas de sécurité se modifie depuis sa propre page, pas comme un objectif ordinaire.',
  'goal.nameNotText': "Le nom de l'objectif se transmet en texte.",
  'goal.iconNotText': "L'icône se transmet en texte.",
  'goal.monthsNotNumber': 'Le nombre de mois couverts se transmet en nombre entier.',
  'goal.horizonNotNumber': "L'horizon se transmet en nombre entier de mois.",
  'goal.accountIdsNotText': 'Un compte lié se désigne par son identifiant, en texte.',
  // Both halves of the optional effort or neither.
  'goal.contributionIncomplete':
    'Un versement régulier demande un montant et une fréquence, ou ni l’un ni l’autre.',
  'goal.accountNotYours': "Un des comptes liés n'existe pas dans votre patrimoine.",
  'goal.accountNotEligible':
    "Le matelas de sécurité n'accepte que des comptes à capital garanti et disponibles immédiatement\u202f: compte courant ou livret.",

  // Provider credentials (PUT /credentials/:provider)
  'credential.valueNotText': 'La clé se transmet en texte.',
  'credential.labelNotText': "L'intitulé se transmet en texte.",

  // Mail server (PUT /admin/smtp)
  'mail.hostNotText': "L'hôte du serveur se transmet en texte.",
  'mail.portNotWhole': 'Le port se transmet en nombre entier.',
  'mail.secureNotBoolean': 'Le TLS implicite se transmet en booléen.',
  'mail.userNotText': "L'identifiant du serveur se transmet en texte.",
  'mail.fromInvalid': "L'adresse d'expédition n'est pas une adresse email valide.",
  'mail.passwordNotText': 'Le mot de passe du serveur se transmet en texte.',

  // Export and wipe (POST /data/export, DELETE /data/financial)
  'backup.passphraseNotText': 'La phrase de passe se transmet en texte.',
  'backup.wipePasswordNotText': 'Le mot de passe se transmet en texte.',

  // The letter to the reader's relatives (PUT /hand-over, GET /hand-over/letter)
  'handOver.fieldNotText': 'Le texte de la lettre se transmet en texte.',
  'handOver.showAmountsNotBoolean': "L'affichage des montants se transmet en booléen.",
  'handOver.excludedNotText': 'Un compte se désigne par son identifiant, en texte.',
  'relay.nameNotText': 'Le nom de votre proche se transmet en texte.',
  'relay.nameEmpty': 'Indiquez le nom de votre proche.',
  'relay.emailInvalid': "L'adresse de votre proche n'est pas une adresse e-mail valide.",
  'relay.ownEmail': "Votre proche a besoin d'une adresse à lui, autre que la vôtre.",
  'relay.useCodeNotBoolean': "Le choix d'un code d'ouverture se transmet en booléen.",
  'relay.tokenNotText': 'Le lien se transmet en texte.',
  'relay.codeNotText': "Le code d'ouverture se transmet en texte.",
  'relay.withExportNotBoolean': "Le choix de joindre l'export se transmet en booléen.",
  'relay.renewNotBoolean': "Le choix d'un nouveau code se transmet en booléen.",
  'relay.exportNeedsCode':
    "L'export complet ne part que scellé sous un code d'ouverture\u202f: activez le code pour le joindre.",
  'relay.noCode': "Ce relais n'a pas de code d'ouverture.",
  'relay.codeUnreadable':
    "Le code d'ouverture est illisible sur cette instance\u202f: tirez-en un nouveau.",
  'relay.codeAlreadySent':
    "La lettre est partie scellée sous ce code\u202f: arrêtez le relais avant d'en tirer un nouveau.",
  'relay.trialLocked':
    "Trois essais aujourd'hui\u202f: le suivant sera possible dans vingt-quatre heures.",
  'relay.inviteLocked':
    "Trois invitations envoyées aujourd'hui\u202f: la suivante pourra partir dans vingt-quatre heures.",
  'relay.inviteSubject': 'Un rôle de proche vous est confié dans Badlen',
  'relay.dossierExport':
    'Le message joint aussi l\'export complet de Badlen, chiffré avec le même code. Il ne s\'ouvre pas tel quel\u202f: il se restaure dans un Badlen, sous Réglages, Données, "Importer un fichier", avec ce code pour phrase de passe.',
  'relay.exportTooLarge':
    "L'export complet était trop lourd pour partir par e-mail\u202f: seule la lettre est jointe.",
  'relay.noMail':
    "Le relais a besoin d'un serveur de messagerie\u202f: l'administrateur de l'instance le configure dans Réglages, onglet Administration.",
  'relay.localOnly':
    "L'adresse de cette instance ne s'ouvre que sur cette machine\u202f: un lien envoyé à votre proche ne mènerait nulle part.",
  'relay.notFound': 'Aucun relais en place.',
  'shareLink.gone': 'Ce lien ne marche plus.',
  'shareLink.codeWrong': "Ce code n'ouvre pas la page.",
  'shareLink.locked': "Trop d'essais\u202f: ce lien reste fermé pendant vingt-quatre heures.",
  'shareLink.notFound': "Ce lien n'existe pas ou est déjà retiré.",
  'shareLink.tokenNotText': 'Le lien doit être un texte.',
  'shareLink.codeNotText': 'Le code doit être un texte.',
  'shareLink.noteNotText': 'La note doit être un texte.',
  'shareLink.noteEmpty': 'Dites pour qui est ce lien.',
  'shareLink.chartsInvalid': 'Choisissez au moins un des graphiques proposés, sans doublon.',
  'shareLink.useCodeNotBoolean': 'Le code doit être activé ou non.',
  'relay.linkInvalid': "Ce lien n'est plus valable.",
  'relay.inviteSpent': "Vous avez déjà accepté ce rôle : ce lien ne sert plus qu'à y renoncer.",
  'relay.codeWrong': "Ce code n'ouvre pas le dossier.",
  'relay.locked': "Trop d'essais aujourd'hui\u202f: la page rouvre dans vingt-quatre heures.",
  'relay.remindSubject': "Badlen\u202f: un signe de vie, s'il vous plaît",
  'relay.aliveButton': 'Je suis là',
  'relay.openApp': 'Ouvrir Badlen',
  'relay.changedSubject': 'Badlen\u202f: votre relais a changé',
  'relay.heldSubject': 'Badlen\u202f: votre relais attend votre confirmation',
  'relay.letterSubject': 'Badlen\u202f: votre lettre à vos proches a changé',
  'relay.letterBody':
    "Votre lettre à vos proches vient d'être modifiée. Si ce n'est pas vous, changez votre mot de passe et relisez-la dans Réglages, Transmission.",
  'relay.stoppedBody':
    "Le relais vers votre proche est arrêté, et le dossier en ligne fermé s'il était ouvert. Si ce n'est pas vous, changez votre mot de passe.",
  'relay.viewedSubject': 'Badlen\u202f: votre dossier en ligne',
  'relay.lockedBody':
    'Cinq codes faux ont été saisis sur la page de votre dossier\u202f: elle reste fermée vingt-quatre heures.',
  'relay.inviteButton': 'Confirmer mon adresse',
  'relay.dossierButton': 'Consulter le dossier',
  'relay.dossierNot':
    "Cette lettre dit où chercher\u202f; elle ne donne aucun droit sur les comptes. Si un décès est confirmé, c'est le notaire qui règle la succession.",
  'letter.title': 'Lettre à mes proches',
  'letter.from': "tirée de Badlen, l'application où je suis mon patrimoine",
  'letter.message': 'Un mot',
  'letter.contacts': 'Qui appeler',
  'letter.papers': 'Où sont les papiers',
  'letter.accounts': 'Les comptes et les biens',
  'letter.untracked': 'Ce que Badlen ne suit pas',
  'letter.notTitle': "Ce que cette lettre n'est pas",
  'letter.notBody':
    'Ni un testament, ni une procuration\u202f: elle ne donne accès à aucun compte et ne dit pas qui hérite de quoi.',
  'letter.avNote': "ce contrat va aux bénéficiaires qu'il désigne, hors de cette lettre",
  'letter.cryptoNote':
    'sans sa phrase de récupération, il est perdu\u202f: voir "Où sont les papiers"',
  'letter.filename': 'lettre-a-mes-proches.pdf',

  // An unplanned exception: the cause stays in the logs, the reader still gets something to do.
  'server.unexpected':
    "Le serveur n'a pas pu traiter cette demande. Réessayez dans un instant ; si cela se répète, regardez les journaux du serveur.",
  'body.tooLarge':
    "Ce fichier est trop volumineux pour être envoyé d'un seul tenant (25 Mo au maximum). Reprenez un export plus récent.",
  'body.notJson': "Ce fichier n'est pas lisible\u202f: le contenu envoyé n'est pas du JSON valide.",
  'body.compressed': "Le serveur n'accepte pas de contenu compressé\u202f: envoyez-le tel quel.",

  // Notifications
  'notifications.targetNotText': "L'adresse du service doit être du texte.",
  'notifications.flagNotBoolean': 'Cet interrupteur doit valoir oui ou non.',
  'notifications.thresholdNotNumber': 'Un seuil est un nombre d’euros.',
  'notifications.targetInvalid':
    "Cette adresse n'est pas utilisable\u202f: écrivez une adresse http ou https complète, sans identifiant ni mot de passe, et pour ntfy avec le nom du sujet.",
  'notifications.targetBlocked':
    "Cette adresse mène à un endroit que Badlen refuse d'appeler (adresse locale de liaison, de diffusion ou non spécifiée).",
  'notifications.targetMissing': "Saisissez l'adresse du service avant d'envoyer un essai.",
  'notifications.noMail':
    "Cette instance n'a pas de serveur de courrier\u202f: un administrateur peut le configurer dans Administration.",
  'notifications.unreachable':
    "Le service n'a pas répondu\u202f: vérifiez l'adresse et que Badlen peut l'atteindre depuis son réseau.",
  'notifications.demo': 'Le compte de démonstration ne peut pas envoyer de notifications.',
  'notifications.testTitle': 'Essai de Badlen',
  'notifications.testBody': 'Si vous lisez ce message, ce canal fonctionne.',
} as const;

const EN: Record<keyof typeof FR, string> = {
  'server.unexpected':
    'The server could not handle this request. Try again in a moment; if it keeps happening, check the server logs.',
  'body.tooLarge':
    'This file is too large to be sent in one go (25 MB at most). Take a more recent export.',
  'body.notJson': 'This file cannot be read: what was sent is not valid JSON.',
  'body.compressed': 'The server does not accept compressed content: send it as it is.',

  'auth.missingAccessToken': 'Missing access token',
  'auth.invalidAccessToken': 'Invalid access token',
  'auth.missingRefreshToken': 'Missing refresh token',
  'auth.invalidRefreshToken': 'Invalid refresh token',
  'auth.identityTaken': 'Email or username already in use',
  'auth.invalidCredentials': 'Invalid credentials',
  'auth.wrongPassword': 'Wrong password',
  'request.crossSite': 'This request comes from a page on another site, so it is refused.',
  'request.notAnObject': 'This request expects an object, not a list.',
  'request.hostNotAllowed':
    'This instance does not answer under that name. If it is yours, add it to ALLOWED_HOSTS.',
  'request.tooLarge': 'This request holds too many fields or nests them too deep.',
  'auth.wrongCurrentPassword': 'Wrong current password',
  'auth.resetLinkInvalid': 'Invalid or expired link',
  'auth.emailLinkInvalid': 'Invalid or expired confirmation link',
  'auth.registrationClosed': 'Registration is closed',
  'auth.noDemoAccount': 'No demonstration account',
  'auth.demoDisabled': 'The demonstration is disabled',
  'auth.demoCannotBeDeleted': 'The demonstration account cannot be deleted',
  'auth.passwordGuessable': 'This password is guessed too quickly.',
  'auth.lastAdminSelfDelete':
    'You are the last administrator: make another user an administrator from the Administration tab before deleting your account.',
  'auth.totpAlreadyEnabled': 'Two-factor authentication is already on',
  'auth.totpNoPendingSetup': 'No two-factor setup pending',
  'auth.totpSetupChanged':
    'The two-factor setup changed while it was being confirmed, in another tab for instance: start the activation again.',
  'auth.totpNotEnabled': 'Two-factor authentication is not on',
  'auth.invalidCode': 'Invalid code',
  'auth.codeSpent': 'This code has just been used: wait for the next one in your app.',
  'auth.codeRequired': 'Code required',
  'auth.totpSecretUnreadable':
    'The stored two-factor secret is unreadable: it was encrypted with an encryption key other than the one this instance runs on. No code can be checked any more; enter your password to turn two-factor authentication off.',
  'auth.recoveryCodeSpent': 'Unknown or already-used recovery code',
  'auth.sessionNotFound': 'Session not found',
  'auth.sessionUserGone': 'Your session matches no account: sign in again.',

  'auth.emailInvalid': 'Invalid email address',
  'auth.usernameFormat': 'The username takes letters, digits, dot, underscore and dash only',
  'auth.identifierNotText': 'The username travels as text.',
  'auth.usernameNotText': 'The username travels as text.',
  'auth.passwordNotText': 'The password travels as text.',
  'auth.currentPasswordNotText': 'The current password travels as text.',
  'auth.codeNotText': 'The code travels as text.',
  'auth.recoveryCodeNotText': 'The recovery code travels as text.',
  'auth.rememberMeNotBoolean': 'The "stay signed in" option travels as a boolean.',
  'auth.firstNameNotText': 'The first name travels as text.',
  'auth.lastNameNotText': 'The last name travels as text.',
  'auth.resetTokenNotText': 'The reset token travels as text.',

  'preferences.skinNotText': 'The palette travels as text.',
  'preferences.skinFormat': 'A palette id takes lowercase letters, digits and the dash only.',
  'preferences.hiddenTilesNotArray': 'The hidden tiles travel as a list.',
  'preferences.hiddenTileNotText': 'Each hidden tile is named as text.',
  'preferences.hiddenTimelineNotArray': 'The hidden markers travel as a list.',
  'preferences.hiddenTimelineKeyNotText': 'Each hidden marker is named as text.',
  'preferences.dismissedSuggestionsNotArray': 'The dismissed suggestions travel as a list.',
  'preferences.dismissedSuggestionNotText': 'Each dismissed suggestion is named as text.',
  'preferences.dismissedRecurringNotArray':
    'The expenses taken off the recurring list travel as a list.',
  'preferences.dismissedRecurringNotText':
    'Each expense taken off the recurring list is named as text.',
  'preferences.sidebarCollapsedNotBoolean': 'The sidebar state travels as a boolean.',
  'preferences.amountsHiddenNotBoolean': 'Hiding the amounts travels as a boolean.',
  'preferences.overviewSplitNotWhole':
    "The curve's share of the overview travels as a whole percentage.",
  'preferences.whatsNewSeenNotText': "The last What's new version read travels as text.",
  'preferences.whatsNewSeenFormat':
    "The last What's new version read is written as a version number, for example 0.2.0.",

  'admin.only': 'Administrators only',
  'admin.registrationEnabledNotBoolean': 'Opening registration travels as a boolean.',
  'admin.cannotDeleteSelf': 'You cannot delete your own account here.',
  'admin.lastAdmin': 'The last administrator cannot be deleted.',
  'admin.cannotChangeOwnRole': 'You cannot change your own role.',
  'admin.lastAdminDemote': 'The last administrator cannot be made an ordinary user.',
  'admin.demoRoleFixed': 'The demonstration account keeps its role.',
  'quotes.keyNotText': 'A security is named by the key of its line, as text.',
  'quotes.notFound': 'Nobody holds this security any more.',
  'quotes.symbolFormat': 'A symbol takes letters, digits, the dot, the dash, ^ and = only.',
  'quotes.symbolNeedsIsin': 'Only a listed security named by its ISIN takes a forced symbol.',
  'quotes.manualNeedsNoSource':
    'This security has a source: a price typed by hand would be replaced. Remove its symbol first.',
  'quotes.dateFormat': 'The date of the price is written YYYY-MM-DD.',
  'quotes.pricePositive': 'A price is greater than zero.',
  'user.notFound': 'User not found',

  'account.notFound': 'Account not found',
  'account.archived': 'This account is archived: reactivate it to enter anything in it.',
  'date.notADay': 'There is no such day in the calendar.',
  'account.cryptoNeedsAddress': 'A crypto account needs a chain and an address',
  'account.addressNeedsRead':
    'Creating a wallet with an address needs a key that reads the accounts (accounts:read): without it, the answer would tell whether this address is already watched.',
  'account.openedAtInTheFuture': 'This date cannot be in the future.',
  'account.openedAtNotADay': 'There is no such day in the calendar.',
  'account.platformFeeTwoUnits': 'The yearly platform fee is in euros or a percentage, not both.',
  'account.notSyncableWallet': 'This account is not a syncable crypto wallet',
  'holding.notFound': 'Line not found',
  'holding.quantityZero': 'A quantity of zero is not kept: delete the line instead',
  'holding.entryDayNeedsRead':
    'A key that does not read the lines (positions:read) must send the entryDate of every purchase: without it, the answer would tell whether the account already holds this security.',
  'holding.occurrenceNeedsRead':
    'A purchase rank past the first needs a key that reads the lines (positions:read): without it, the answer would tell how many lines the account holds.',
  'holding.quantityFromLots':
    'The quantity of this line is the sum of its dated lots: correct the lot instead.',
  'holding.costBasisFromLots':
    'The amount invested in this line comes from its dated lots: correct the lot instead.',
  'holding.feesFromLots':
    'The fees on this line are the sum of the fees on its dated lots: correct the fee on the lot instead.',
  'lot.notFound': 'Lot not found',
  'lot.quantityZero': 'A lot of zero units records nothing: state a quantity',
  'lot.oversold':
    'These lots would sell, on some day, more than the line had bought by then: check the quantity and the date, or enter the matching buy.',
  'lot.stillOnALine':
    'This order is on a line: delete it from the line, which checks it against its sales.',
  'lot.twoLines':
    'This security is on two lines of this account: merge them into one first, then enter the order.',
  'holding.lineHasLots':
    'This security already has orders on this account: enter this purchase as an order on the existing line.',
  'balance.notFound': 'Balance not found',
  'balance.dateTaken': 'This account already carries a balance on that date',
  'transaction.notFound': 'Operation not found',
  'transaction.categoryFilterConflict': 'Pick a category or the uncategorized operations, not both',
  'period.reversed': 'The end of the period comes before its start',

  'category.invalid': 'Invalid category',
  'category.notFound': 'Category not found',
  'category.duplicate': 'A category at the same level already carries that name',
  'category.parentInvalid': 'Invalid parent category',
  'category.moveToInvalid': 'Invalid destination category',
  'category.depthLimit': 'Sub-categories go two levels deep at most',
  'rule.emptyPattern': 'Empty pattern',
  'rule.notFound': 'Rule not found',

  'import.noClaudeKey': 'No Claude key configured (see Settings)',
  'import.badFormat': 'Operations in the wrong shape (the canonical schema is expected)',
  'import.nothingWritten': 'Nothing was written: correct these lines and send the batch again.',

  'restore.notAFile': 'This file is not a Badlen export',
  'restore.legacyFile':
    'Version 1 file: it never carried the investor profile, the display preferences, the account ' +
    'detail added since, the trades, the deletions or the derived tables. Nothing was dropped, ' +
    'there was nothing there.',
  'restore.v2File':
    'Version 2 file: it never carried the per-line ongoing fees, the fee and tax on an operation, ' +
    'the TER of the funds, the fingerprint of an operation, the categorization rules or the ' +
    'course progress. Nothing was dropped, there was nothing there.',
  'restore.sharedAccountName':
    'Several accounts carry the same name. Each one was restored with its own balances and ' +
    'operations, but this file names an account by its name alone: a goal, an event or a loan ' +
    'pointing at that name was attached to the first of them.',
  'restore.v3File':
    'Version 3 file: an asset travelled through the held lines and the trades that named it, so an ' +
    'asset nothing holds any more is not in it, and neither is its hand-typed TER nor its price ' +
    'history. Nothing was dropped, there was nothing there.',
  'restore.neverCarried':
    'An export never carries the API keys: a restore puts none of them back, and a new ' +
    'key has to be created for whatever client used the old one.',
  'restore.plainFileNoSecrets':
    'An unencrypted file, so it carries no provider API key. A passphrase-encrypted export ' +
    'carries them, and nothing else does. Your wallet addresses are not stored secrets: they ' +
    'travel in the clear with your accounts, in both files.',
  'restore.secretsInPlainFile':
    'This file is not encrypted and carries a secrets block all the same: no key was ' +
    'written from it. An export of this application only ever puts keys in a sealed file, ' +
    'so these came from somewhere else, and restoring them would replace your own.',
  'restore.secondFactor':
    'An export never carries the second factor: neither its secret nor the recovery codes, in ' +
    'an encrypted file as much as in a plain one. The restored account therefore has no ' +
    'two-factor authentication, and setting it up again means enrolling afresh in your ' +
    'authenticator app.',
  'restore.secretUnreadableAtExport':
    'A secret the original instance could no longer decrypt when the export was taken, its ' +
    'encryption key having changed since: the file does not carry it.',
  'restore.namelessSecret': 'A secret with no provider or no value: there is nothing to restore.',

  'backup.passphraseRequired': 'This file is encrypted: its passphrase is needed to read it.',
  'backup.wrongPassphrase':
    'Wrong passphrase, or a damaged file: nothing was restored. An encrypted backup has no ' +
    'other way in.',
  'backup.unreadableEnvelope':
    'The encrypted envelope of this file cannot be read: it does not state how its key was ' +
    'derived.',
  'restore.ruleWithoutCategory':
    'A categorization rule whose category is in neither the file nor the database: not restored.',
  'restore.ruleUnreadable':
    'A categorization rule with an empty or overlong pattern, or a priority that is not an accepted whole number: not restored.',
  'restore.handOverTooLong':
    'A letter to relatives with a part longer than the Hand-over screen accepts: the letter already saved is kept.',
  'restore.goalWithoutAccount':
    'An account funding a goal and present in neither the file nor the database: the goal is ' +
    'restored without it.',
  'restore.lifeEventUnreadable': 'A journey event with no type or no real date: not restored.',
  'restore.lifeEventWithoutAccount':
    'An account linked to an event and present in neither the file nor the database: the ' +
    'event is restored without it.',
  'restore.personalFile':
    'A "personal" export: net worth history points, price history and achievements are not in ' +
    'it. They recompute on their own, and a "full" export carries them.',
  'restore.noProfile': 'The file carries no investor profile.',
  'restore.noPreferences': 'The file carries no display preferences.',
  'restore.preferencesOutOfBounds':
    'A display preference outside the bounds the settings accept: not restored.',
  'restore.unknownAvatar':
    "The file's avatar icon or colour is no longer on offer, so it goes back to the initial or the main colour.",
  'restore.namelessAccount':
    'An account with no name or no type: there is nothing to restore it as.',
  'restore.orphanParent':
    'Their parent category is in neither the file nor the database: restored at the root.',
  'restore.coinIdUnreadable':
    'A cryptocurrency price id not in the expected shape: the asset is restored without it.',
  'restore.detailsTooLarge':
    'A property sheet longer than the app accepts: the sheet already saved is kept.',
  'restore.unknownLinkedAccount':
    'The property this loan names is in neither the file nor the database: the link was not restored.',
  'restore.buriedTransaction':
    'Deleted by the user: a tombstone on this account still carries this fingerprint.',
  'restore.repeatedFingerprint':
    'The file names the same operation twice, and an account holds one row per fingerprint.',

  'apiKey.scopeRequired': 'At least one scope is required.',
  'apiKey.invalidExpiry': 'Invalid expiry date.',
  'apiKey.expiryInPast': 'The expiry date must be in the future.',
  'apiKey.notFound': 'Key not found.',
  'apiKey.missing': 'Missing API key',
  'apiKey.invalidOrRevoked': 'Invalid or revoked API key',

  'credential.emptyValue': 'Empty value',
  'credential.notFound': 'No key stored for this provider',
  'credential.unreadable':
    'The stored key is unreadable: it was encrypted with an encryption key other than the one this instance runs on. Enter it again under Settings > Syncs.',
  'bankSync.bankNotText': 'The name of the bank must be text.',
  'bankSync.countryFormat': "The bank's country is written in two capital letters, such as FR.",
  'bankSync.disabled': 'Reading bank accounts is turned off on this instance.',
  'bankSync.noKey': 'No bank reading key is stored.',
  'bankSync.keyRefused':
    'The bank reading service refuses the stored key: check the application id and the private key.',
  'bankSync.unknownBank': 'The bank reading service does not know this bank in this country.',
  'bankSync.notLinked': 'This account is not linked to a bank.',
  'bankSync.reconnect':
    'The authorisation given to the bank has expired or was withdrawn: reconnect the account.',
  'bankSync.rateLimited': 'The bank refuses further reads for now. Try again later.',
  'bankSync.unavailable': 'The bank reading service did not answer properly.',
  'bankSync.notCurrent': 'Only a current account is linked to its bank.',
  'bankSync.choiceExpired':
    'This choice is no longer available: connect the account to its bank again.',
  'bankSync.choiceFormat': 'The chosen account is named by the identifier its bank gives it.',
  'credential.appIdFormat':
    'The application identifier is letters, digits and dashes, with no space.',
  'credential.notPrivateKey': 'This file is not a private key in PEM format.',
  'admin.bankSyncEnabledNotBoolean': 'Opening the bank connection travels as a boolean.',

  'mail.notConfigured':
    'No mail server is configured on this instance: set one under Settings > Administration.',
  'mail.unreachable':
    'The mail server did not answer. Check the host and the port, and that this machine can reach it.',
  'mail.authRefused': 'The server refused these credentials.',
  'mail.tlsRefused':
    'The encrypted connection failed. Port 465 expects TLS from the first byte (box ticked), port 587 expects STARTTLS (box unticked), and a self-signed certificate is refused.',
  'mail.sendFailed': 'The message could not be sent.',
  'mail.passwordUnreadable':
    'The mail server password is unreadable: it was encrypted with an encryption key other than the one this instance runs on. Enter it again under Settings > Administration.',
  'mail.passwordNotCarried':
    'The stored password belongs to the previous server: type the one for this host, port and username to save.',
  'mail.setByEnvironment':
    "The mail server is set by the server's SMTP_ environment variables: remove them and restart to configure it from this screen.",

  'mail.resetSubject': 'Reset your Badlen password',
  'mail.resetBodyBefore':
    'A password reset was requested for your account. Open this link to choose a new one:',
  'mail.resetBodyAfter':
    'The link is valid for one hour and works once. If you asked for nothing, ignore this message: your password stays as it is.',
  'mail.resetButton': 'Choose a new password',
  'mail.emailSubject': 'Confirm your new Badlen address',
  'mail.emailBodyBefore':
    'This address was given for a Badlen account. Open this link to confirm it is yours:',
  'mail.emailBodyAfter':
    'The link is valid for one hour and works once. If you asked for nothing, ignore this message: the account address stays as it is.',
  'mail.emailButton': 'Confirm this address',
  'mail.emailChangedSubject': 'Your Badlen account address has changed',
  'mail.secondFactorGuessesSubject': 'Wrong two-factor codes on your Badlen account',
  'mail.resetFallback':
    "If the button does not open, copy this link into your browser's address bar:",
  'mail.testSubject': 'Badlen: mail server trial',
  'mail.testBody':
    'If you are reading this, your Badlen instance can send an email. That is all this message had to say.',

  'ai.unsupportedFileType': 'Unsupported file type (a PDF or an image is expected)',
  'ai.noContent': 'Nothing to analyse',
  'ai.invalidKey': 'Invalid Claude key. Check it in Settings.',
  'ai.noData': 'The model returned no usable data',
  'ai.unparsable': 'The model response could not be parsed',
  'ai.offSchema': 'The model response does not match the schema',

  'decimal.numberRefused':
    'This value travels as text and not as a JSON number: "12.34" and not 12.34. A JSON ' +
    'number arrives as a float, and it would already have dropped its last digits before ' +
    'the server ever read it.',

  'account.nameNotText': 'The account name travels as text.',
  'account.institutionNotText': 'The institution travels as text.',
  'account.currencyNotText': 'The currency travels as text.',
  'account.ibanInvalid':
    'That IBAN is not valid: check its check digits. Leave the field empty to store none.',
  'account.bicInvalid':
    'A BIC is 8 or 11 characters (bank, country, place, branch). Leave the field empty ' +
    'to store none.',
  'account.addressNotText': 'The address travels as text.',
  'account.archivedNotBoolean': 'Archiving travels as a boolean.',
  'account.archivedAtFormat': 'The closing date is written YYYY-MM-DD.',
  'account.openedAtNotText': 'The opening date travels as text.',
  'account.areaSqmNotNumber': 'The floor area travels as a number of square metres.',
  'account.builtYearNotNumber': 'The year built travels as a number.',
  'account.loanTermMonthsNotNumber': 'The loan term travels as a whole number of months.',
  'account.linkedAccountIdNotText': 'The id of the funded property travels as text.',
  'account.detailsNotObject': 'The property sheet travels as a JSON object.',

  'balance.dateFormat': 'The date of the balance is written YYYY-MM-DD.',

  'holding.symbolNotText': 'The ticker travels as text.',
  'holding.isinNotText': 'The ISIN travels as text.',
  'holding.worthlessNotBoolean': 'Declaring the line worthless travels as a boolean.',
  'holding.entryDateFormat': 'The day the line entered the portfolio is written YYYY-MM-DD.',
  'holding.occurrenceNotNumber': 'The rank of the purchase travels as a whole number.',

  'lot.dateFormat': 'The date of the lot is written YYYY-MM-DD.',

  'transaction.accountIdNotText': 'The account id travels as text.',
  'transaction.idNotText': 'The id of the operation travels as text.',
  'transaction.dateFormat': 'The date of the operation is written YYYY-MM-DD.',
  'transaction.labelNotText': 'The label travels as text.',
  'transaction.currencyNotText': 'The currency travels as text.',
  'transaction.categoryIdNotText': 'The category id travels as text.',
  'transaction.noteNotText': 'The note travels as text.',
  'transaction.searchNotText': 'The search term travels as text.',
  'transaction.uncategorizedNotBoolean': 'The "uncategorized" filter travels as a boolean.',
  'period.fromFormat': 'The start of the period is written YYYY-MM-DD.',
  'period.toFormat': 'The end of the period is written YYYY-MM-DD.',
  'period.windowAndRange': 'A period is given as a window or as two days, never as both.',
  'period.halfRange': 'A period given as days carries both its bounds, "from" and "to".',
  'transaction.limitNotInteger': 'The page size travels as a whole number.',
  'transaction.afterNotText': 'The paging cursor travels as text.',
  'transaction.overwriteNotBoolean':
    'The "overwrite the categories already filed" option travels as a boolean.',
  'transaction.refileNotBoolean':
    'The "refile the operations already filed" option travels as a boolean.',
  'rule.idNotText': 'The rule identifier travels as text.',
  'transaction.stampNotText': 'The stamp of the operation travels as text.',
  'transaction.choicesNotArray': 'The kept proposals travel as a list.',
  'transaction.choicesRepeated': 'Each operation appears once among the proposals.',
  'transaction.choiceNotObject':
    'Each kept proposal travels as an object carrying its id and stamp.',

  'movement.accountsNotText': 'The account ids travel as text.',
  'movement.limitNotInteger': 'The number of movements per page travels as a whole number.',

  'category.nameNotText': 'The category name travels as text.',
  'category.parentIdNotText': 'The parent category id travels as text.',
  'rule.patternNotText': 'The pattern travels as text.',
  'rule.categoryIdNotText': 'The category id travels as text.',
  'rule.priorityNotInteger': 'The priority travels as a whole number.',

  'apiKey.nameNotText': 'The key name travels as text.',
  'apiKey.scopesNotArray': 'The scopes travel as a list.',
  'apiKey.scopesRepeated': 'Each scope is stated once.',

  'import.accountIdNotText': 'The account id travels as text.',
  'import.transactionsNotArray': 'The operations travel as a list.',
  'import.dateNotText': 'The date of the operation travels as text.',
  'import.amountNotText': 'The amount travels as text.',
  'import.labelNotText': 'The label travels as text.',
  'import.currencyNotText': 'The currency travels as text.',
  'import.feeNotText': 'The fee travels as text.',
  'import.taxNotText': 'The tax travels as text.',
  'import.isDuplicateNotBoolean': 'The duplicate marker travels as a boolean.',
  'statement.fileNotBase64': 'The file travels encoded in base64.',
  'statement.templateNotObject': 'The column mapping travels as an object.',
  'statement.headerNotBoolean': 'Whether there is a header row travels as a boolean.',
  'statement.columnNotIndex': 'A column is named by its position, a whole number.',
  'statement.unreadable':
    'This file reads neither as an OFX or QIF statement nor as a CSV table of at least three columns.',
  'statement.nothingToImport': 'No readable operation in this file: nothing was written.',

  'achievement.keyNotText': 'The achievement key travels as text.',
  'achievement.keysNotArray': 'The keys travel as a list.',
  'achievement.keyItemNotText': 'Each achievement key travels as text.',

  'course.readNotObject': 'Reading progress travels as a JSON object.',
  'course.quizNotObject': 'The quiz answers travel as a JSON object.',
  'course.lessonsNotObject': 'Progress through the lessons travels as a JSON object.',

  'budget.startNotIso': 'The start of the period is written in ISO 8601.',
  'budget.endNotIso': 'The end of the period is written in ISO 8601.',
  'budget.accountIdNotText': 'The account id travels as text.',
  'budget.monthsNotInteger': 'The number of months travels as a whole number.',

  'analytics.rateNotNumber': 'The rate travels as a number.',
  'analytics.langNotText': 'The language travels as text.',

  'profile.birthDateNotText': 'The date of birth travels as text.',
  'profile.proNotText': 'The professional situation travels as text.',
  'profile.ownerNotBoolean': 'Owning your home travels as a boolean.',
  'profile.dependentsNotNumber': 'The number of dependents travels as a number.',
  'profile.salaryNotNumber': 'The income travels as a number.',
  'profile.fixedExpensesNotNumber': 'The fixed expenses travel as a number.',
  'profile.taxRateNotNumber': 'The tax rate travels as a number.',
  'profile.retirementAgeNotNumber': 'The retirement age travels as a whole number.',

  'lifeEvent.notFound': 'Event not found',
  'lifeEvent.typeNotText': 'The event type travels as text.',
  'lifeEvent.noteNotText': 'The note travels as text.',
  'timeline.skipNotWhole': 'The number of suggestions already seen travels as a whole number.',
  'lifeEvent.startsOnFormat': 'The event date is written YYYY-MM-DD.',
  'lifeEvent.endsOnFormat': 'The end date is written YYYY-MM-DD.',
  'lifeEvent.approximateNotBoolean': 'Whether the date is approximate travels as a boolean.',
  'lifeEvent.onChartsNotBoolean': 'Showing it on the charts travels as a boolean.',
  'lifeEvent.accountIdNotText': 'A linked account is named by its identifier, as text.',
  'lifeEvent.accountNotYours': 'The linked account does not exist in your wealth.',
  'lifeEvent.endBeforeStart': 'The end cannot come before the start.',
  'lifeEvent.endOnAMoment': 'This event is a moment: it has no end.',
  'lifeEvent.outOfReach': 'This date is too far away for an event of your life.',
  'goal.notFound': 'Goal not found',
  'goal.cushionNotFound': 'There is no safety cushion to delete',
  'goal.cushionIsNotAProject':
    'The safety cushion is edited from its own page, not as an ordinary goal.',
  'goal.nameNotText': 'The goal name travels as text.',
  'goal.iconNotText': 'The icon travels as text.',
  'goal.monthsNotNumber': 'The number of months covered travels as a whole number.',
  'goal.horizonNotNumber': 'The horizon travels as a whole number of months.',
  'goal.accountIdsNotText': 'A linked account is named by its identifier, as text.',
  'goal.contributionIncomplete':
    'A regular contribution needs both an amount and a frequency, or neither.',
  'goal.accountNotYours': 'One of the linked accounts is not in your wealth.',
  'goal.accountNotEligible':
    'The safety cushion only accepts accounts with guaranteed capital and immediate availability: a current account or a savings passbook.',

  'credential.valueNotText': 'The key travels as text.',
  'credential.labelNotText': 'The label travels as text.',

  'mail.hostNotText': 'The server host travels as text.',
  'mail.portNotWhole': 'The port travels as a whole number.',
  'mail.secureNotBoolean': 'Implicit TLS travels as a boolean.',
  'mail.userNotText': 'The server username travels as text.',
  'mail.fromInvalid': 'The sender address is not a valid email address.',
  'mail.passwordNotText': 'The server password travels as text.',

  'backup.passphraseNotText': 'The passphrase travels as text.',
  'backup.wipePasswordNotText': 'The password travels as text.',

  'handOver.fieldNotText': "The letter's text travels as text.",
  'handOver.showAmountsNotBoolean': 'Showing the amounts travels as a boolean.',
  'handOver.excludedNotText': 'An account is named by its identifier, as text.',
  'relay.nameNotText': "Your relative's name travels as text.",
  'relay.nameEmpty': "Give your relative's name.",
  'relay.emailInvalid': "Your relative's address is not a valid email address.",
  'relay.ownEmail': 'Your relative needs an address of their own, not yours.',
  'relay.useCodeNotBoolean': 'Whether to use an opening code travels as a boolean.',
  'relay.tokenNotText': 'The link travels as text.',
  'relay.codeNotText': 'The opening code travels as text.',
  'relay.withExportNotBoolean': 'Whether to attach the export travels as a boolean.',
  'relay.renewNotBoolean': 'Whether to draw a new code travels as a boolean.',
  'relay.exportNeedsCode':
    'The full export only leaves sealed under an opening code: turn the code on to attach it.',
  'relay.noCode': 'This relay has no opening code.',
  'relay.codeUnreadable': 'The opening code cannot be read on this instance: draw a new one.',
  'relay.codeAlreadySent':
    'The letter left sealed under this code: stop the relay before drawing a new one.',
  'relay.trialLocked': 'Three trials today: the next one is possible in twenty-four hours.',
  'relay.inviteLocked':
    'Three invitations sent today: the next one can leave in twenty-four hours.',
  'relay.inviteSubject': 'You are asked to be a relative in Badlen',
  'relay.dossierExport':
    'The message also carries the full Badlen export, sealed under the same code. It cannot be read as it is: it is restored into a Badlen, under Settings, Data, “Import a file”, with this code as the passphrase.',
  'relay.exportTooLarge':
    'The full export was too heavy to go by email: only the letter is attached.',
  'relay.noMail':
    'The relay needs a mail server: the administration sets one under Settings, Administration.',
  'relay.localOnly':
    'This instance answers at an address only this machine can open: a link sent to your relative would lead nowhere.',
  'relay.notFound': 'No relay is set up.',
  'shareLink.gone': 'This link no longer works.',
  'shareLink.codeWrong': 'This code does not open the page.',
  'shareLink.locked': 'Too many tries: this link stays closed for twenty-four hours.',
  'shareLink.notFound': 'This link does not exist or is already revoked.',
  'shareLink.tokenNotText': 'The link must be text.',
  'shareLink.codeNotText': 'The code must be text.',
  'shareLink.noteNotText': 'The note must be text.',
  'shareLink.noteEmpty': 'Say who this link is for.',
  'shareLink.chartsInvalid': 'Choose at least one of the charts offered, with no repeat.',
  'shareLink.useCodeNotBoolean': 'The code must be on or off.',
  'relay.linkInvalid': 'This link is no longer valid.',
  'relay.inviteSpent': 'You have already accepted this role: this link can now only decline it.',
  'relay.codeWrong': 'This code does not open the file.',
  'relay.locked': 'Too many tries today: the page opens again in twenty-four hours.',
  'relay.remindSubject': 'Badlen: a sign of life, please',
  'relay.aliveButton': 'I am here',
  'relay.openApp': 'Open Badlen',
  'relay.changedSubject': 'Badlen: your relay has changed',
  'relay.heldSubject': 'Badlen: your relay is waiting for you',
  'relay.letterSubject': 'Badlen: your letter to your relatives has changed',
  'relay.letterBody':
    'Your letter to your relatives has just been changed. If this was not you, change your password and read it again under Settings, Hand-over.',
  'relay.stoppedBody':
    'The relay to your relative is stopped, and the online file closed if it was open. If this was not you, change your password.',
  'relay.viewedSubject': 'Badlen: your online file',
  'relay.lockedBody':
    'Five wrong codes were typed on the page of your file: it stays closed for twenty-four hours.',
  'relay.inviteButton': 'Confirm my address',
  'relay.dossierButton': 'See the file',
  'relay.dossierNot':
    'This letter says where to look; it gives no right over the accounts. If a death is confirmed, the notary settles the estate.',
  'letter.title': 'A letter to my family',
  'letter.from': 'drawn from Badlen, the app where I keep track of my wealth',
  'letter.message': 'A word',
  'letter.contacts': 'Who to call',
  'letter.papers': 'Where the papers are',
  'letter.accounts': 'Accounts and property',
  'letter.untracked': 'What Badlen does not track',
  'letter.notTitle': 'What this letter is not',
  'letter.notBody':
    'Neither a will nor a power of attorney: it opens no account and does not say who inherits what.',
  'letter.avNote': 'this contract goes to the beneficiaries it names, outside this letter',
  'letter.cryptoNote': 'without its recovery phrase it is lost: see “Where the papers are”',
  'letter.filename': 'letter-to-my-family.pdf',
  'notifications.targetNotText': 'The service address must be text.',
  'notifications.flagNotBoolean': 'This switch must be on or off.',
  'notifications.thresholdNotNumber': 'A threshold is a number of euros.',
  'notifications.targetInvalid':
    'That address cannot be used: write a full http or https address, with no username or password, and for ntfy with the topic name.',
  'notifications.targetBlocked':
    'That address leads somewhere Badlen refuses to call (a link-local, broadcast or unspecified address).',
  'notifications.targetMissing': 'Enter the service address before sending a test.',
  'notifications.noMail':
    'This instance has no mail server: an administrator can set one up in Administration.',
  'notifications.unreachable':
    'The service did not answer: check the address and that Badlen can reach it from its network.',
  'notifications.demo': 'The demonstration account cannot send notifications.',
  'notifications.testTitle': 'Badlen test',
  'notifications.testBody': 'If you can read this, the channel works.',
};

/** How many of a thing, so a bound of 1 does not read as a plural; the count is the decorator's. */
const frChars = (n: string): string => `${n} caractère${Number(n) > 1 ? 's' : ''}`;
const enChars = (n: string): string => `${n} character${Number(n) > 1 ? 's' : ''}`;
const frEntries = (n: string): string => `${n} entrée${Number(n) > 1 ? 's' : ''}`;
const enEntries = (n: string): string => `${n} entr${Number(n) > 1 ? 'ies' : 'y'}`;

/** Messages that need a value from the failure itself. */
const PARAMETERIZED = {
  /**
   * Why a password was refused, quoting the fragment that gives it away (one sentence per zxcvbn
   * pattern, picked in auth/password-strength.ts). Straight quotes: a password may end in a full stop.
   */
  'auth.passwordIsLeaked': {
    fr: (fragment: string) => `"${fragment}" figure dans les listes de mots de passe déjà éventés.`,
    en: (fragment: string) => `"${fragment}" is in the lists of already-leaked passwords.`,
  },
  'auth.passwordHasName': {
    fr: (fragment: string) => `"${fragment}" est un prénom ou un nom courant.`,
    en: (fragment: string) => `"${fragment}" is a common first or last name.`,
  },
  'auth.passwordHasCommonWord': {
    fr: (fragment: string) => `"${fragment}" est un mot courant, présent dans les dictionnaires.`,
    en: (fragment: string) => `"${fragment}" is a common word, and it is in the dictionaries.`,
  },
  'auth.passwordIsKeyboardWalk': {
    fr: (fragment: string) => `"${fragment}" suit les touches voisines du clavier.`,
    en: (fragment: string) => `"${fragment}" walks across neighbouring keys on the keyboard.`,
  },
  'auth.passwordRepeats': {
    fr: (fragment: string) => `Votre mot de passe répète "${fragment}".`,
    en: (fragment: string) => `Your password repeats "${fragment}".`,
  },
  'auth.passwordIsSequence': {
    fr: (fragment: string) => `"${fragment}" est une suite (1234, abcd).`,
    en: (fragment: string) => `"${fragment}" is a run (1234, abcd).`,
  },
  'auth.passwordHasDate': {
    fr: (fragment: string) => `"${fragment}" se lit comme une date ou une année.`,
    en: (fragment: string) => `"${fragment}" reads as a date or a year.`,
  },
  'apiKey.unknownScope': {
    fr: (scope: string) => `Droit inconnu\u202f: ${scope}`,
    en: (scope: string) => `Unknown scope: ${scope}`,
  },
  'apiKey.missingScope': {
    fr: (scopes: string) => `Droit manquant\u202f: ${scopes}`,
    en: (scopes: string) => `Missing scope: ${scopes}`,
  },
  'credential.unknownProvider': {
    fr: (provider: string) => `Fournisseur inconnu\u202f: ${provider}`,
    en: (provider: string) => `Unknown provider: ${provider}`,
  },
  'asset.unknownCryptoTicker': {
    fr: (symbol: string) => `Ticker crypto "${symbol}" introuvable (ex. BTC, ETH, SOL, ADA, XRP).`,
    en: (symbol: string) => `Crypto ticker "${symbol}" not found (e.g. BTC, ETH, SOL, ADA, XRP).`,
  },
  // Nothing converts money: refused rather than quietly taken for euros.
  'account.currencyNotConverted': {
    fr: (currency: string) =>
      `Les comptes en ${currency} ne sont pas gérés\u202f: aucune conversion de devise n'est faite, ` +
      `et un solde en ${currency} serait compté en euros. Utilisez EUR.`,
    en: (currency: string) =>
      `Accounts in ${currency} are not supported: no currency conversion happens here, and a ` +
      `${currency} balance would be counted as euros. Use EUR.`,
  },
  'asset.invalidIsin': {
    fr: (isin: string) => `ISIN invalide\u202f: ${isin}`,
    en: (isin: string) => `Invalid ISIN: ${isin}`,
  },
  'asset.noInstrument': {
    fr: (isin: string) => `Aucun instrument trouvé pour ${isin}`,
    en: (isin: string) => `No instrument found for ${isin}`,
  },
  // Separate from "unknown ticker", so an outage is not read as the reader's mistake.
  'source.unavailable': {
    fr: (source: string) =>
      `${source} est injoignable pour l'instant. Aucune valeur n'a été inventée\u202f: réessayez plus tard.`,
    en: (source: string) =>
      `${source} is unreachable right now. No value was made up: try again later.`,
  },
  // A refresh asked again too soon: says when one will work.
  'price.refreshTooSoon': {
    fr: (delay: string) => `Ce cours vient d'être rafraîchi. Réessayez dans ${delay}.`,
    en: (delay: string) => `This price was just refreshed. Try again in ${delay}.`,
  },
  'account.addressTaken': {
    fr: (name: string) =>
      `Le portefeuille «\u00a0${name}\u00a0» suit déjà cette adresse. Déliez-la d'abord de ce portefeuille.`,
    en: (name: string) =>
      `The wallet "${name}" already reads this address. Unlink it from that wallet first.`,
  },
  'chain.invalidBtcAddress': {
    fr: (address: string) => `Adresse BTC invalide\u202f: ${address}`,
    en: (address: string) => `Invalid BTC address: ${address}`,
  },
  'chain.invalidEthAddress': {
    fr: (address: string) => `Adresse ETH invalide\u202f: ${address}`,
    en: (address: string) => `Invalid ETH address: ${address}`,
  },
  'ai.apiError': {
    fr: (detail: string) => `Erreur API Claude\u202f: ${detail}`,
    en: (detail: string) => `Claude API error: ${detail}`,
  },
  /**
   * A query value the route does not understand, refused rather than replaced by a fallback.
   * The accepted list is handed in from the derived source, so it cannot drift from the route.
   */
  'accounts.unknownWindow': {
    fr: (sent: string, accepted: string) =>
      `Fenêtre inconnue\u202f: ${sent}. Les fenêtres sont ${accepted}.`,
    en: (sent: string, accepted: string) => `Unknown window: ${sent}. The windows are ${accepted}.`,
  },
  'dashboard.unknownCategory': {
    fr: (sent: string, accepted: string) =>
      `Catégorie de comptes inconnue\u202f: ${sent}. Les catégories sont ${accepted}.`,
    en: (sent: string, accepted: string) =>
      `Unknown account category: ${sent}. The categories are ${accepted}.`,
  },
  'dashboard.unknownComposition': {
    fr: (sent: string, accepted: string) =>
      `Décomposition inconnue\u202f: ${sent}. Ce tableau de bord décompose ${accepted}.`,
    en: (sent: string, accepted: string) =>
      `Unknown decomposition: ${sent}. This dashboard decomposes ${accepted}.`,
  },
  'dashboard.unknownSeries': {
    fr: (sent: string, accepted: string) =>
      `Découpe de la courbe inconnue\u202f: ${sent}. La seule découpe est ${accepted}.`,
    en: (sent: string, accepted: string) =>
      `Unknown cut of the curve: ${sent}. The only cut is ${accepted}.`,
  },
  // Names the value: the caller is web code that misspelled a key.
  'achievement.unknownSignal': {
    fr: (key: string) => `Succès inconnu\u202f: ${key}`,
    en: (key: string) => `Unknown achievement: ${key}`,
  },
  // Refused whole: a half-read would drop the unknown keys in silence.
  'restore.unknownVersion': {
    fr: (version: string) =>
      `Version d'export inconnue\u202f: ${version}. Cette version de Badlen lit les versions 1, 2, 3 et 4.`,
    en: (version: string) =>
      `Unknown export version: ${version}. This build of Badlen reads versions 1, 2, 3 and 4.`,
  },
  // An amount as a JSON number has already been through a double.
  'restore.amountAsNumber': {
    fr: (field: string) =>
      `Le fichier porte un montant en nombre JSON sur "${field}". Un montant se transmet ` +
      `en texte\u202f: "12.34" et non 12.34, sans quoi ses derniers chiffres sont déjà perdus. ` +
      "Rien n'a été restauré.",
    en: (field: string) =>
      `The file carries an amount written as a JSON number at "${field}". An amount travels ` +
      `as text: "12.34" and not 12.34, or its last digits are gone before anything reads it. ` +
      'Nothing was restored.',
  },
  // A net worth wider than its column; the figure is the diagnosis.
  'snapshot.outOfRange': {
    fr: (figure: string, ceiling: string) =>
      `Le patrimoine calculé (${figure}) dépasse ${ceiling}, le montant le plus large que ` +
      "cette base sache écrire, et le point d'historique du jour n'a donc pas été " +
      'enregistré. Vos données sont en place\u202f: seul ce point manque.',
    en: (figure: string, ceiling: string) =>
      `The computed net worth (${figure}) is past ${ceiling}, the widest amount this ` +
      "database can write, so today's history point was not recorded. Your data is in " +
      'place: only that point is missing.',
  },

  // Rate limiting; the value is a delay rendered by formatRetryDelay.
  'throttle.tooManyAttempts': {
    fr: (delay: string) => `Trop de tentatives. Réessayez dans ${delay}.`,
    en: (delay: string) => `Too many attempts. Try again in ${delay}.`,
  },
  'throttle.tooManyRequests': {
    fr: (delay: string) => `Trop de requêtes. Réessayez dans ${delay}.`,
    en: (delay: string) => `Too many requests. Try again in ${delay}.`,
  },

  // The schema refusals that quote a threshold or an accepted set. Every figure comes from the
  // refusing decorator (`saysLimit`, `DecimalString`), so no sentence here can outlive its bound.

  // The shapes an amount, a quantity or a rate is allowed to take (decimal-input.ts).
  'decimal.amount': {
    fr: (decimals: string, digits: string) =>
      `Un montant s'écrit en chiffres, point décimal, sans séparateur de milliers\u202f: ` +
      `${decimals} décimales au maximum et ${digits} chiffres au maximum devant le point. ` +
      'Le signe moins est accepté.',
    en: (decimals: string, digits: string) =>
      `An amount is written in digits, dot decimal, no thousands separator: ${decimals} ` +
      `decimals at most and ${digits} digits at most before the dot. A minus sign is allowed.`,
  },
  'decimal.positiveAmount': {
    fr: (decimals: string, digits: string) =>
      `Ce montant s'écrit en chiffres, sans signe, point décimal, sans séparateur de ` +
      `milliers\u202f: ${decimals} décimales au maximum et ${digits} chiffres au maximum devant le point.`,
    en: (decimals: string, digits: string) =>
      `This amount is written in digits, unsigned, dot decimal, no thousands separator: ` +
      `${decimals} decimals at most and ${digits} digits at most before the dot.`,
  },
  'decimal.quantity': {
    fr: (decimals: string, digits: string) =>
      `Une quantité s'écrit en chiffres, sans signe, point décimal\u202f: ${decimals} décimales ` +
      `au maximum et ${digits} chiffres au maximum devant le point.`,
    en: (decimals: string, digits: string) =>
      `A quantity is written in digits, unsigned, dot decimal: ${decimals} decimals at most ` +
      `and ${digits} digits at most before the dot.`,
  },
  'decimal.lotDecimal': {
    fr: (decimals: string, digits: string) =>
      `Cette valeur s'écrit en chiffres, sans signe, point décimal\u202f: ${decimals} décimales ` +
      `au maximum et ${digits} chiffres au maximum devant le point.`,
    en: (decimals: string, digits: string) =>
      `This value is written in digits, unsigned, dot decimal: ${decimals} decimals at most ` +
      `and ${digits} digits at most before the dot.`,
  },
  'decimal.percent': {
    fr: (decimals: string, max: string) =>
      `Un pourcentage s'écrit entre 0 et ${max}, point décimal, ${decimals} décimales au maximum.`,
    en: (decimals: string, max: string) =>
      `A percentage is written between 0 and ${max}, dot decimal, ${decimals} decimals at most.`,
  },

  // Sign-up, sign-in and the password screens.
  'auth.usernameTooShort': {
    fr: (n: string) => `L'identifiant fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The username is ${enChars(n)} at the shortest.`,
  },
  'auth.usernameTooLong': {
    fr: (n: string) => `L'identifiant fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The username is ${enChars(n)} at the longest.`,
  },
  'auth.passwordTooShort': {
    fr: (n: string) => `Le mot de passe fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The password is ${enChars(n)} at the shortest.`,
  },
  'auth.passwordTooLong': {
    fr: (n: string) => `Le mot de passe fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The password is ${enChars(n)} at the longest.`,
  },
  'auth.codeFormat': {
    fr: (digits: string) => `Le code fait ${digits} chiffres.`,
    en: (digits: string) => `The code is ${digits} digits.`,
  },
  'auth.identifierTooLong': {
    fr: (n: string) => `L'identifiant fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The username is ${enChars(n)} at the longest.`,
  },
  'auth.recoveryCodeTooLong': {
    fr: (n: string) => `Le code de récupération fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The recovery code is ${enChars(n)} at the longest.`,
  },
  'auth.firstNameTooLong': {
    fr: (n: string) => `Le prénom fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The first name is ${enChars(n)} at the longest.`,
  },
  'auth.lastNameTooLong': {
    fr: (n: string) => `Le nom fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The last name is ${enChars(n)} at the longest.`,
  },
  'auth.resetTokenTooLong': {
    fr: (n: string) => `Le jeton de réinitialisation fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The reset token is ${enChars(n)} at the longest.`,
  },

  // Display preferences.
  'preferences.skinTooLong': {
    fr: (n: string) => `L'identifiant de palette fait ${frChars(n)} au maximum.`,
    en: (n: string) => `A palette id is ${enChars(n)} at the longest.`,
  },
  'auth.avatarIconUnknown': {
    fr: (icons: string) => `L'icône d'avatar se choisit parmi\u202f: ${icons}.`,
    en: (icons: string) => `The avatar icon is one of: ${icons}.`,
  },
  'auth.avatarColorUnknown': {
    fr: (colors: string) => `La couleur d'avatar se choisit parmi\u202f: ${colors}.`,
    en: (colors: string) => `The avatar colour is one of: ${colors}.`,
  },
  'preferences.themeModeUnknown': {
    fr: (modes: string) => `Le thème se choisit parmi\u202f: ${modes}.`,
    en: (modes: string) => `The theme is one of: ${modes}.`,
  },
  'admin.roleUnknown': {
    fr: (roles: string) => `Le rôle se choisit parmi\u202f: ${roles}.`,
    en: (roles: string) => `The role is one of: ${roles}.`,
  },
  'preferences.colorVisionUnknown': {
    fr: (modes: string) => `La vision des couleurs se choisit parmi\u202f: ${modes}.`,
    en: (modes: string) => `The colour vision is one of: ${modes}.`,
  },
  'preferences.gradientUnknown': {
    fr: (kinds: string) => `Le dégradé se choisit parmi\u202f: ${kinds}.`,
    en: (kinds: string) => `The gradient is one of: ${kinds}.`,
  },
  'preferences.langUnknown': {
    fr: (langs: string) => `La langue se choisit parmi\u202f: ${langs}.`,
    en: (langs: string) => `The language is one of: ${langs}.`,
  },
  'preferences.windowUnknown': {
    fr: (windows: string) => `La période se choisit parmi\u202f: ${windows}.`,
    en: (windows: string) => `The period is one of: ${windows}.`,
  },
  'preferences.dateFormatUnknown': {
    fr: (formats: string) => `Le format de date se choisit parmi\u202f: ${formats}.`,
    en: (formats: string) => `The date format is one of: ${formats}.`,
  },
  // Shared by the preference and the `?benchmark=` of GET /analytics/performance.
  'preferences.benchmarkUnknown': {
    fr: (keys: string) => `L'indice de référence se choisit parmi\u202f: ${keys}.`,
    en: (keys: string) => `The reference index is one of: ${keys}.`,
  },
  'preferences.hiddenTilesTooMany': {
    fr: (n: string) => `La liste des tuiles masquées porte ${frEntries(n)} au maximum.`,
    en: (n: string) => `The hidden-tile list holds ${enEntries(n)} at the most.`,
  },
  'preferences.hiddenTimelineTooMany': {
    fr: (n: string) => `La liste des repères masqués porte ${frEntries(n)} au maximum.`,
    en: (n: string) => `The hidden-marker list holds ${enEntries(n)} at the most.`,
  },
  'preferences.hiddenTimelineKeyTooLong': {
    fr: (n: string) => `Le nom d'un repère masqué fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The name of a hidden marker is ${enChars(n)} at the longest.`,
  },
  'preferences.dismissedSuggestionsTooMany': {
    fr: (n: string) => `La liste des suggestions écartées porte ${frEntries(n)} au maximum.`,
    en: (n: string) => `The dismissed-suggestion list holds ${enEntries(n)} at the most.`,
  },
  'preferences.dismissedRecurringTooMany': {
    fr: (n: string) =>
      `La liste des dépenses écartées des récurrentes porte ${frEntries(n)} au maximum.`,
    en: (n: string) =>
      `The list of expenses taken off the recurring list holds ${enEntries(n)} at the most.`,
  },
  'preferences.dismissedRecurringTooLong': {
    fr: (n: string) =>
      `Le nom d'une dépense écartée des récurrentes fait ${frChars(n)} au maximum.`,
    en: (n: string) =>
      `The name of an expense taken off the recurring list is ${enChars(n)} at the longest.`,
  },
  'preferences.dismissedSuggestionTooLong': {
    fr: (n: string) => `Le nom d'une suggestion écartée fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The name of a dismissed suggestion is ${enChars(n)} at the longest.`,
  },
  'preferences.hiddenTileTooLong': {
    fr: (n: string) => `Le nom d'une tuile masquée fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The name of a hidden tile is ${enChars(n)} at the longest.`,
  },
  'preferences.whatsNewSeenTooLong': {
    fr: (n: string) => `La version des nouveautés lue fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The What's new version read is ${enChars(n)} at the longest.`,
  },
  'preferences.overviewSplitTooSmall': {
    fr: (n: string) => `La part de la courbe dans la synthèse fait ${n}\u202f% au minimum.`,
    en: (n: string) => `The curve's share of the overview is ${n}% at the smallest.`,
  },
  'preferences.overviewSplitTooLarge': {
    fr: (n: string) => `La part de la courbe dans la synthèse fait ${n}\u202f% au maximum.`,
    en: (n: string) => `The curve's share of the overview is ${n}% at the largest.`,
  },

  // Accounts.
  'account.nameTooShort': {
    fr: (n: string) => `Le nom du compte fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The account name is ${enChars(n)} at the shortest.`,
  },
  'account.nameTooLong': {
    fr: (n: string) => `Le nom du compte fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The account name is ${enChars(n)} at the longest.`,
  },
  'account.typeUnknown': {
    fr: (types: string) => `Le type de compte se choisit parmi\u202f: ${types}.`,
    en: (types: string) => `The account type is one of: ${types}.`,
  },
  'account.institutionTooLong': {
    fr: (n: string) => `L'établissement fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The institution is ${enChars(n)} at the longest.`,
  },
  'account.currencyTooLong': {
    fr: (n: string) => `La devise fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The currency is ${enChars(n)} at the longest.`,
  },
  'account.chainUnknown': {
    fr: (chains: string) => `La chaîne se choisit parmi\u202f: ${chains}.`,
    en: (chains: string) => `The chain is one of: ${chains}.`,
  },
  'account.addressTooLong': {
    fr: (n: string) => `L'adresse fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The address is ${enChars(n)} at the longest.`,
  },
  'account.realEstateKindUnknown': {
    fr: (kinds: string) => `Le type de bien se choisit parmi\u202f: ${kinds}.`,
    en: (kinds: string) => `The kind of property is one of: ${kinds}.`,
  },
  'account.savingsProductUnknown': {
    fr: (products: string) => `Le type de livret se choisit parmi\u202f: ${products}.`,
    en: (products: string) => `The savings product is one of: ${products}.`,
  },
  'account.linkedAccountIdTooLong': {
    fr: (n: string) => `L'identifiant du bien financé fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The id of the funded property is ${enChars(n)} at the longest.`,
  },
  'account.loanTermMonthsTooSmall': {
    fr: (n: string) => `La durée du prêt part de ${n} mois.`,
    en: (n: string) => `The loan term starts at ${n} month(s).`,
  },
  'account.loanTermMonthsTooLarge': {
    fr: (n: string) => `La durée du prêt va jusqu'à ${n} mois.`,
    en: (n: string) => `The loan term goes up to ${n} months.`,
  },

  // Dated balances.
  'balance.changeKindUnknown': {
    fr: (kinds: string) => `Ce qu'un écart de solde était se choisit parmi\u202f: ${kinds}.`,
    en: (kinds: string) => `What a balance step was is one of: ${kinds}.`,
  },

  // Held lines.
  'holding.symbolTooShort': {
    fr: (n: string) => `Le ticker fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The ticker is ${enChars(n)} at the shortest.`,
  },
  'holding.symbolTooLong': {
    fr: (n: string) => `Le ticker fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The ticker is ${enChars(n)} at the longest.`,
  },
  'holding.isinTooShort': {
    fr: (n: string) => `L'ISIN fait ${frChars(n)} au minimum.`,
    en: (n: string) => `An ISIN is ${enChars(n)} at the shortest.`,
  },
  'holding.isinTooLong': {
    fr: (n: string) => `L'ISIN fait ${frChars(n)} au maximum.`,
    en: (n: string) => `An ISIN is ${enChars(n)} at the longest.`,
  },
  'holding.occurrenceTooSmall': {
    fr: (n: string) => `Le rang de l'achat part de ${n}.`,
    en: (n: string) => `The rank of the purchase starts at ${n}.`,
  },

  // Dated lots.
  'lot.sideUnknown': {
    fr: (sides: string) => `Le sens du lot se choisit parmi\u202f: ${sides}.`,
    en: (sides: string) => `The side of the lot is one of: ${sides}.`,
  },

  // Operations.
  'import.transactionsTooMany': {
    fr: (n: string) =>
      `Un lot porte ${n} opérations au maximum\u202f; envoyez le relevé en plusieurs fois.`,
    en: (n: string) =>
      `One batch holds ${n} operations at the most; send the statement in several calls.`,
  },
  'statement.fileTooLarge': {
    fr: (mb: string) => `Un relevé pèse ${mb}\u202fMo au plus.`,
    en: (mb: string) => `A statement weighs ${mb} MB at most.`,
  },
  'statement.delimiterUnknown': {
    fr: (set: string) => `Le séparateur se choisit parmi\u202f: ${set}.`,
    en: (set: string) => `The delimiter is one of: ${set}.`,
  },
  'statement.dateOrderUnknown': {
    fr: (set: string) => `L'ordre de la date se choisit parmi\u202f: ${set}.`,
    en: (set: string) => `The order of the date is one of: ${set}.`,
  },
  'statement.decimalUnknown': {
    fr: (set: string) => `Le séparateur décimal se choisit parmi\u202f: ${set}.`,
    en: (set: string) => `The decimal separator is one of: ${set}.`,
  },
  'statement.rowDate': {
    fr: (row: string, value: string) =>
      `Ligne ${row}\u202f: "${value}" ne se lit pas comme une date.`,
    en: (row: string, value: string) => `Line ${row}: "${value}" does not read as a date.`,
  },
  'statement.rowAmount': {
    fr: (row: string, value: string) =>
      `Ligne ${row}\u202f: "${value}" ne se lit pas comme un montant.`,
    en: (row: string, value: string) => `Line ${row}: "${value}" does not read as an amount.`,
  },
  'statement.rowDateMissing': {
    fr: (row: string) => `Ligne ${row}\u202f: la date manque.`,
    en: (row: string) => `Line ${row}: the date is missing.`,
  },
  'statement.rowAmountMissing': {
    fr: (row: string) => `Ligne ${row}\u202f: le montant manque.`,
    en: (row: string) => `Line ${row}: the amount is missing.`,
  },
  'statement.rowState': {
    fr: (row: string, state: string) =>
      `Ligne ${row}\u202f: opération marquée "${state}" par la banque, sans mouvement d'argent, non importée.`,
    en: (row: string, state: string) =>
      `Line ${row}: an operation the bank marks "${state}", which moved no money, not imported.`,
  },
  'statement.manyAccounts': {
    fr: (ids: string) =>
      `Ce fichier porte les relevés de plusieurs comptes (${ids})\u202f: exportez-les un par un depuis votre banque, puis importez chacun dans son compte. Rien n'a été écrit.`,
    en: (ids: string) =>
      `This file holds the statements of several accounts (${ids}): export them one at a time from your bank, then import each into its own account. Nothing was written.`,
  },
  'statement.rowLabel': {
    fr: (row: string) => `Ligne ${row}\u202f: le libellé est vide.`,
    en: (row: string) => `Line ${row}: the label is empty.`,
  },
  'restore.listTooLong': {
    fr: (path: string, n: string) =>
      `Ce fichier porte plus de ${n} éléments dans ${path}\u202f; aucun export n'en compte autant.`,
    en: (path: string, n: string) =>
      `This file carries more than ${n} items in ${path}; no export holds that many.`,
  },
  'restore.dayOutOfReach': {
    fr: (from: string, to: string) =>
      `Ligne datée hors de la fenêtre acceptée, du ${from} au ${to}\u202f: non restaurée.`,
    en: (from: string, to: string) =>
      `A row dated outside the accepted window, ${from} to ${to}: not restored.`,
  },
  'transaction.choicesTooMany': {
    fr: (n: string) => `Une validation porte ${n} propositions au maximum.`,
    en: (n: string) => `One approval holds ${n} proposals at the most.`,
  },
  'transaction.labelTooShort': {
    fr: (n: string) => `Le libellé fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The label is ${enChars(n)} at the shortest.`,
  },
  'account.detailsTooLarge': {
    fr: (n: string) => `La fiche du bien fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The property sheet is ${enChars(n)} at the longest.`,
  },
  'transaction.labelTooLong': {
    fr: (n: string) => `Le libellé fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The label is ${enChars(n)} at the longest.`,
  },
  'transaction.currencyTooLong': {
    fr: (n: string) => `La devise fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The currency is ${enChars(n)} at the longest.`,
  },
  'transaction.noteTooLong': {
    fr: (n: string) => `La note fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The note is ${enChars(n)} at the longest.`,
  },
  'transaction.searchTooLong': {
    fr: (n: string) => `Le terme recherché fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The search term is ${enChars(n)} at the longest.`,
  },
  'transaction.typeUnknown': {
    fr: (types: string) => `Le type d'opération se choisit parmi\u202f: ${types}.`,
    en: (types: string) => `The kind of operation is one of: ${types}.`,
  },
  'transaction.directionUnknown': {
    fr: (directions: string) => `Le sens se choisit parmi\u202f: ${directions}.`,
    en: (directions: string) => `The direction is one of: ${directions}.`,
  },
  'transaction.sortUnknown': {
    fr: (sorts: string) => `Le tri se choisit parmi\u202f: ${sorts}.`,
    en: (sorts: string) => `The sort is one of: ${sorts}.`,
  },
  'transaction.orderUnknown': {
    fr: (orders: string) => `L'ordre se choisit parmi\u202f: ${orders}.`,
    en: (orders: string) => `The order is one of: ${orders}.`,
  },
  'transaction.limitTooSmall': {
    fr: (n: string) => `Une page porte ${n} opération au minimum.`,
    en: (n: string) => `A page holds ${n} operation at the least.`,
  },
  'transaction.limitTooLarge': {
    fr: (n: string) => `Une page porte ${n} opérations au maximum.`,
    en: (n: string) => `A page holds ${n} operations at the most.`,
  },

  // Movements of a perimeter of accounts.
  'movement.accountsTooLong': {
    fr: (n: string) => `La liste des comptes fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The list of accounts is ${enChars(n)} at the longest.`,
  },
  'movement.limitTooSmall': {
    fr: (n: string) => `Une page porte ${n} mouvement au minimum.`,
    en: (n: string) => `A page holds ${n} movement at the least.`,
  },
  'movement.limitTooLarge': {
    fr: (n: string) => `Une page porte ${n} mouvements au maximum.`,
    en: (n: string) => `A page holds ${n} movements at the most.`,
  },

  // Categories and categorization rules.
  'category.nameTooShort': {
    fr: (n: string) => `Le nom de la catégorie fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The category name is ${enChars(n)} at the shortest.`,
  },
  'category.nameTooLong': {
    fr: (n: string) => `Le nom de la catégorie fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The category name is ${enChars(n)} at the longest.`,
  },
  'rule.patternTooShort': {
    fr: (n: string) => `Le motif fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The pattern is ${enChars(n)} at the shortest.`,
  },
  'rule.patternTooLong': {
    fr: (n: string) => `Le motif fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The pattern is ${enChars(n)} at the longest.`,
  },
  'rule.categoryIdTooShort': {
    fr: (n: string) => `L'identifiant de la catégorie fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The category id is ${enChars(n)} at the shortest.`,
  },
  'rule.priorityTooSmall': {
    fr: (n: string) => `La priorité part de ${n}.`,
    en: (n: string) => `The priority starts at ${n}.`,
  },
  'rule.priorityTooLarge': {
    fr: (n: string) => `La priorité va jusqu'à ${n}.`,
    en: (n: string) => `The priority goes up to ${n}.`,
  },
  'statement.columnTooSmall': {
    fr: (n: string) => `Les colonnes se comptent à partir de ${n}.`,
    en: (n: string) => `Columns are counted from ${n}.`,
  },
  'statement.columnTooLarge': {
    fr: (n: string) => `Les colonnes se comptent jusqu'à ${n}.`,
    en: (n: string) => `Columns are counted up to ${n}.`,
  },
  // A second rule on one pattern would be dead weight; names where the merchant already goes.
  'rule.duplicate': {
    fr: (pattern: string, where: string) =>
      `Ce motif est déjà enregistré\u202f: "${pattern}" classe ces opérations dans "${where}". ` +
      `Modifiez cette règle depuis la page Catégories.`,
    en: (pattern: string, where: string) =>
      `This pattern is already saved: "${pattern}" files these operations under "${where}". ` +
      `Change that rule from the Categories page.`,
  },

  'rule.tooMany': {
    fr: (n: string) =>
      `Vous avez atteint ${n} règles, le maximum. Supprimez-en une avant d'en ajouter une autre.`,
    en: (n: string) =>
      `You have reached ${n} rules, the maximum. Delete one before adding another.`,
  },
  'category.tooMany': {
    fr: (n: string) =>
      `Vous avez atteint ${n} catégories, le maximum. Supprimez-en une avant d'en ajouter une autre.`,
    en: (n: string) =>
      `You have reached ${n} categories, the maximum. Delete one before adding another.`,
  },
  'restore.categoriesPastCap': {
    fr: (n: string) => `Catégorie au-delà des ${n} permises\u202f: non restaurée.`,
    en: (n: string) => `A category past the ${n} allowed: not restored.`,
  },
  'restore.rulesPastCap': {
    fr: (n: string) => `Règle de catégorisation au-delà des ${n} permises\u202f: non restaurée.`,
    en: (n: string) => `A categorization rule past the ${n} allowed: not restored.`,
  },

  // API keys.
  'apiKey.nameTooShort': {
    fr: (n: string) => `Le nom de la clé fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The key name is ${enChars(n)} at the shortest.`,
  },
  'apiKey.nameTooLong': {
    fr: (n: string) => `Le nom de la clé fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The key name is ${enChars(n)} at the longest.`,
  },
  'apiKey.scopesUnknown': {
    fr: (scopes: string) => `Les droits se choisissent parmi\u202f: ${scopes}.`,
    en: (scopes: string) => `The scopes are chosen among: ${scopes}.`,
  },

  // Achievements.
  'achievement.keyTooLong': {
    fr: (n: string) => `La clé du succès fait ${frChars(n)} au maximum.`,
    en: (n: string) => `An achievement key is ${enChars(n)} at the longest.`,
  },
  'achievement.keysTooMany': {
    fr: (n: string) => `La liste porte ${frEntries(n)} au maximum.`,
    en: (n: string) => `The list holds ${enEntries(n)} at the most.`,
  },

  // Budget.
  'budget.windowUnknown': {
    fr: (windows: string) => `La période se choisit parmi\u202f: ${windows}.`,
    en: (windows: string) => `The period is one of: ${windows}.`,
  },
  'budget.monthAlignedUnknown': {
    fr: (values: string) => `Le calage sur les mois pleins se choisit parmi\u202f: ${values}.`,
    en: (values: string) => `Snapping to whole months is one of: ${values}.`,
  },
  'budget.monthsTooSmall': {
    fr: (n: string) => `La série porte ${n} mois au minimum.`,
    en: (n: string) => `The series holds ${n} month at the least.`,
  },
  'budget.monthsTooMany': {
    fr: (n: string) => `La série porte ${n} mois au maximum.`,
    en: (n: string) => `The series holds ${n} months at the most.`,
  },

  // Analytics.
  'analytics.rateTooSmall': {
    fr: (n: string) => `Le taux part de ${n}\u202f%.`,
    en: (n: string) => `The rate starts at ${n}%.`,
  },
  'analytics.rateTooLarge': {
    fr: (n: string) => `Le taux plafonne à ${n}\u202f%.`,
    en: (n: string) => `The rate stops at ${n}%.`,
  },

  // Investor profile.
  'profile.retirementAgeTooSmall': {
    fr: (n: string) => `L'âge de départ à la retraite part de ${n} ans.`,
    en: (n: string) => `The retirement age starts at ${n}.`,
  },
  'profile.retirementAgeTooLarge': {
    fr: (n: string) => `L'âge de départ à la retraite plafonne à ${n} ans.`,
    en: (n: string) => `The retirement age stops at ${n}.`,
  },
  'profile.birthDateTooLong': {
    fr: (n: string) => `La date de naissance fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The date of birth is ${enChars(n)} at the longest.`,
  },
  'profile.proTooLong': {
    fr: (n: string) => `La situation professionnelle fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The professional situation is ${enChars(n)} at the longest.`,
  },
  'profile.dependentsTooSmall': {
    fr: (n: string) => `Le nombre de personnes à charge part de ${n}.`,
    en: (n: string) => `The number of dependents starts at ${n}.`,
  },
  'profile.dependentsTooMany': {
    fr: (n: string) => `Le nombre de personnes à charge plafonne à ${n}.`,
    en: (n: string) => `The number of dependents stops at ${n}.`,
  },
  'profile.salaryTooSmall': {
    fr: (n: string) => `Le revenu part de ${n}.`,
    en: (n: string) => `The income starts at ${n}.`,
  },
  'profile.fixedExpensesTooSmall': {
    fr: (n: string) => `Les charges fixes partent de ${n}.`,
    en: (n: string) => `The fixed expenses start at ${n}.`,
  },
  'profile.taxRateTooSmall': {
    fr: (n: string) => `Le taux d'imposition part de ${n}\u202f%.`,
    en: (n: string) => `The tax rate starts at ${n}%.`,
  },
  'profile.taxRateTooLarge': {
    fr: (n: string) => `Le taux d'imposition plafonne à ${n}\u202f%.`,
    en: (n: string) => `The tax rate stops at ${n}%.`,
  },
  'goal.nameTooShort': {
    fr: (n: string) => `Le nom de l'objectif fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The goal name is ${enChars(n)} at the shortest.`,
  },
  'goal.nameTooLong': {
    fr: (n: string) => `Le nom de l'objectif fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The goal name is ${enChars(n)} at the longest.`,
  },
  'goal.iconTooLong': {
    fr: (n: string) => `Le nom de l'icône fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The icon name is ${enChars(n)} at the longest.`,
  },
  'goal.monthsTooSmall': {
    fr: (n: string) => `Le nombre de mois couverts part de ${n}.`,
    en: (n: string) => `The number of months covered starts at ${n}.`,
  },
  'goal.monthsTooMany': {
    fr: (n: string) => `Le nombre de mois couverts plafonne à ${n}.`,
    en: (n: string) => `The number of months covered stops at ${n}.`,
  },
  'goal.horizonTooSmall': {
    fr: (n: string) => `L'horizon part de ${n} mois.`,
    en: (n: string) => `The horizon starts at ${n} month(s).`,
  },
  'goal.horizonTooMany': {
    fr: (n: string) => `L'horizon plafonne à ${n} mois, soit trente ans.`,
    en: (n: string) => `The horizon stops at ${n} months, which is thirty years.`,
  },
  'timeline.skipTooSmall': {
    fr: (n: string) => `Le nombre de suggestions déjà vues vaut ${n} au minimum.`,
    en: (n: string) => `The number of suggestions already seen is ${n} at the least.`,
  },
  'timeline.unknownFloor': {
    fr: (list: string) => `Seuil de suggestion inconnu. Attendu\u202f: ${list}.`,
    en: (list: string) => `Unknown suggestion floor. Expected: ${list}.`,
  },
  'lifeEvent.unknownType': {
    fr: (list: string) => `Type d'événement inconnu. Attendu\u202f: ${list}.`,
    en: (list: string) => `Unknown event type. Expected: ${list}.`,
  },
  'lifeEvent.unknownPrecision': {
    fr: (list: string) => `Précision de date inconnue. Attendu\u202f: ${list}.`,
    en: (list: string) => `Unknown date precision. Expected: ${list}.`,
  },
  'handOver.fieldTooLong': {
    fr: (n: string) => `Chaque partie de la lettre fait ${frChars(n)} au maximum.`,
    en: (n: string) => `Each part of the letter is ${enChars(n)} at the longest.`,
  },
  'relay.nameTooLong': {
    fr: (n: string) => `Le nom de votre proche fait ${frChars(n)} au maximum.`,
    en: (n: string) => `Your relative's name is ${enChars(n)} at the longest.`,
  },
  'relay.remindBody': {
    fr: (since: string, relative: string, day: string) =>
      `Badlen n'a pas eu de nouvelles de vous depuis le ${since}. Si rien ne vient, ${relative} recevra votre lettre le ${day}. Un clic suffit pour repousser l'échéance.`,
    en: (since: string, relative: string, day: string) =>
      `Badlen has heard nothing from you since ${since}. If nothing comes, ${relative} will receive your letter on ${day}. One click is enough to put it off.`,
  },
  'relay.lastSubject': {
    fr: (relative: string) => `Dans 7 jours, ${relative} recevra votre dossier`,
    en: (relative: string) => `In 7 days, ${relative} will receive your file`,
  },
  'relay.lastBody': {
    fr: (relative: string, day: string) =>
      `Sans nouvelles de vous d'ici le ${day}, Badlen enverra votre lettre à ${relative}. C'est le dernier message avant cela.`,
    en: (relative: string, day: string) =>
      `With no word from you by ${day}, Badlen will send your letter to ${relative}. This is the last message before it does.`,
  },
  'relay.openedSubject': {
    fr: (relative: string) => `Votre dossier a été ouvert à ${relative}`,
    en: (relative: string) => `Your file has been opened to ${relative}`,
  },
  'relay.openedBody': {
    fr: (relative: string, until: string) =>
      `Badlen est resté sans nouvelles de vous et a envoyé votre lettre à ${relative}, consultable en ligne jusqu'au ${until}. Si c'est une erreur, connectez-vous et arrêtez le relais\u202f: l'accès en ligne se ferme aussitôt. Le PDF déjà envoyé ne se reprend pas.`,
    en: (relative: string, until: string) =>
      `Badlen heard nothing from you and sent your letter to ${relative}, who can read it online until ${until}. If this is a mistake, sign in and stop the relay: the online access closes at once. The PDF already sent cannot be taken back.`,
  },
  // After a password change, a reset or a sign-out of the others: nothing leaves until confirmed.
  'relay.heldBody': {
    fr: (relative: string, email: string) =>
      `Votre mot de passe a changé ou vos autres sessions ont été fermées\u202f: le relais vers ${relative} est donc suspendu, et rien ne partira vers ${email} tant que vous ne l'aurez pas confirmé. Si c'est bien l'adresse de votre proche, enregistrez de nouveau le relais dans Réglages, Transmission. Sinon, quelqu'un d'autre l'a mis en place\u202f: arrêtez-le depuis le même écran.`,
    en: (relative: string, email: string) =>
      `Your password changed or your other sessions were signed out, so the relay to ${relative} is paused, and nothing will go to ${email} until you confirm it. If that is your relative's address, save the relay again under Settings, Hand-over. If it is not, someone else set it: stop the relay from the same screen.`,
  },
  'relay.armedBody': {
    fr: (relative: string) =>
      `Le relais vers ${relative} est en place. Si ce n'est pas vous, changez votre mot de passe et arrêtez le relais dans Réglages, Transmission.`,
    en: (relative: string) =>
      `The relay to ${relative} is set up. If this was not you, change your password and stop the relay under Settings, Hand-over.`,
  },
  'relay.declinedBody': {
    fr: (relative: string) =>
      `${relative} ne souhaite pas tenir ce rôle\u202f: le relais est arrêté. Vous pouvez choisir quelqu'un d'autre dans Réglages, Transmission.`,
    en: (relative: string) =>
      `${relative} would rather not take this role: the relay is stopped. You can choose someone else under Settings, Hand-over.`,
  },
  'relay.viewedBody': {
    fr: (relative: string) =>
      `Votre dossier vient d'être ouvert en ligne, depuis le lien envoyé à ${relative}.`,
    en: (relative: string) =>
      `Your file has just been opened online, from the link sent to ${relative}.`,
  },
  'relay.inviteBody': {
    fr: (holder: string) =>
      `${holder} suit son patrimoine dans Badlen et vous confie un rôle de proche\u202f: si Badlen reste longtemps sans nouvelles, il vous enverra une lettre qui dit où sont les comptes et les papiers. Elle ne donne aucun droit sur ces comptes. Confirmez votre adresse pour que ce soit possible\u202f; la même page permet de refuser ce rôle.`,
    en: (holder: string) =>
      `${holder} keeps track of their wealth in Badlen and asks you to be their relative: if Badlen hears nothing for a long time, it will send you a letter saying where the accounts and the papers are. It gives no right over those accounts. Confirm your address so this can happen; the same page lets you decline the role.`,
  },
  'relay.inviteCode': {
    fr: (holder: string) =>
      `${holder} vous remettra un code d'ouverture sur papier. Gardez-le ailleurs que dans vos e-mails\u202f: sans lui, la lettre ne s'ouvre pas.`,
    en: (holder: string) =>
      `${holder} will hand you an opening code on paper. Keep it somewhere other than your email: without it, the letter does not open.`,
  },
  'relay.dossierSubject': {
    fr: (holder: string) => `Le dossier préparé pour vous par ${holder}`,
    en: (holder: string) => `The file ${holder} prepared for you`,
  },
  'relay.dossierBody': {
    fr: (holder: string, until: string) =>
      `Badlen est resté longtemps sans nouvelles de ${holder}, malgré plusieurs messages. ${holder} avait donné votre adresse pour recevoir cette lettre\u202f: elle est jointe à ce message, et reste consultable en ligne jusqu'au ${until}.`,
    en: (holder: string, until: string) =>
      `Badlen has heard nothing from ${holder} for a long time, despite several messages. ${holder} chose you to receive this letter: it is attached to this message, and can be read online until ${until}.`,
  },
  'relay.dossierCode': {
    fr: (holder: string) => `Elle s'ouvre avec le code d'ouverture que ${holder} vous a remis.`,
    en: (holder: string) => `It opens with the opening code ${holder} gave you.`,
  },
  'relay.trialSubject': {
    fr: (subject: string) => `Essai\u202f: ${subject}`,
    en: (subject: string) => `Trial: ${subject}`,
  },
  'relay.trialBody': {
    fr: (relative: string) =>
      `Ceci est un essai, envoyé à vous seul\u202f: voici le message que recevrait ${relative} si la lettre partait aujourd'hui, avec les mêmes pièces jointes et le même code. Le bouton mène à la page de votre proche, qui refusera ce lien d'essai. Rien n'a changé dans votre relais.`,
    en: (relative: string) =>
      `This is a trial, sent to you alone: here is the message ${relative} would receive if the letter left today, with the same attachments and the same code. The button leads to your relative's page, which will refuse this trial link. Nothing has changed in your relay.`,
  },
  'relay.renewedBody': {
    fr: (relative: string) =>
      `Un nouveau code d'ouverture a été tiré pour ${relative}\u202f: l'ancien n'ouvre plus rien, et le papier déjà remis ne sert plus. Remettez le nouveau. Si ce n'est pas vous, changez votre mot de passe.`,
    en: (relative: string) =>
      `A new opening code was drawn for ${relative}: the old one opens nothing any more, and the paper already handed over is void. Hand over the new one. If this was not you, change your password.`,
  },
  'handOver.excludedTooMany': {
    fr: (n: string) => `La lettre écarte ${n} comptes au maximum.`,
    en: (n: string) => `The letter leaves out ${n} accounts at most.`,
  },
  'letter.asOf': {
    fr: (day: string) => `arrêtée le ${day}`,
    en: (day: string) => `as of ${day}`,
  },
  'letter.since': {
    fr: (month: string) => `depuis ${month}`,
    en: (month: string) => `since ${month}`,
  },
  'letter.finances': {
    fr: (name: string) => `finance\u202f: ${name}`,
    en: (name: string) => `finances: ${name}`,
  },
  'letter.total': {
    fr: (assets: string, debts: string) =>
      `Au total, selon ces chiffres\u202f: ${assets} d'avoirs et ${debts} de dettes.`,
    en: (assets: string, debts: string) =>
      `In all, by these figures: ${assets} in assets and ${debts} in debts.`,
  },
  'letter.amountsNote': {
    fr: (day: string) =>
      `Les montants sont ceux que j'ai saisis ou que Badlen a calculés au ${day}\u202f; les relevés des établissements, demandés par le notaire, font foi.`,
    en: (day: string) =>
      `The amounts are those I entered or Badlen worked out on ${day}; the institutions' own statements, which the notary will ask for, are what count.`,
  },
  'letter.more': {
    fr: (n: string) => (n === '1' ? 'et 1 autre compte' : `et ${n} autres comptes`),
    en: (n: string) => (n === '1' ? 'and 1 more account' : `and ${n} more accounts`),
  },
  'letter.footer': {
    fr: (day: string, page: string, pages: string) =>
      `imprimée le ${day} · page ${page} sur ${pages}`,
    en: (day: string, page: string, pages: string) => `printed ${day} · page ${page} of ${pages}`,
  },
  'lifeEvent.noteTooLong': {
    fr: (n: string) => `La note fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The note is ${enChars(n)} at the longest.`,
  },
  'notifications.channelUnknown': {
    fr: (list: string) => `Ce canal n'existe pas. Attendu\u202f: ${list}.`,
    en: (list: string) => `That channel does not exist. Expected: ${list}.`,
  },
  'shareLink.noteTooLong': {
    fr: (n: string) => `La note fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The note is ${enChars(n)} at the longest.`,
  },
  'shareLink.tokenTooLong': {
    fr: (n: string) => `Le lien fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The link is ${enChars(n)} at the longest.`,
  },
  'shareLink.codeTooLong': {
    fr: (n: string) => `Le code fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The code is ${enChars(n)} at the longest.`,
  },
  'shareLink.chartUnknown': {
    fr: (list: string) => `Graphique inconnu. Attendu\u202f: ${list}.`,
    en: (list: string) => `Unknown chart. Expected: ${list}.`,
  },
  'shareLink.modeInvalid': {
    fr: (list: string) => `Mode inconnu. Attendu\u202f: ${list}.`,
    en: (list: string) => `Unknown mode. Expected: ${list}.`,
  },
  'shareLink.daysInvalid': {
    fr: (list: string) => `Durée inconnue. Attendu\u202f: ${list} jours.`,
    en: (list: string) => `Unknown duration. Expected: ${list} days.`,
  },
  'relay.silenceDaysInvalid': {
    fr: (list: string) =>
      `Silence avant la première relance inconnu. Attendu\u202f: ${list} jours.`,
    en: (list: string) => `Unknown silence before the first reminder. Expected: ${list} days.`,
  },
  'goal.unknownFrequency': {
    fr: (list: string) => `Fréquence de versement inconnue. Attendu\u202f: ${list}.`,
    en: (list: string) => `Unknown contribution frequency. Expected: ${list}.`,
  },
  'goal.tooManyAccounts': {
    fr: (n: string) => `Un objectif lie ${n} comptes au maximum.`,
    en: (n: string) => `A goal links ${n} accounts at the most.`,
  },
  // The cushion sits on one account.
  'goal.cushionOneAccount': {
    fr: (n: string) => `Le matelas de sécurité se finance sur ${n} compte, pas davantage.`,
    en: (n: string) => `The safety cushion is funded from ${n} account, no more.`,
  },

  // Provider credentials.
  'credential.valueTooShort': {
    fr: (n: string) => `La clé fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The key is ${enChars(n)} at the shortest.`,
  },
  'credential.valueTooLong': {
    fr: (n: string) => `La clé fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The key is ${enChars(n)} at the longest.`,
  },
  'bankSync.redirectNotAllowed': {
    fr: (url: string) =>
      `L'application de synchronisation bancaire n'accepte pas l'adresse de retour\u202f: ajoutez ${url} à ses Redirect URLs, puis réessayez.`,
    en: (url: string) =>
      `The bank reading application does not accept the return address: add ${url} to its Redirect URLs, then try again.`,
  },
  'bankSync.bankTooLong': {
    fr: (n: string) => `Le nom de la banque fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The name of the bank is ${enChars(n)} at the longest.`,
  },
  'quotes.keyTooLong': {
    fr: (n: string) => `La clé d'un titre fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The key of a security is ${enChars(n)} at the longest.`,
  },
  'credential.labelTooLong': {
    fr: (n: string) => `L'intitulé fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The label is ${enChars(n)} at the longest.`,
  },

  // Mail server bounds.
  'mail.hostTooShort': {
    fr: (n: string) => `L'hôte du serveur fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The server host is ${enChars(n)} at the shortest.`,
  },
  'mail.hostTooLong': {
    fr: (n: string) => `L'hôte du serveur fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The server host is ${enChars(n)} at the longest.`,
  },
  'mail.portTooSmall': {
    fr: (n: string) => `Le port vaut ${n} au minimum.`,
    en: (n: string) => `The port is ${n} at the lowest.`,
  },
  'mail.portTooLarge': {
    fr: (n: string) => `Le port vaut ${n} au maximum.`,
    en: (n: string) => `The port is ${n} at the highest.`,
  },
  'mail.userTooLong': {
    fr: (n: string) => `L'identifiant du serveur fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The server username is ${enChars(n)} at the longest.`,
  },
  'mail.passwordTooLong': {
    fr: (n: string) => `Le mot de passe du serveur fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The server password is ${enChars(n)} at the longest.`,
  },

  // The foot of every mail, naming the instance (the host of WEB_ORIGIN).
  // Sent to the address being left, once the new one has opened its link.
  'mail.emailChangedBody': {
    fr: (address: string) =>
      `Votre compte Badlen se connecte désormais avec l'adresse ${address}, et c'est là que partira un lien de réinitialisation. Si vous n'êtes pas à l'origine de ce changement, quelqu'un d'autre connaît votre mot de passe\u202f: prévenez sans attendre l'administrateur de cette instance.`,
    en: (address: string) =>
      `Your Badlen account now signs in with the address ${address}, and a reset link would go there. If you did not make this change, someone else knows your password: tell the administrator of this instance at once.`,
  },
  // Sent once per burst of wrong second-factor codes, all of them after the right password.
  'mail.secondFactorGuessesBody': {
    fr: (count: string) =>
      `Quelqu'un a saisi ${count} codes de double authentification erronés sur votre compte Badlen en moins d'un quart d'heure, après avoir donné le bon mot de passe. Les essais suivants sont désormais freinés. Si ce n'était pas vous, quelqu'un d'autre connaît votre mot de passe\u202f: changez-le sans attendre.`,
    en: (count: string) =>
      `Someone typed ${count} wrong two-factor codes on your Badlen account within a quarter of an hour, after giving the right password. Further attempts are now slowed down. If this was not you, someone else knows your password: change it at once.`,
  },
  'mail.instance': {
    fr: (host: string) => `Envoyé par l'instance ${host}`,
    en: (host: string) => `Sent by the instance ${host}`,
  },

  // Passphrase-encrypted backup. The scope sentence is shared by the export's POST schema and
  // its GET, which throws it by hand off the same list.
  'backup.scopeUnknown': {
    fr: (scopes: string) => `La portée de l'export se choisit parmi\u202f: ${scopes}.`,
    en: (scopes: string) => `The scope of the export is one of: ${scopes}.`,
  },
  'backup.passphraseTooShort': {
    fr: (n: string) => `La phrase de passe fait ${frChars(n)} au minimum.`,
    en: (n: string) => `The passphrase is ${enChars(n)} at the shortest.`,
  },
  'backup.passphraseTooLong': {
    fr: (n: string) => `La phrase de passe fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The passphrase is ${enChars(n)} at the longest.`,
  },
  /** A heavier derivation than this build writes; names the figures, to open it on the sealing build. */
  'backup.derivationTooCostly': {
    fr: (memory: string, time: string, parallelism: string) =>
      `Cette sauvegarde demande une dérivation plus coûteuse que celle de cette version\u202f: ` +
      `au plus ${memory} Kio de mémoire, ${time} passes et ${parallelism} fil. Ouvrez-la avec ` +
      `la version de Badlen qui l'a écrite.`,
    en: (memory: string, time: string, parallelism: string) =>
      `This backup asks for a costlier derivation than this build writes: at most ${memory} ` +
      `KiB of memory, ${time} passes and ${parallelism} thread. Open it with the build of ` +
      `Badlen that wrote it.`,
  },
  'backup.passphraseLength': {
    fr: (min: string, max: string) =>
      `La phrase de passe fait ${frChars(min)} au minimum et ${max} au maximum.`,
    en: (min: string, max: string) =>
      `The passphrase is ${enChars(min)} at the shortest and ${max} at the longest.`,
  },

  /** A day outside the stated window; a balance dated 2999 would value its account for ever. */
  'date.outOfReach': {
    fr: (from: string, to: string) =>
      `Cette date sort de la fenêtre acceptée, du ${from} au ${to}.`,
    en: (from: string, to: string) => `This date is outside the accepted window, ${from} to ${to}.`,
  },
  /** The dry run's questions, relayed word for word by an assistant to its reader. */
  'reconcile.duplicatesAsk': {
    fr: (n: string) =>
      `${n} transaction(s) sont déjà présentes (doublons exacts) et seront ignorées à l'import. Confirmer ?`,
    en: (n: string) =>
      `${n} transaction(s) are already there (exact duplicates) and will be skipped on import. Confirm?`,
  },
  'reconcile.deletedSkipped': {
    fr: (n: string) =>
      `${n} transaction(s) correspondent à des écritures que vous avez supprimées après un import précédent\u202f: elles ne seront pas réécrites.`,
    en: (n: string) =>
      `${n} transaction(s) match entries you deleted after an earlier import: they will not be written again.`,
  },
  'reconcile.relabeledAsk': {
    fr: (n: string) =>
      `${n} transaction(s) ont la même date et le même montant qu'une écriture existante mais un libellé différent (doublon possible re-libellé). Importer quand même ?`,
    en: (n: string) =>
      `${n} transaction(s) carry the same date and amount as an existing entry under a different label (a possible relabeled duplicate). Import anyway?`,
  },
  // The ledger's own day is not named: the caller is a key refused every read route.
  'reconcile.overlap': {
    fr: (from: string) =>
      `Le lot démarre le ${from} alors que le compte a déjà des écritures sur cette période\u202f: risque de chevauchement.`,
    en: (from: string) =>
      `The batch starts on ${from} while the account already holds entries over that period: they may overlap.`,
  },
  /**
   * A purchase of a held security sent without its day, which is what tells a retry from a second
   * purchase. Quotes the held lines (quantity, entry day) to a caller that cannot see the account.
   */
  'holding.alreadyOnAccount': {
    fr: (isin: string, lines: string) =>
      `Ce compte détient déjà ${isin}. Ligne(s) en place, quantité puis jour d'entrée\u202f: ${lines}. Rien n'a été écrit\u202f: sans jour d'entrée, rien ne distingue cet appel d'un appel refait après une coupure. Renvoyez l'achat avec son entryDate\u202f: il sera écrit une fois, quel que soit le nombre d'envois. Pour un second achat identique le même jour, ajoutez occurrence\u202f: 2.`,
    en: (isin: string, lines: string) =>
      `This account already holds ${isin}. The line(s) in place, quantity then entry day: ${lines}. Nothing was written: without an entry day, nothing tells this call from a call made again after a dropped connection. Send the purchase again with its entryDate and it is written once, however many times it arrives. For a second identical purchase on the same day, add occurrence: 2.`,
  },
  /** A rank that is not the next one: a gap would let a repeating client write a line per attempt. */
  'holding.occurrenceAhead': {
    fr: (rank: string, held: string) =>
      `Cet appel se déclare comme l'achat numéro ${rank} de ce titre, et le compte en porte ${held} de cette empreinte. Rien n'a été écrit\u202f: un rang au-delà du suivant ne se place pas, et le renvoyer écrirait une ligne de plus à chaque fois. Envoyez le prochain achat sans occurrence, ou lisez d'abord ce que le compte détient.`,
    en: (rank: string, held: string) =>
      `This call declares itself purchase number ${rank} of that security, and the account carries ${held} of that fingerprint. Nothing was written: a rank beyond the next one cannot be placed, and sending it again would write one more line every time. Send the next purchase without occurrence, or read what the account holds first.`,
  },
  /**
   * One refused line of a batch, one sentence per schema check. The rank is one-based over the batch
   * as sent; the value is in straight quotes since a label may end in a full stop.
   */
  'import.lineDateFormat': {
    fr: (line: string, value: string) =>
      `Ligne ${line} : la date "${value}" ne s'écrit pas AAAA-MM-JJ.`,
    en: (line: string, value: string) => `Line ${line}: the date "${value}" is not YYYY-MM-DD.`,
  },
  'import.lineDateNotADay': {
    fr: (line: string, value: string) =>
      `Ligne ${line} : le jour "${value}" n'existe pas au calendrier.`,
    en: (line: string, value: string) =>
      `Line ${line}: there is no such day as "${value}" in the calendar.`,
  },
  'import.lineDateOutOfReach': {
    fr: (line: string, value: string, from: string, to: string) =>
      `Ligne ${line} : la date "${value}" sort de la fenêtre acceptée, du ${from} au ${to}.`,
    en: (line: string, value: string, from: string, to: string) =>
      `Line ${line}: the date "${value}" falls outside the accepted window, ${from} to ${to}.`,
  },
  'import.lineAmountFormat': {
    fr: (line: string, value: string) =>
      `Ligne ${line} : le montant "${value}" s'écrit en chiffres, point décimal, moins devant une sortie, sans séparateur de milliers.`,
    en: (line: string, value: string) =>
      `Line ${line}: the amount "${value}" is written in digits, dot decimal, minus for money out, no thousands separator.`,
  },
  'import.lineAmountTooLarge': {
    fr: (line: string, value: string, max: string) =>
      `Ligne ${line} : le montant "${value}" dépasse ${max}, le plus grand qu'une colonne monétaire retienne.`,
    en: (line: string, value: string, max: string) =>
      `Line ${line}: the amount "${value}" is past ${max}, the largest a money column holds.`,
  },
  'import.lineLabelEmpty': {
    fr: (line: string) => `Ligne ${line} : le libellé est vide.`,
    en: (line: string) => `Line ${line}: the label is empty.`,
  },
  'import.lineLabelTooLong': {
    fr: (line: string, max: string) => `Ligne ${line} : le libellé dépasse ${max} caractères.`,
    en: (line: string, max: string) => `Line ${line}: the label is longer than ${max} characters.`,
  },
  'import.lineCounterpartyTooLong': {
    fr: (line: string, max: string) => `Ligne ${line} : la contrepartie dépasse ${max} caractères.`,
    en: (line: string, max: string) =>
      `Line ${line}: the counterparty is longer than ${max} characters.`,
  },
  'transaction.currencyNotConverted': {
    fr: (currency: string) =>
      `Une opération en ${currency} serait comptée en euros\u202f: aucune conversion de devise n'est faite. Utilisez la devise du compte.`,
    en: (currency: string) =>
      `An operation in ${currency} would be counted as euros: no currency conversion happens here. Use the account's currency.`,
  },
  'import.lineCurrencyNotConverted': {
    fr: (line: string, value: string) =>
      `Ligne ${line}\u202f: la devise "${value}" n'est pas convertie, et serait comptée en euros. Seul EUR est pris.`,
    en: (line: string, value: string) =>
      `Line ${line}: the currency "${value}" is not converted, and would be counted as euros. Only EUR is taken.`,
  },
  'import.lineCurrencyFormat': {
    fr: (line: string, value: string) =>
      `Ligne ${line} : la devise "${value}" s'écrit en trois lettres, EUR par défaut.`,
    en: (line: string, value: string) =>
      `Line ${line}: the currency "${value}" is three letters, EUR by default.`,
  },
  'import.lineFeeFormat': {
    fr: (line: string, value: string) =>
      `Ligne ${line} : les frais "${value}" s'écrivent en chiffres sans signe, point décimal.`,
    en: (line: string, value: string) =>
      `Line ${line}: the fee "${value}" is written in unsigned digits, dot decimal.`,
  },
  'import.lineTaxFormat': {
    fr: (line: string, value: string) =>
      `Ligne ${line} : l'impôt "${value}" s'écrit en chiffres sans signe, point décimal.`,
    en: (line: string, value: string) =>
      `Line ${line}: the tax "${value}" is written in unsigned digits, dot decimal.`,
  },
  'import.lineTypeUnknown': {
    fr: (line: string, value: string, allowed: string) =>
      `Ligne ${line} : le type "${value}" n'est pas dans la liste (${allowed}).`,
    en: (line: string, value: string, allowed: string) =>
      `Line ${line}: the type "${value}" is not one of ${allowed}.`,
  },
  /** A fault no check above names; zod's own English sentence is the reason. */
  'import.lineField': {
    fr: (line: string, field: string, reason: string) =>
      `Ligne ${line} : le champ "${field}" est refusé (${reason}).`,
    en: (line: string, field: string, reason: string) =>
      `Line ${line}: the field "${field}" is refused (${reason}).`,
  },
  /**
   * The whole line is wrong, not one of its fields: a number where an operation belongs,
   * a string, nothing at all. zod's own sentence carries the reason.
   */
  'import.lineShape': {
    fr: (line: string, reason: string) =>
      `Ligne ${line} : cette ligne n'est pas une opération (${reason}).`,
    en: (line: string, reason: string) => `Line ${line}: this is not an operation (${reason}).`,
  },
  /** The tail of a refusal naming only its first few lines. */
  'import.andMoreLines': {
    fr: (n: string) =>
      `… et ${n} autre${Number(n) > 1 ? 's' : ''} ligne${Number(n) > 1 ? 's' : ''} en cause.`,
    en: (n: string) => `… and ${n} further line${Number(n) > 1 ? 's' : ''} at fault.`,
  },
  'notifications.thresholdRange': {
    fr: (max: string) => `Un seuil va de 0 à ${max} €.`,
    en: (max: string) => `A threshold runs from 0 to ${max} €.`,
  },
  'notifications.targetTooLong': {
    fr: (n: string) => `L'adresse fait ${frChars(n)} au maximum.`,
    en: (n: string) => `The address is ${enChars(n)} at the longest.`,
  },
  'notifications.refused': {
    fr: (status: string) => `Le service a répondu ${status}\u202f: il a refusé le message.`,
    en: (status: string) => `The service answered ${status}: it refused the message.`,
  },
} as const;

const TABLE: Record<Locale, Record<keyof typeof FR, string>> = { fr: FR, en: EN };

export type MessageKey = keyof typeof FR;
export type ParameterizedKey = keyof typeof PARAMETERIZED;

/** A user-facing message in the language of the request being served. */
export function msg(key: MessageKey, locale: Locale = currentLocale()): string {
  return TABLE[locale][key];
}

/**
 * The same, for the messages that quote values. Two values come as an array; the cast is because
 * indexing a mixed-arity table by a key union does not resolve to a callable type.
 */
type Renderer = (...values: string[]) => string;

export function msgWith(
  key: ParameterizedKey,
  value: string | readonly string[],
  locale: Locale = currentLocale(),
): string {
  const render = PARAMETERIZED[key][locale] as Renderer;
  return render(...(typeof value === 'string' ? [value] : value));
}

/** Seconds under a minute, whole minutes above, rounded up so nobody comes back too early. */
export function formatRetryDelay(seconds: number, locale: Locale = currentLocale()): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) {
    return locale === 'fr' ? `${s} seconde${s > 1 ? 's' : ''}` : `${s} second${s > 1 ? 's' : ''}`;
  }
  const m = Math.ceil(s / 60);
  return `${m} minute${m > 1 ? 's' : ''}`;
}

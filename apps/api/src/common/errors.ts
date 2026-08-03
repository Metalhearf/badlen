import type { Locale } from '@badlen/shared';
import { currentLocale } from './request-locale';

/**
 * Every message the API can put in front of a user, in both languages.
 *
 * These strings are read by a person, in the interface, so they follow the
 * reader's language like the rest of the interface does; only logs and code stay
 * English. They are gathered here rather than inlined at the throw site so that a
 * missing translation is a type error instead of a surprise in production.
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
  'auth.wrongCurrentPassword': 'Mot de passe actuel incorrect',
  'auth.resetLinkInvalid': 'Lien invalide ou expiré',
  'auth.registrationClosed': 'Les inscriptions sont désactivées',
  'auth.noDemoAccount': 'Aucun compte de démonstration',
  'auth.demoDisabled': 'La démonstration est désactivée',
  'auth.demoReadOnly': 'Compte de démonstration en lecture seule',
  'auth.demoCannotBeDeleted': 'Le compte de démonstration ne peut pas être supprimé',
  'auth.lastAdminSelfDelete':
    "Vous êtes le dernier administrateur : promouvez un autre utilisateur depuis l'onglet Administration avant de supprimer votre compte.",
  'auth.totpAlreadyEnabled': '2FA déjà active',
  'auth.totpNoPendingSetup': 'Aucune configuration 2FA en attente',
  'auth.totpNotEnabled': "2FA n'est pas active",
  'auth.invalidCode': 'Code invalide',
  'auth.codeRequired': 'Code requis',
  // Said in one sentence because the two cases cannot be told apart: only the hashes of
  // the codes still standing are kept, so a spent code leaves nothing to recognise it by.
  'auth.recoveryCodeSpent': 'Code de récupération inconnu ou déjà utilisé',
  'auth.sessionNotFound': 'Session introuvable',

  // What the sign-up and password forms refuse, and why. These are the only
  // shape checks a reader meets before they own an account, and the browser
  // does not pre-check the username, so they are read far more often than the
  // rest of the schema.
  'auth.emailInvalid': 'Adresse email invalide',
  'auth.usernameTooShort': "L'identifiant fait 3 caractères au minimum",
  'auth.usernameTooLong': "L'identifiant fait 32 caractères au maximum",
  'auth.usernameFormat': "L'identifiant n'accepte que lettres, chiffres, point, tiret bas et tiret",
  'auth.passwordTooShort': 'Le mot de passe fait 10 caractères au minimum',
  'auth.passwordTooLong': 'Le mot de passe fait 200 caractères au maximum',
  'auth.codeFormat': 'Le code fait 6 chiffres',

  // Administration
  'admin.only': "Réservé à l'administrateur",
  'admin.cannotDeleteSelf': 'Vous ne pouvez pas supprimer votre propre compte ici.',
  'admin.lastAdmin': 'Impossible de supprimer le dernier administrateur.',
  'user.notFound': 'Utilisateur introuvable',

  // Accounts, holdings and positions
  'account.notFound': 'Compte introuvable',
  'account.cryptoNeedsAddress': 'Un compte crypto nécessite une chaîne et une adresse',
  'account.notSyncableWallet': "Ce compte n'est pas un portefeuille crypto synchronisable",
  'holding.notFound': 'Position introuvable',
  'holding.quantityZero': 'Une quantité nulle ne se garde pas : supprimez la ligne',
  // Dès qu'une ligne porte un lot, sa quantité, son prix de revient et ses frais sont ceux
  // de ses lots : accepter l'une de ces valeurs saisie ici la rangerait dans une colonne que
  // plus rien ne lit, et le lecteur verrait sa correction n'avoir aucun effet.
  'holding.quantityFromLots':
    'La quantité de cette ligne se déduit de ses lots datés : corrigez le lot concerné.',
  'holding.costBasisFromLots':
    'Le montant investi de cette ligne se déduit de ses lots datés : corrigez le lot concerné.',
  'holding.feesFromLots':
    'Les frais de cette ligne se déduisent de ses lots datés : corrigez les frais du lot concerné.',
  'lot.notFound': 'Lot introuvable',
  'lot.quantityZero': "Un lot de quantité nulle n'enregistre rien : indiquez une quantité",
  'lot.oversold':
    "Ces lots vendraient plus que ce que la ligne a acheté : vérifiez la quantité, ou saisissez d'abord l'achat correspondant.",
  'balance.notFound': 'Solde introuvable',
  'balance.dateTaken': 'Un solde existe déjà à cette date sur ce compte',
  'transaction.notFound': 'Transaction introuvable',
  // Two filters that cannot both hold. Refused rather than resolved in one direction or
  // the other: silently keeping one would answer a question nobody asked, and an empty
  // list would read as "vous n'avez rien de tel" when it means "cette demande n'a pas de
  // sens".
  'transaction.categoryFilterConflict':
    'Choisissez une catégorie ou les opérations sans catégorie, pas les deux',
  'transaction.periodReversed': 'La fin de la période précède son début',

  // Categories and rules
  'category.invalid': 'Catégorie invalide',
  'category.notFound': 'Catégorie introuvable',
  'category.duplicate': 'Une catégorie porte déjà ce nom au même niveau',
  'category.parentInvalid': 'Catégorie parente invalide',
  'category.depthLimit': 'Sous-catégorie sur 2 niveaux maximum',
  'rule.emptyPattern': 'Motif vide',
  'rule.notFound': 'Règle introuvable',

  // Import
  'import.noClaudeKey': 'Aucune clé Claude configurée (voir Réglages)',
  'import.badFormat': 'Transactions au mauvais format (schéma canonique attendu)',

  // Restore (POST /data/import). Reasons a restore states instead of dropping in silence.
  'restore.notAFile': "Le fichier n'est pas un export Badlen",
  'restore.legacyFile':
    "Fichier de version 1: il ne portait ni le profil investisseur, ni les préférences d'affichage, " +
    'ni le détail des comptes ajouté depuis, ni les ordres, ni les suppressions, ni les tables dérivées. ' +
    "Rien n'a été écarté, il n'y avait rien.",
  'restore.v2File':
    'Fichier de version 2: il ne portait ni les frais courants des lignes détenues, ni les frais et ' +
    "taxes des opérations, ni le TER des supports, ni l'empreinte des opérations, ni les règles de " +
    "catégorisation, ni l'avancement dans le cours. Rien n'a été écarté, il n'y avait rien.",
  'restore.neverCarried':
    "Un export ne porte jamais les clés d'API: une restauration n'en rend aucune, et il " +
    'faut créer une nouvelle clé pour le client qui utilisait la précédente. Les profils ' +
    "de correspondance d'import ne sont pas portés non plus, mais rien dans l'application " +
    "n'en crée: il n'y en a aucun à perdre.",
  'restore.plainFileNoSecrets':
    "Fichier non chiffré: il ne porte donc aucune clé d'API de fournisseur. Un export chiffré " +
    'par phrase de passe les porte, et lui seul. Vos adresses de portefeuille, elles, ne sont ' +
    'pas des secrets stockés: elles voyagent en clair avec vos comptes, dans les deux fichiers.',
  'restore.secretUnreadableAtExport':
    "Secret que l'instance d'origine ne savait plus déchiffrer au moment de l'export, sa " +
    'SECRET_ENCRYPTION_KEY ayant changé depuis: le fichier ne le porte pas.',
  'restore.namelessSecret': 'Secret sans fournisseur ou sans valeur: rien à restaurer.',

  // Sauvegarde chiffrée par phrase de passe (POST /data/export, POST /data/import).
  'backup.passphraseRequired':
    'Ce fichier est chiffré: sa phrase de passe est nécessaire pour le lire.',
  'backup.passphraseTooShort':
    'La phrase de passe fait 10 caractères au minimum et 400 au maximum.',
  'backup.wrongPassphrase':
    "Phrase de passe incorrecte, ou fichier abîmé: rien n'a été restauré. Une sauvegarde " +
    "chiffrée n'a aucun autre moyen d'être ouverte.",
  'backup.unreadableEnvelope':
    "L'enveloppe chiffrée de ce fichier est illisible: elle ne déclare pas comment sa clé a " +
    'été dérivée.',
  'restore.ruleWithoutCategory':
    'Règle de catégorisation dont la catégorie ne figure ni dans le fichier ni dans la base: non restaurée.',
  'restore.personalFile':
    "Export « personal »: instantanés de patrimoine, historique des cours et succès n'y figurent pas. " +
    'Ils se recalculent, un export « full » les porte.',
  'restore.noProfile': 'Le fichier ne porte aucun profil investisseur.',
  'restore.noPreferences': "Le fichier ne porte aucune préférence d'affichage.",
  'restore.namelessAccount': 'Compte sans nom ou sans type: rien ne permet de le restaurer.',
  'restore.orphanParent':
    'Catégorie parente absente du fichier comme de la base: restaurées à la racine.',
  'restore.unknownLinkedAccount':
    'Le compte financé nommé par ce prêt ne figure ni dans le fichier ni dans la base: lien non restauré.',
  'restore.buriedTransaction':
    "Supprimée par l'utilisateur: une pierre tombale de ce compte porte encore cette empreinte.",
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

  // AI extraction
  'ai.unsupportedFileType': 'Type de fichier non supporté (PDF ou image attendus)',
  'ai.noContent': 'Aucun contenu à analyser',
  'ai.invalidKey': 'Clé Claude invalide. Vérifiez-la dans Réglages.',
  'ai.noData': "L'IA n'a renvoyé aucune donnée exploitable",
  'ai.unparsable': "Réponse de l'IA non parsable",
  'ai.offSchema': "Réponse de l'IA hors schéma",
} as const;

const EN: Record<keyof typeof FR, string> = {
  'auth.missingAccessToken': 'Missing access token',
  'auth.invalidAccessToken': 'Invalid access token',
  'auth.missingRefreshToken': 'Missing refresh token',
  'auth.invalidRefreshToken': 'Invalid refresh token',
  'auth.identityTaken': 'Email or username already in use',
  'auth.invalidCredentials': 'Invalid credentials',
  'auth.wrongPassword': 'Wrong password',
  'auth.wrongCurrentPassword': 'Wrong current password',
  'auth.resetLinkInvalid': 'Invalid or expired link',
  'auth.registrationClosed': 'Registration is closed',
  'auth.noDemoAccount': 'No demonstration account',
  'auth.demoDisabled': 'The demonstration is disabled',
  'auth.demoReadOnly': 'The demonstration account is read-only',
  'auth.demoCannotBeDeleted': 'The demonstration account cannot be deleted',
  'auth.lastAdminSelfDelete':
    'You are the last administrator: promote another user from the Administration tab before deleting your account.',
  'auth.totpAlreadyEnabled': 'Two-factor authentication is already on',
  'auth.totpNoPendingSetup': 'No two-factor setup pending',
  'auth.totpNotEnabled': 'Two-factor authentication is not on',
  'auth.invalidCode': 'Invalid code',
  'auth.codeRequired': 'Code required',
  'auth.recoveryCodeSpent': 'Unknown or already-used recovery code',
  'auth.sessionNotFound': 'Session not found',

  'auth.emailInvalid': 'Invalid email address',
  'auth.usernameTooShort': 'The username is 3 characters at the shortest',
  'auth.usernameTooLong': 'The username is 32 characters at the longest',
  'auth.usernameFormat': 'The username takes letters, digits, dot, underscore and dash only',
  'auth.passwordTooShort': 'The password is 10 characters at the shortest',
  'auth.passwordTooLong': 'The password is 200 characters at the longest',
  'auth.codeFormat': 'The code is 6 digits',

  'admin.only': 'Administrators only',
  'admin.cannotDeleteSelf': 'You cannot delete your own account here.',
  'admin.lastAdmin': 'The last administrator cannot be deleted.',
  'user.notFound': 'User not found',

  'account.notFound': 'Account not found',
  'account.cryptoNeedsAddress': 'A crypto account needs a chain and an address',
  'account.notSyncableWallet': 'This account is not a syncable crypto wallet',
  'holding.notFound': 'Position not found',
  'holding.quantityZero': 'A quantity of zero is not kept: delete the line instead',
  'holding.quantityFromLots':
    'The quantity of this line is the sum of its dated lots: correct the lot instead.',
  'holding.costBasisFromLots':
    'The amount invested in this line comes from its dated lots: correct the lot instead.',
  'holding.feesFromLots':
    'The fees on this line are the sum of the fees on its dated lots: correct the fee on the lot instead.',
  'lot.notFound': 'Lot not found',
  'lot.quantityZero': 'A lot of zero units records nothing: state a quantity',
  'lot.oversold':
    'These lots would sell more than the line ever bought: check the quantity, or enter the matching buy first.',
  'balance.notFound': 'Balance not found',
  'balance.dateTaken': 'This account already carries a balance on that date',
  'transaction.notFound': 'Transaction not found',
  'transaction.categoryFilterConflict': 'Pick a category or the uncategorized operations, not both',
  'transaction.periodReversed': 'The end of the period comes before its start',

  'category.invalid': 'Invalid category',
  'category.notFound': 'Category not found',
  'category.duplicate': 'A category at the same level already carries that name',
  'category.parentInvalid': 'Invalid parent category',
  'category.depthLimit': 'Sub-categories go two levels deep at most',
  'rule.emptyPattern': 'Empty pattern',
  'rule.notFound': 'Rule not found',

  'import.noClaudeKey': 'No Claude key configured (see Settings)',
  'import.badFormat': 'Transactions in the wrong shape (the canonical schema is expected)',

  'restore.notAFile': 'This file is not a Badlen export',
  'restore.legacyFile':
    'Version 1 file: it never carried the investor profile, the display preferences, the account ' +
    'detail added since, the trades, the deletions or the derived tables. Nothing was dropped, ' +
    'there was nothing there.',
  'restore.v2File':
    'Version 2 file: it never carried the per-line ongoing fees, the fee and tax on an operation, ' +
    'the TER of the funds, the fingerprint of an operation, the categorization rules or the ' +
    'course progress. Nothing was dropped, there was nothing there.',
  'restore.neverCarried':
    'An export never carries the API keys: a restore puts none of them back, and a new ' +
    'key has to be created for whatever client used the old one. The import mapping ' +
    'profiles are not carried either, but nothing in the app creates one, so there is ' +
    'none to lose.',
  'restore.plainFileNoSecrets':
    'An unencrypted file, so it carries no provider API key. A passphrase-encrypted export ' +
    'carries them, and nothing else does. Your wallet addresses are not stored secrets: they ' +
    'travel in the clear with your accounts, in both files.',
  'restore.secretUnreadableAtExport':
    'A secret the original instance could no longer decrypt when the export was taken, its ' +
    'SECRET_ENCRYPTION_KEY having changed since: the file does not carry it.',
  'restore.namelessSecret': 'A secret with no provider or no value: there is nothing to restore.',

  'backup.passphraseRequired': 'This file is encrypted: its passphrase is needed to read it.',
  'backup.passphraseTooShort':
    'The passphrase is 10 characters at the minimum and 400 at the maximum.',
  'backup.wrongPassphrase':
    'Wrong passphrase, or a damaged file: nothing was restored. An encrypted backup has no ' +
    'other way in.',
  'backup.unreadableEnvelope':
    'The encrypted envelope of this file cannot be read: it does not state how its key was ' +
    'derived.',
  'restore.ruleWithoutCategory':
    'A categorization rule whose category is in neither the file nor the database: not restored.',
  'restore.personalFile':
    'A "personal" export: net worth snapshots, price history and achievements are not in it. ' +
    'They recompute on their own, and a "full" export carries them.',
  'restore.noProfile': 'The file carries no investor profile.',
  'restore.noPreferences': 'The file carries no display preferences.',
  'restore.namelessAccount':
    'An account with no name or no type: there is nothing to restore it as.',
  'restore.orphanParent':
    'Their parent category is in neither the file nor the database: restored at the root.',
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

  'ai.unsupportedFileType': 'Unsupported file type (a PDF or an image is expected)',
  'ai.noContent': 'Nothing to analyse',
  'ai.invalidKey': 'Invalid Claude key. Check it in Settings.',
  'ai.noData': 'The model returned no usable data',
  'ai.unparsable': 'The model response could not be parsed',
  'ai.offSchema': 'The model response does not match the schema',
};

/** Messages that need a value from the failure itself. */
const PARAMETERIZED = {
  'apiKey.unknownScope': {
    fr: (scope: string) => `Droit inconnu: ${scope}`,
    en: (scope: string) => `Unknown scope: ${scope}`,
  },
  'apiKey.missingScope': {
    fr: (scopes: string) => `Droit manquant: ${scopes}`,
    en: (scopes: string) => `Missing scope: ${scopes}`,
  },
  'credential.unknownProvider': {
    fr: (provider: string) => `Fournisseur inconnu: ${provider}`,
    en: (provider: string) => `Unknown provider: ${provider}`,
  },
  'asset.unknownCryptoTicker': {
    fr: (symbol: string) =>
      `Ticker crypto « ${symbol} » introuvable (ex. BTC, ETH, SOL, ADA, XRP).`,
    en: (symbol: string) => `Crypto ticker "${symbol}" not found (e.g. BTC, ETH, SOL, ADA, XRP).`,
  },
  // Nothing here converts money, so an account declared in another currency would
  // have its balances added to a euro total one for one. Refused rather than stored
  // and quietly taken for euros.
  'account.currencyNotConverted': {
    fr: (currency: string) =>
      `Les comptes en ${currency} ne sont pas gérés: aucune conversion de devise n'est faite, ` +
      `et un solde en ${currency} serait compté en euros. Utilisez EUR.`,
    en: (currency: string) =>
      `Accounts in ${currency} are not supported: no currency conversion happens here, and a ` +
      `${currency} balance would be counted as euros. Use EUR.`,
  },
  'asset.invalidIsin': {
    fr: (isin: string) => `ISIN invalide: ${isin}`,
    en: (isin: string) => `Invalid ISIN: ${isin}`,
  },
  'asset.noInstrument': {
    fr: (isin: string) => `Aucun instrument trouvé pour ${isin}`,
    en: (isin: string) => `No instrument found for ${isin}`,
  },
  // An external price source did not answer. Named, and separate from "we looked
  // and there is nothing": a reader who is told the ticker is unknown while Yahoo
  // is merely down goes looking for a mistake that is not theirs.
  'source.unavailable': {
    fr: (source: string) =>
      `${source} est injoignable pour l'instant. Aucune valeur n'a été inventée: réessayez plus tard.`,
    en: (source: string) =>
      `${source} is unreachable right now. No value was made up: try again later.`,
  },
  // A hand-made refresh asked for again before its wait was up. The remaining delay is
  // the whole message: a click that changed nothing has to say when one will.
  'price.refreshTooSoon': {
    fr: (delay: string) => `Ce cours vient d'être rafraîchi. Réessayez dans ${delay}.`,
    en: (delay: string) => `This price was just refreshed. Try again in ${delay}.`,
  },
  'chain.invalidBtcAddress': {
    fr: (address: string) => `Adresse BTC invalide: ${address}`,
    en: (address: string) => `Invalid BTC address: ${address}`,
  },
  'chain.invalidEthAddress': {
    fr: (address: string) => `Adresse ETH invalide: ${address}`,
    en: (address: string) => `Invalid ETH address: ${address}`,
  },
  'ai.apiError': {
    fr: (detail: string) => `Erreur API Claude: ${detail}`,
    en: (detail: string) => `Claude API error: ${detail}`,
  },
  // A signal the registry does not declare. Named, because the caller is a line of
  // web code that spelled a key: the value is the whole diagnosis.
  'achievement.unknownSignal': {
    fr: (key: string) => `Succès inconnu: ${key}`,
    en: (key: string) => `Unknown achievement: ${key}`,
  },
  // A file from a version this build cannot read. Refused whole rather than half-read:
  // the keys it does not recognise are exactly the ones it would drop in silence.
  'restore.unknownVersion': {
    fr: (version: string) =>
      `Version d'export inconnue: ${version}. Cette version de Badlen lit les versions 1, 2 et 3.`,
    en: (version: string) =>
      `Unknown export version: ${version}. This build of Badlen reads versions 1, 2 and 3.`,
  },
  // Rate limiting. The value is a rendered delay ("30 secondes", "2 minutes"), so the
  // reader knows how long to wait instead of facing a bare 429 (see formatRetryDelay).
  'throttle.tooManyAttempts': {
    fr: (delay: string) => `Trop de tentatives. Réessayez dans ${delay}.`,
    en: (delay: string) => `Too many attempts. Try again in ${delay}.`,
  },
  'throttle.tooManyRequests': {
    fr: (delay: string) => `Trop de requêtes. Réessayez dans ${delay}.`,
    en: (delay: string) => `Too many requests. Try again in ${delay}.`,
  },
} as const;

const TABLE: Record<Locale, Record<keyof typeof FR, string>> = { fr: FR, en: EN };

export type MessageKey = keyof typeof FR;
export type ParameterizedKey = keyof typeof PARAMETERIZED;

/** A user-facing message in the language of the request being served. */
export function msg(key: MessageKey, locale: Locale = currentLocale()): string {
  return TABLE[locale][key];
}

/** The same, for the messages that quote a value from the failure. */
export function msgWith(
  key: ParameterizedKey,
  value: string,
  locale: Locale = currentLocale(),
): string {
  return PARAMETERIZED[key][locale](value);
}

/**
 * A wait time a person can read: seconds under a minute, whole minutes above it,
 * rounded up so the message never tells someone to come back too early. Used by the
 * rate limiter, whose delays are the only ones the interface has to spell out.
 */
export function formatRetryDelay(seconds: number, locale: Locale = currentLocale()): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) {
    return locale === 'fr' ? `${s} seconde${s > 1 ? 's' : ''}` : `${s} second${s > 1 ? 's' : ''}`;
  }
  const m = Math.ceil(s / 60);
  return `${m} minute${m > 1 ? 's' : ''}`;
}

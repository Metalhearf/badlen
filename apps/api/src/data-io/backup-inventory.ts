/**
 * What a backup carries, column by column.
 *
 * A module and not a constant inside a test, on the model of `wipe-inventory.ts`, because
 * two files read it: `backup-coverage.test.ts` holds it against schema.prisma so a column
 * added tomorrow cannot stay unfiled, and `roundtrip.live.test.ts` compares every column
 * filed here as carried across a real export and restore, after asking its fixture to fill
 * each one with a value a loss would change.
 *
 * `carried` means the value travels in an export and comes back on a restore, under the
 * name given. Everything else is in `leftOut` with the reason it is not a defect.
 *
 * The inventory covers the scalar columns of every model. Relation fields are not
 * columns and are not listed; a foreign key is, because an export has to say what it
 * points at some other way.
 */

/** Column -> the key it travels under in the export, or `''` when the name is the same. */
type Carried = Record<string, string>;
/** Column -> why an export does not carry it. */
type LeftOut = Record<string, string>;

const SURROGATE = 'A surrogate id: an export names rows by their natural key, never by id.';
const CLOCK = 'Row bookkeeping, written by the database on the way in.';
const SYNC_ORDER =
  'Written on the way in. The bank sync reads a line stored after its balance as not yet counted, so a restore writes lines before balances.';
const ISSUED_ONCE =
  'A key is issued once and shown once; a restored hash names a secret nobody holds.';
const IDENTITY =
  'Belongs to the account that receives the restore, not to the data being restored: ' +
  'a restore merges into a signed-in reader and must never rewrite who they are.';

const RELAY =
  'The relay is armed again by hand after a restore: it takes the password, the second ' +
  'factor and an address the relative confirms, and a file must not send a letter on.';

const SHARE_LINK =
  'A link opens an estate to whoever holds it and lasts days: a restored one would revive a link the reader may have revoked, so the reader makes new ones.';

export const INVENTORY: Record<string, { carried: Carried; leftOut: LeftOut }> = {
  User: {
    carried: { investorProfile: '', preferences: '', avatarIcon: '', avatarColor: '' },
    leftOut: {
      id: SURROGATE,
      email: IDENTITY,
      username: IDENTITY,
      passwordHash: IDENTITY,
      role: IDENTITY,
      firstName: IDENTITY,
      lastName: IDENTITY,
      isDemo: 'A property of the demonstration account, which is not a reader.',
      totpSecret:
        'Encrypted with SECRET_ENCRYPTION_KEY, which lives in the environment and not in ' +
        'the file: an exported secret would be either unreadable or a key in plain sight.',
      totpEnabled: 'Follows the secret above.',
      recoveryCodes: 'Follows the secret above.',
      totpLastStep:
        'A replay watermark for the second factor, meaningless without the secret it guards, ' +
        'which is itself left out; a fresh account starts it over anyway.',
      resetTokenHash: 'A single-use token that expires in an hour.',
      resetTokenExpiresAt: 'Follows the token above.',
      pendingEmail: 'An address not yet proved, waiting on a link that expires in an hour.',
      emailTokenHash: 'Follows the pending address above.',
      emailTokenExpiresAt: 'Follows the pending address above.',
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  CourseProgress: {
    carried: {
      read: 'courseProgress.read',
      quiz: 'courseProgress.quiz',
      lessons: 'courseProgress.lessons',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY, updatedAt: CLOCK },
  },
  HandOver: {
    carried: {
      note: 'handOver.note',
      contacts: 'handOver.contacts',
      papers: 'handOver.papers',
      untracked: 'handOver.untracked',
      showAmounts: 'handOver.showAmounts',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY, updatedAt: CLOCK },
  },
  Relay: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      relativeName: RELAY,
      relativeEmail: RELAY,
      confirmedAt: RELAY,
      inviteTokenHash: RELAY,
      code: RELAY,
      withExport: RELAY,
      silenceDays: RELAY,
      lastAliveAt: RELAY,
      stage: RELAY,
      stageAt: RELAY,
      aliveTokenHash: RELAY,
      dossierTokenHash: RELAY,
      checkedAt: RELAY,
      heldAt: RELAY,
      createdAt: CLOCK,
    },
  },
  ShareLink: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      note: SHARE_LINK,
      tokenHash: SHARE_LINK,
      token: SHARE_LINK,
      charts: SHARE_LINK,
      mode: SHARE_LINK,
      code: SHARE_LINK,
      codeFailures: SHARE_LINK,
      lockedAt: SHARE_LINK,
      expiresAt: SHARE_LINK,
      revokedAt: SHARE_LINK,
      openCount: SHARE_LINK,
      lastOpenedAt: SHARE_LINK,
      createdAt: CLOCK,
    },
  },
  RelayEvent: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      at: 'The journal of a relay the file does not carry; it describes this instance only.',
      kind: 'Follows the journal above.',
      detail: 'Follows the journal above.',
    },
  },
  Goal: {
    carried: {
      kind: 'goals[].kind',
      name: '',
      icon: '',
      targetAmount: '',
      monthlyExpenses: '',
      monthsCovered: '',
      horizonMonths: '',
      contributionAmount: '',
      contributionFrequency: '',
      // Ids never travel: the accounts funding a goal are named the way an export names
      // every account, and a name it cannot match on the way back is dropped and counted.
      accountIds: 'goals[].accountNames, beside accountLines',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY, createdAt: CLOCK, updatedAt: CLOCK },
  },
  LifeEvent: {
    carried: {
      type: 'lifeEvents[].type',
      note: '',
      startsOn: '',
      precision: '',
      approximate: '',
      endsOn: '',
      endPrecision: '',
      // By name, like a goal's accounts: ids never travel.
      accountId: 'lifeEvents[].accountName, beside accountLine',
      onCharts: '',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY, createdAt: CLOCK, updatedAt: CLOCK },
  },
  UserAchievement: {
    carried: { key: 'achievements[].key', unlockedAt: '', seenAt: '' },
    leftOut: { id: SURROGATE, userId: IDENTITY },
  },
  ApiKey: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      name: ISSUED_ONCE,
      keyHash: ISSUED_ONCE,
      prefix: ISSUED_ONCE,
      scopes: ISSUED_ONCE,
      expiresAt: ISSUED_ONCE,
      lastUsedAt: ISSUED_ONCE,
      revokedAt: ISSUED_ONCE,
      createdAt: CLOCK,
    },
  },
  RefreshToken: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      tokenHash: 'A live session of a browser that is not the one restoring.',
      expiresAt: 'Follows the session above.',
      revokedAt: 'Follows the session above.',
      userAgent: 'Follows the session above.',
      ip: 'Follows the session above.',
      lastUsedAt: 'Follows the session above.',
      persistent: 'Follows the session above.',
      familyId: 'Follows the session above.',
      createdAt: CLOCK,
    },
  },
  Account: {
    carried: {
      name: 'accounts[].name',
      type: '',
      institution: '',
      currency: '',
      iban: '',
      bic: '',
      syncMode: '',
      connectorMeta: '',
      archivedAt: '',
      openedAt: '',
      costBasis: '',
      contributionsEur: '',
      contributionsStatedAt: '',
      savingsProduct: '',
      inLetter: '',
      platformFeeAnnual: '',
      platformFeeAnnualPct: '',
      taxSocialPct: '',
      taxIncomePct: '',
      taxMaturedIncomePct: '',
      loanOriginalPrincipal: '',
      loanRatePct: '',
      loanTermMonths: '',
      linkedAccountId: 'accounts[].linkedAccountName, beside linkedAccountLine',
      realEstateKind: '',
      areaSqm: '',
      address: '',
      builtYear: '',
      details: '',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      statementTemplate:
        'A column mapping the next statement import guesses again for the reader to confirm.',
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  Asset: {
    carried: {
      // On its own since version 4, rather than only inside the held lines and the
      // lots that happen to name one: an asset nothing points at is otherwise in no file.
      kind: 'assets[].kind',
      isin: '',
      ticker: '',
      coingeckoId: '',
      contract: '',
      name: '',
      currency: '',
      ter: 'assets[].ter',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      composition: 'A cache of a keyless lookup, refetched on the next read.',
      compositionFetchedAt: 'Follows the cache above.',
      quoteError:
        'The state of the last price fetch on this instance, earned again on the next one.',
      quoteErrorAt: 'Follows the state above.',
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  Trade: {
    carried: {
      assetId: 'accounts[].trades[].asset',
      isin: '',
      securityName: '',
      date: '',
      side: '',
      quantity: '',
      unitPrice: '',
      amount: '',
      fee: '',
      currency: '',
      source: '',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      accountId: 'The lot travels inside its account.',
      createdAt: CLOCK,
    },
  },
  Holding: {
    carried: {
      assetId: 'accounts[].holdings[].asset',
      quantity: '',
      costBasis: '',
      feesTotal: '',
      worthlessAt: '',
      entryDate: '',
    },
    leftOut: {
      id: SURROGATE,
      accountId: 'The line travels inside its account.',
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  ManualBalance: {
    carried: {
      date: 'accounts[].manualBalances[].date',
      balance: '',
      currency: '',
      changeKind: '',
    },
    leftOut: {
      id: SURROGATE,
      accountId: 'The balance travels inside its account.',
      createdAt: SYNC_ORDER,
    },
  },
  DeletedTransaction: {
    carried: { dedupHash: 'accounts[].deletedTransactions[].dedupHash', deletedAt: '' },
    leftOut: { id: SURROGATE, accountId: 'The gravestone travels inside its account.' },
  },
  Transaction: {
    carried: {
      date: 'accounts[].transactions[].date',
      amount: '',
      currency: '',
      label: '',
      type: '',
      fee: '',
      tax: '',
      categoryId: 'accounts[].transactions[].categoryName',
      note:
        'The reader wrote it themselves, and nothing else on the row is like that: a ' +
        'label comes from the statement, a category can be inferred again by the rules, ' +
        'an amount is on the bank record. A backup that dropped this lost it for good.',
      source: '',
      dedupHash: '',
    },
    leftOut: {
      id: SURROGATE,
      accountId: 'The operation travels inside its account.',
      searchText:
        'Derived: `label` and `note` folded for the search, rebuilt from the two of them ' +
        'on the way back in by the one function that folds them anywhere. Carrying it ' +
        'would put a stored fold beside sources a hand-edited file may have moved, and a ' +
        'fold that disagrees with its sources is a row the search cannot find.',
      createdAt: SYNC_ORDER,
    },
  },
  Category: {
    carried: {
      name: 'categories[].name',
      parentId: 'categories[].parentName',
      seedKey: 'categories[].seedKey',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY },
  },
  CategoryRule: {
    carried: {
      pattern: 'categoryRules[].pattern',
      categoryId: 'categoryRules[].categoryName',
      priority: '',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY, createdAt: CLOCK },
  },
  PriceHistory: {
    carried: {
      assetId: 'prices[].asset',
      date: 'prices[].points[].date',
      price: '',
      currency: '',
    },
    leftOut: { id: SURROGATE },
  },
  NetWorthSnapshot: {
    carried: {
      date: 'snapshots[].date',
      gross: '',
      liabilities: '',
      net: '',
      breakdown: '',
    },
    leftOut: { id: SURROGATE, userId: IDENTITY, createdAt: CLOCK },
  },
  Credential: {
    // Carried only by an export sealed under a passphrase, and decrypted on the way
    // out: the three columns below are one secret stored in three pieces, and what
    // travels is the secret, not the pieces. Copying the ciphertext across would make
    // the file worth exactly what SECRET_ENCRYPTION_KEY is worth, and that key lives
    // outside the file, so a backup that depended on it would look complete and not be.
    // A plain export still carries none of this, and the restore says which of the two
    // shapes it received.
    carried: {
      provider: 'secrets.credentials[].provider',
      label: 'secrets.credentials[].label',
      ciphertext: 'secrets.credentials[].secret (decrypted)',
      iv: 'secrets.credentials[].secret (decrypted)',
      authTag: 'secrets.credentials[].secret (decrypted)',
      keyId: 'secrets.credentials[].secret (decrypted)',
      meta: 'secrets.credentials[].meta',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  AppSetting: {
    carried: {},
    leftOut: {
      key: 'An instance setting, not the data of a reader: it belongs to whoever runs the server.',
      value: 'Follows the setting above.',
      updatedAt: CLOCK,
    },
  },
};

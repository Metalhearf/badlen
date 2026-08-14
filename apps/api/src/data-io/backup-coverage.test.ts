import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What a backup carries, column by column, held against the schema.
 *
 * The point of this file is the failure it produces, not the assertions it passes.
 * Adding a column to schema.prisma makes it red until someone writes the column down
 * here as carried or as deliberately left out, with the reason. That is the only thing
 * standing between a new hand-entered field and a restore that silently comes back
 * without it, which is how the TER of a fund, the fees of a held line and the fee and
 * tax of an operation were all lost until this morning.
 *
 * `CARRIED` means the value travels in an export and comes back on a restore, under the
 * name given. Everything else is in `LEFT_OUT` with the reason it is not a defect.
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
const ISSUED_ONCE =
  'A key is issued once and shown once; a restored hash names a secret nobody holds.';
const STAGING =
  'A column of the two import staging tables, which no code path has ever written: there ' +
  'has never been a row here to carry, and the reason is not a lifecycle. The two-step ' +
  'import these tables are shaped for was never offered by any route; the import that ' +
  'exists writes its operations straight away and its dry run keeps nothing.';
const IDENTITY =
  'Belongs to the account that receives the restore, not to the data being restored: ' +
  'a restore merges into a signed-in reader and must never rewrite who they are.';

const INVENTORY: Record<string, { carried: Carried; leftOut: LeftOut }> = {
  User: {
    carried: { investorProfile: '', preferences: '' },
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
      resetTokenHash: 'A single-use token that expires in an hour.',
      resetTokenExpiresAt: 'Follows the token above.',
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  CourseProgress: {
    carried: { read: 'courseProgress.read', quiz: 'courseProgress.quiz' },
    leftOut: { id: SURROGATE, userId: IDENTITY, updatedAt: CLOCK },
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
      accountIds: 'goals[].accountNames',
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
      loanOriginalPrincipal: '',
      loanRatePct: '',
      loanTermMonths: '',
      linkedAccountId: 'accounts[].linkedAccountName',
      realEstateKind: '',
      areaSqm: '',
      address: '',
      builtYear: '',
      details: '',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      connectorId:
        'A surrogate id pointing at a Credential, and no code reads it: an account ' +
        'carries its own chain and address in connectorMeta. The secrets themselves ' +
        'travel in a sealed export, named by provider rather than by id.',
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  Asset: {
    carried: {
      kind: 'holdings[].asset.kind',
      isin: '',
      ticker: '',
      coingeckoId: '',
      name: '',
      currency: '',
      ter: 'holdings[].asset.ter',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      composition: 'A cache of a keyless lookup, refetched on the next read.',
      compositionFetchedAt: 'Follows the cache above.',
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
      createdAt: CLOCK,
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
      createdAt: CLOCK,
    },
  },
  Category: {
    carried: { name: 'categories[].name', parentId: 'categories[].parentName' },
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
      meta: 'secrets.credentials[].meta',
    },
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      createdAt: CLOCK,
      updatedAt: CLOCK,
    },
  },
  ImportBatch: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      source: STAGING,
      status: STAGING,
      createdAt: CLOCK,
    },
  },
  StagedTransaction: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      batchId: STAGING,
      targetAccountId: STAGING,
      date: STAGING,
      amount: STAGING,
      currency: STAGING,
      label: STAGING,
      type: STAGING,
      category: STAGING,
      dedupHash: STAGING,
      isDuplicate: STAGING,
      include: STAGING,
    },
  },
  MappingProfile: {
    carried: {},
    leftOut: {
      id: SURROGATE,
      userId: IDENTITY,
      name:
        'Column mapping of a bank CSV. Not carried today, which costs the reader one ' +
        're-mapping per bank after a restore, and the restore names it. The cost is ' +
        'theoretical for now: no code path writes this table, the import that exists ' +
        'validates its transactions directly. Carrying it is left for the day an ' +
        'import screen fills it.',
      institution: 'Follows the profile above.',
      mapping: 'Follows the profile above.',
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

/** The scalar columns of a model. A relation field is not a column and is skipped. */
const SCALARS = new Set([
  'String',
  'Int',
  'Boolean',
  'DateTime',
  'Decimal',
  'Json',
  'Float',
  'BigInt',
  'Bytes',
]);

function schemaColumns(): Map<string, string[]> {
  const schema = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');
  const models = new Map<string, string[]>();
  for (const m of schema.matchAll(/^model (\w+) \{(.*?)^\}/gms)) {
    const columns: string[] = [];
    for (const raw of m[2]!.split('\n')) {
      const line = raw.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;
      const [name, type] = line.split(/\s+/);
      if (!name || !type) continue;
      if (SCALARS.has(type.replace(/[?[\]]/g, ''))) columns.push(name);
    }
    models.set(m[1]!, columns);
  }
  return models;
}

describe('what a backup carries', () => {
  const models = schemaColumns();

  it('knows every model the schema declares', () => {
    expect([...models.keys()].sort()).toEqual(Object.keys(INVENTORY).sort());
  });

  it.each([...schemaColumns().keys()])('accounts for every column of %s', (model) => {
    const entry = INVENTORY[model]!;
    const declared = [...Object.keys(entry.carried), ...Object.keys(entry.leftOut)];
    // Every column is on exactly one of the two lists. A new one is on neither, and
    // that is the failure this file exists for: say whether a backup carries it.
    expect(declared.sort()).toEqual([...models.get(model)!].sort());
    expect(declared).toHaveLength(new Set(declared).size);
  });

  it('gives a reason for every column it leaves out', () => {
    for (const [model, entry] of Object.entries(INVENTORY)) {
      for (const [column, reason] of Object.entries(entry.leftOut)) {
        expect(reason.length, `${model}.${column}`).toBeGreaterThan(20);
      }
    }
  });
});

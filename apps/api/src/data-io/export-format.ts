import type { EncryptedBackup } from '../crypto/backup-crypto.service';

/**
 * The shape of a backup file: what an export writes, what an import may read, and what a
 * restore reports back. `data-io.service.ts` does the reading and writing.
 */

/** The two export scopes, the one list both doors (POST `@IsIn`, GET check) read. */
export const EXPORT_SCOPES = ['personal', 'full'] as const;

export type ExportScope = (typeof EXPORT_SCOPES)[number];

/**
 * Natural key of an asset: no ids travel in an export. `ter` travels along, not as part
 * of the key: it is typed by hand and nothing refetches it.
 */
export interface ExportedAsset {
  kind: string;
  isin: string | null;
  ticker: string | null;
  coingeckoId: string | null;
  /** A chain token's `<chain>:<contract>`. Optional: older files restore by ticker. */
  contract?: string | null;
  name: string;
  currency: string;
  ter: string | null;
}

// Versioned, self-contained, human-editable dump of a user's data. `personal` is what is
// lost for ever without the database; `full` adds the derived tables (snapshots, prices,
// achievements), absent rather than empty from a `personal` export.
export interface DataExport {
  schemaVersion: 4;
  exportedAt: string;
  scope: ExportScope;
  /** Hand-answered questionnaire (birth date, employment, salary...). Unrecoverable. */
  investorProfile: unknown;
  /** Palette, theme, language, default window, hidden tiles... Unrecoverable. */
  preferences: unknown;
  /** The avatar picked in Settings, a name of AVATAR_ICONS and one of AVATAR_COLORS. */
  avatarIcon: string | null;
  avatarColor: string | null;
  categories: Array<{
    name: string;
    parentName: string | null;
    /**
     * Which category of the shipped tree this is, so a rename does not lose the identity
     * `isNonExpense` answers off. The catch-up re-derives a key from a parent's shape; this
     * covers the cases with no shape left. Optional: older files restore through the
     * catch-up, so the version does not move.
     */
    seedKey?: string | null;
  }>;
  /** The reader's own categorization rules, never shipped in the repo. */
  categoryRules: Array<{
    pattern: string;
    categoryName: string;
    /** Which `categoryName`, since two parents may hold one each. Absent from older files. */
    categoryParentName?: string | null;
    priority: number;
  }>;
  /**
   * Every asset this reader has named, held or not (version 4): otherwise a fund sold last
   * year, its TER and its price series are in no file at all.
   */
  assets: ExportedAsset[];
  /** Where the reader is in the course, kept server-side so it survives a cleared browser. */
  courseProgress: { read: unknown; quiz: unknown; lessons?: unknown } | null;
  /** The letter to the reader's relatives. Absent from an older file, which leaves it alone. */
  handOver?: {
    note: string;
    contacts: string;
    papers: string;
    untracked: string;
    showAmounts: boolean;
  } | null;
  /**
   * What the reader is saving toward, the safety cushion included. Funding accounts travel
   * by name; a name a restore cannot match is dropped, not refused. Absent means "no
   * goals", never "delete the ones already there".
   */
  goals?: Array<{
    kind: string;
    name: string;
    icon: string | null;
    targetAmount: string;
    monthlyExpenses: string | null;
    monthsCovered: number | null;
    horizonMonths: number | null;
    contributionAmount: string | null;
    contributionFrequency: string | null;
    accountNames: string[];
    /** Each account's place in `accounts`, since two may share a name; absent from older files. */
    accountLines?: number[];
  }>;
  /**
   * What the reader stated on Parcours. The linked account travels by name, like a goal's;
   * dates are days. Absent means none, never "delete the ones already there".
   */
  lifeEvents?: Array<{
    type: string;
    note: string | null;
    startsOn: string;
    precision: string;
    approximate: boolean;
    endsOn: string | null;
    endPrecision: string | null;
    accountName: string | null;
    /** Its place in `accounts`, as for a goal's. */
    accountLine?: number | null;
    onCharts: boolean;
  }>;
  accounts: Array<{
    name: string;
    type: string;
    institution: string | null;
    currency: string;
    /**
     * The IBAN and BIC, in the plain file: neither opens anything, like a wallet address.
     * A plain export of a bank account carries its IBAN.
     */
    iban: string | null;
    bic: string | null;
    syncMode: string;
    connectorMeta: unknown;
    archivedAt: string | null;
    openedAt: string | null;
    costBasis: string | null;
    /**
     * What the reader stated they have paid into a capped envelope, and when; derivable
     * from nothing. Absent (older file) means "leave the column alone".
     */
    contributionsEur: string | null;
    contributionsStatedAt: string | null;
    /**
     * The declared annual platform fee, in euros or as a percentage of the account's
     * value; derivable from nothing. Absent means "leave the column alone", never "charges
     * nothing". An older file's `platformFeePerOperation` is read past: the column is gone.
     */
    platformFeeAnnual: string | null;
    platformFeeAnnualPct: string | null;
    /**
     * The reader's tax rates for this account's gains, overriding the defaults. Absent
     * means "leave the column alone".
     */
    taxSocialPct: string | null;
    taxIncomePct: string | null;
    taxMaturedIncomePct: string | null;
    loanOriginalPrincipal: string | null;
    loanRatePct: string | null;
    loanTermMonths: number | null;
    /** The property a financing loan funds, named the way accounts are named here. */
    linkedAccountName: string | null;
    /** Its place in `accounts`, as for a goal's. */
    linkedAccountLine?: number | null;
    realEstateKind: string | null;
    /** Which regulated product a passbook is, and therefore which ceiling reads it. */
    savingsProduct: string | null;
    /** Whether the letter to the relatives lists it; absent from an older file. */
    inLetter?: boolean;
    areaSqm: number | null;
    address: string | null;
    builtYear: number | null;
    details: unknown;
    holdings: Array<{
      asset: ExportedAsset;
      quantity: string;
      costBasis: string | null;
      /** Cumulative fees paid on the line, typed in by hand and recomputed by nothing. */
      feesTotal: string | null;
      /**
       * When the reader declared the line worth nothing, a full ISO instant so a backup
       * comes back byte for byte. Absent means "leave the column alone", never "alive".
       */
      worthlessAt: string | null;
      /**
       * The day the line entered the portfolio, where its rebuilt history may begin.
       * Absent means "leave the column alone", never "entered today".
       */
      entryDate: string | null;
    }>;
    manualBalances: Array<{
      date: string;
      balance: string;
      currency: string;
      /**
       * What the reader said the step from the previous balance was, a fact about their
       * own money. Absent (older file) means "nobody has said".
       */
      changeKind: string | null;
    }>;
    transactions: Array<{
      date: string;
      amount: string;
      currency: string;
      label: string;
      type: string | null;
      /** Fee and withheld tax, both money the reader entered, both absent from an older file. */
      fee: string | null;
      tax: string | null;
      categoryName: string | null;
      /** Which `categoryName`, since two parents may hold one each. Absent from older files. */
      categoryParentName?: string | null;
      /** The reader's own annotation, the one thing nothing can put back. Absent: no note. */
      note: string | null;
      source: string | null;
      /**
       * The row's identity, carried, not recomputed: a hand-entered `manual:<uuid>` lets two
       * identical operations both exist, which a recomputed fingerprint would collapse.
       */
      dedupHash: string;
    }>;
    /** Deletions. Removing a line is a decision the user made, and nothing recomputes it. */
    deletedTransactions: Array<{ dedupHash: string; deletedAt: string }>;
    /** Dated buy/sell lots. The user's own history, not derivable from anything else. */
    trades: Array<{
      asset: ExportedAsset | null;
      isin: string | null;
      securityName: string | null;
      date: string;
      side: string;
      quantity: string;
      unitPrice: string;
      amount: string;
      fee: string | null;
      currency: string;
      source: string | null;
    }>;
  }>;
  /** `full` only: one derived daily point per user, recomputable from accounts and prices. */
  snapshots?: Array<{
    date: string;
    gross: string;
    liabilities: string;
    net: string;
    breakdown: unknown;
  }>;
  /**
   * `full` only: market data, refetchable. Grouped by asset, and limited to the assets
   * this user reaches: PriceHistory has no `userId`, so the whole table would leak what
   * other people hold.
   */
  prices?: Array<{
    asset: ExportedAsset;
    points: Array<{ date: string; price: string; currency: string }>;
  }>;
  /** `full` only: gamification, re-earned from the underlying data. */
  achievements?: Array<{ key: string; unlockedAt: string; seenAt: string | null }>;
  /**
   * The reader's secrets, in the clear, present **only inside a sealed envelope**. A plain
   * export carries none of this and stays readable.
   */
  secrets?: ExportedSecrets;
}

/**
 * The `Credential` rows, decrypted so they depend on the passphrase alone and never on
 * `SECRET_ENCRYPTION_KEY`. Provider API keys, NOT wallet addresses, which ride in
 * `accounts.connectorMeta` in every file. `provider` is whatever the file says.
 */
export interface ExportedSecrets {
  credentials: Array<{
    provider: string;
    label: string | null;
    /** The secret itself: the provider API key, in the clear inside the envelope. */
    secret: string;
    meta: unknown;
  }>;
  /**
   * Rows this instance can no longer open (`SECRET_ENCRYPTION_KEY` regenerated), counted
   * so the reader hears it from the export rather than from a connector going quiet.
   */
  unreadable: number;
}

export type ExportedAccount = DataExport['accounts'][number];

/**
 * What the restore reads (`READABLE_VERSIONS`): a version 4 file, which is what the export
 * writes today, and the version 1, version 2 and version 3 files still in readers' backup
 * folders. Everything past the version is optional because older files lack later keys,
 * mostly inside `accounts`. Nothing validates a file beyond its version: this says what
 * may be in it, never what is.
 */
export interface ImportableExport {
  schemaVersion?: unknown;
  scope?: unknown;
  assets?: DataExport['assets'];
  investorProfile?: unknown;
  preferences?: unknown;
  avatarIcon?: unknown;
  avatarColor?: unknown;
  courseProgress?: DataExport['courseProgress'];
  handOver?: DataExport['handOver'];
  categories?: DataExport['categories'];
  categoryRules?: DataExport['categoryRules'];
  goals?: DataExport['goals'];
  lifeEvents?: DataExport['lifeEvents'];
  accounts?: Array<Partial<ExportedAccount>>;
  snapshots?: DataExport['snapshots'];
  prices?: DataExport['prices'];
  achievements?: DataExport['achievements'];
  /** Only ever present in a file that arrived sealed. */
  secrets?: Partial<ExportedSecrets>;
}

/**
 * What `POST /data/import` accepts: a plain export or a sealed envelope. `passphrase` is
 * added by the client beside the file, never inside it.
 */
export type ImportBody = (ImportableExport | EncryptedBackup) & { passphrase?: unknown };

/** How the file that was just restored was protected, echoed back to the reader. */
export type ImportEncryption = 'none' | 'passphrase';

/** Something the file carried that the restore did not write, and why it did not. */
interface RestoreSkip {
  /** The table, or the part of the file, the remark is about. */
  what: string;
  /** Rows dropped. Zero when the remark is about the file's shape rather than its rows. */
  count: number;
  reason: string;
}

/**
 * What a restore did, table by table: every table has a counter, and anything declined is
 * named in `skipped` with its reason. Nothing is dropped in silence.
 */
export interface ImportReport {
  /** The version of the file that was read, once accepted. */
  schemaVersion: number;
  /** The scope the file was taken at, echoed back. */
  scope: string;
  /**
   * A plain file or a sealed one, said outright: the two carry different things, and a
   * reader restoring the wrong one would otherwise learn it from a quiet connector.
   */
  encryption: ImportEncryption;
  /** Rows written. `profile` and `preferences` are one row each, so 0 or 1. */
  restored: {
    profile: number;
    preferences: number;
    /** `courseProgress` is one row, so 0 or 1, like the two above. */
    courseProgress: number;
    handOver: number;
    categories: number;
    categoryRules: number;
    /** Goals, the safety cushion counted among them. */
    goals: number;
    lifeEvents: number;
    accounts: number;
    holdings: number;
    balances: number;
    transactions: number;
    trades: number;
    tombstones: number;
    snapshots: number;
    prices: number;
    achievements: number;
    /** Provider API keys, which only a sealed file carries. Addresses are in both. */
    credentials: number;
  };
  skipped: RestoreSkip[];
}

/**
 * The file versions this build reads. Anything else is refused whole: keys this code does
 * not recognise would be dropped in silence by a half-read.
 */
export const READABLE_VERSIONS = [1, 2, 3, 4];

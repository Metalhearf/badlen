import type { EncryptedBackup } from '../crypto/backup-crypto.service';

/**
 * The shape of a backup file: what an export writes, what an import may read, and what
 * a restore reports back. Nothing here reads or writes a row; `data-io.service.ts` is
 * what turns a database into one of these and back.
 */

/**
 * The two scopes an export can be asked for, and the one list both doors read it
 * against: the `@IsIn` of `ExportRequestDto` for the POST, and the hand-written check
 * in the controller for the GET, which has no schema to be refused by. A second copy of
 * these two words is how a scope renamed one day would be accepted by one door and
 * refused by the other.
 */
export const EXPORT_SCOPES = ['personal', 'full'] as const;

export type ExportScope = (typeof EXPORT_SCOPES)[number];

/**
 * Natural key of an asset: no ids travel in an export, so this is how a row names one.
 *
 * `ter` is not part of that key, it travels along with it: the ongoing charge is typed
 * in by hand on the positions page and nothing refetches it, so an export that carried
 * the identity of a fund without its TER lost a hand-entered figure that feeds the fees
 * page and the cost projection.
 */
export interface ExportedAsset {
  kind: string;
  isin: string | null;
  ticker: string | null;
  coingeckoId: string | null;
  name: string;
  currency: string;
  ter: string | null;
}

// Versioned, self-contained, human-editable dump of a user's data.
//
// The two scopes split on one line: `personal` is everything that is lost forever if
// the database is gone, `full` is that plus everything a rebuild would recompute on
// its own. So the derived tables (snapshots, market prices, achievements) are the only
// keys that vary, and they are absent from a `personal` export rather than empty.
export interface DataExport {
  schemaVersion: 4;
  exportedAt: string;
  scope: ExportScope;
  /** Hand-answered questionnaire (birth date, employment, salary...). Unrecoverable. */
  investorProfile: unknown;
  /** Palette, theme, language, default window, hidden tiles... Unrecoverable. */
  preferences: unknown;
  categories: Array<{
    name: string;
    parentName: string | null;
    /**
     * Which category of the shipped tree this is, when it is one of them, so the identity
     * travels with the backup instead of being guessed again on arrival.
     *
     * The only other thing in the list is the reader's name, and a name is what a rename
     * takes away: a family of internal transfers called something else is still the family
     * whose euros are moves and not spending, and everything reading `isNonExpense`
     * answers off this column.
     *
     * The catch-up on the way in re-derives a key from the shape under a parent, so a
     * renamed family that still carries its own children needs no help. This field is for
     * the cases with no shape left to read: a parent whose children were renamed too, and
     * a family the tree gives no children at all.
     *
     * Optional, and absent is not a value: a file written before this key existed restores
     * through that same catch-up, so the format's version does not move.
     */
    seedKey?: string | null;
  }>;
  /**
   * The reader's own categorization rules, which name their own merchants and their own
   * neighbours. Deliberately never shipped in the repo, so nothing but this file has
   * them.
   */
  categoryRules: Array<{ pattern: string; categoryName: string; priority: number }>;
  /**
   * Every security, fund and coin this reader has named, whether or not anything still
   * points at one. Added in version 4, because without this list an asset travels only
   * inside the holdings and the trades that reach it: one that is neither held nor traded,
   * its hand-typed TER and its whole price series are in no file at all and nothing says
   * so. A fund sold last year is exactly the fund whose charge nobody remembers.
   */
  assets: ExportedAsset[];
  /**
   * Where the reader is in the course, and what they answered. Kept on the server
   * precisely so it survives a cleared browser, which makes it something a restore has
   * to put back.
   */
  courseProgress: { read: unknown; quiz: unknown } | null;
  /**
   * What the reader is saving toward, the safety cushion included. Hand-stated and derived
   * from nothing, so it is lost with the database if a backup does not carry it.
   *
   * The accounts funding each goal travel by name, like the loan-to-property link, because
   * an export names accounts and never ids. A name a restore cannot match is dropped
   * rather than refused: the goal is worth putting back one account short.
   *
   * Absent means "no goals", never "delete the ones already there".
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
  }>;
  accounts: Array<{
    name: string;
    type: string;
    institution: string | null;
    currency: string;
    /**
     * The account's IBAN and its bank's BIC, both null when the reader stated neither.
     *
     * They travel in the plain file rather than in the sealed `secrets` block: what a
     * passphrase protects is what a leak would let somebody do, and neither of these opens
     * anything, which is the same reason a wallet address travels in the clear. Worth
     * saying plainly all the same: a plain export of a bank account carries its IBAN.
     */
    iban: string | null;
    bic: string | null;
    syncMode: string;
    connectorMeta: unknown;
    archivedAt: string | null;
    openedAt: string | null;
    costBasis: string | null;
    /**
     * What the reader stated they have paid into a capped envelope, and the day they
     * stated it. Stated by a person and derivable from nothing: the ceiling of a PEA is
     * on the versements, and no order and no operation in this file is one, so a restore
     * that dropped these two would put the account back with the screen saying it does
     * not know. Absent from a file written before the keys existed, and absent means
     * "leave the column alone".
     */
    contributionsEur: string | null;
    contributionsStatedAt: string | null;
    /**
     * What the reader declared their platform takes for holding this account: a flat
     * amount per year, and one per operation. Stated by a person and derivable from
     * nothing in this file, since no operation in it is an account fee and no schedule of
     * charges is shipped to fall back on. Absent means "leave the column alone", never
     * "this platform charges nothing".
     */
    platformFeeAnnual: string | null;
    platformFeePerOperation: string | null;
    /**
     * What the reader said this account's gains are taxed at, when the ordinary case is
     * not theirs. Percentages, stated by a person and derivable from nothing in this file:
     * dropping them would put the account back estimated at the shipped defaults, which is
     * the case the reader corrected. Absent means "leave the column alone".
     */
    taxSocialPct: string | null;
    taxIncomePct: string | null;
    taxMaturedIncomePct: string | null;
    loanOriginalPrincipal: string | null;
    loanRatePct: string | null;
    loanTermMonths: number | null;
    /** The property a financing loan funds, named the way accounts are named here. */
    linkedAccountName: string | null;
    realEstateKind: string | null;
    /** Which regulated product a passbook is, and therefore which ceiling reads it. */
    savingsProduct: string | null;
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
       * When the reader declared the line worth nothing, as a full ISO instant, null when
       * they never did. Dropping it would put a dead share back at its last quote before
       * it died, which is the figure the declaration exists to replace. The whole instant
       * and not the day the screen shows, so a backup comes back byte for byte. Absent
       * means "leave the column alone", never "it is alive".
       */
      worthlessAt: string | null;
      /**
       * The day the reader says the line entered the portfolio, as a full ISO instant,
       * null when they stated nothing. It is where the rebuilt history of the line may
       * begin, so dropping it would give a long-held portfolio a curve starting on the day
       * of the restore. Absent means "leave the column alone", never "entered today".
       */
      entryDate: string | null;
    }>;
    manualBalances: Array<{
      date: string;
      balance: string;
      currency: string;
      /**
       * What the reader said the step from the previous balance to this one was. A
       * sentence nobody but them can write again: the two figures come back from the
       * file either way and the difference between them is arithmetic, but whether it
       * was interest or a transfer is a fact about their own money. Absent from a file
       * written before this key existed, and absent means "nobody has said".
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
      /**
       * The reader's own annotation, and the one thing on an operation nothing can put
       * back: a label comes from the statement, a category is inferred again by the rules,
       * an amount is on the bank's record. Absent means "no note".
       */
      note: string | null;
      source: string | null;
      /**
       * The row's identity, carried rather than recomputed on the way back. A row
       * entered by hand holds `manual:<uuid>`, which hashes nothing on purpose so two
       * identical operations can both exist; recomputing it from date, amount and label
       * gives the pair one fingerprint, and the unique index keeps one of the two.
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
   * `full` only: market data, refetchable from Yahoo and CoinGecko. Grouped by asset
   * because the series repeat one natural key over thousands of points, and limited to
   * the assets this user actually reaches: PriceHistory has no `userId`, it hangs off
   * Asset, so exporting the table as it stands would leak what other people hold.
   */
  prices?: Array<{
    asset: ExportedAsset;
    points: Array<{ date: string; price: string; currency: string }>;
  }>;
  /** `full` only: gamification, re-earned from the underlying data. */
  achievements?: Array<{ key: string; unlockedAt: string; seenAt: string | null }>;
  /**
   * The reader's secrets, in the clear, and present **only inside a sealed envelope**.
   *
   * This key is what a passphrase buys. A plain export is byte for byte what it has
   * always been, readable and hand-editable, and carries none of this; asking for a
   * passphrase adds this block and puts the whole file behind that passphrase. The two
   * properties are kept rather than traded, which is the whole shape of the decision.
   */
  secrets?: ExportedSecrets;
}

/**
 * The `Credential` rows, decrypted out of their columns so they depend on the passphrase
 * alone and never on `SECRET_ENCRYPTION_KEY`.
 *
 * This is provider API keys and not wallet addresses. Do not let that sentence grow to
 * cover both, and above all not on the export screen: a wallet address rides in
 * `accounts.connectorMeta`, in the clear, in every file, because an address is public by
 * construction. The passphrase adds this block on top of one that already had them.
 *
 * `provider` is whatever the file says, so a name this build does not know can travel back
 * out. What this build puts in the table is `CREDENTIAL_PROVIDERS`.
 *
 * The values are plaintext here, and that is the point: they sit inside a payload
 * encrypted before it leaves the process, where a ciphertext copied across from the
 * database would only be readable by the instance that wrote it.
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
   * Rows the instance can no longer open itself, because `SECRET_ENCRYPTION_KEY` was
   * regenerated since they were written. They are counted rather than dropped in
   * silence: the file cannot carry what this process cannot read, and the reader has to
   * hear that from the export rather than from a connector going quiet later.
   */
  unreadable: number;
}

export type ExportedAccount = DataExport['accounts'][number];

/**
 * What the restore reads. `READABLE_VERSIONS` below is the authority on which files are
 * one of these: a version 4 file, which is what the export writes today, and the
 * version 1, version 2 and version 3 files still sitting in readers' backup folders.
 *
 * An older file is this shape minus the keys added since, which is why everything past
 * the version is optional here. That optionality covers only the gaps at this level; most
 * of what a later version added is a missing key inside `accounts` rather than next to
 * it. Nothing validates a file beyond its version, so this type says what may be in it
 * and never what is.
 */
export interface ImportableExport {
  schemaVersion?: unknown;
  scope?: unknown;
  assets?: DataExport['assets'];
  investorProfile?: unknown;
  preferences?: unknown;
  courseProgress?: DataExport['courseProgress'];
  categories?: DataExport['categories'];
  categoryRules?: DataExport['categoryRules'];
  goals?: DataExport['goals'];
  accounts?: Array<Partial<ExportedAccount>>;
  snapshots?: DataExport['snapshots'];
  prices?: DataExport['prices'];
  achievements?: DataExport['achievements'];
  /** Only ever present in a file that arrived sealed. */
  secrets?: Partial<ExportedSecrets>;
}

/**
 * What `POST /data/import` accepts: a plain export exactly as before, or a sealed
 * envelope.
 *
 * `passphrase` is not part of any file and never travels in one. The client adds it to
 * the request beside the envelope it read from disk, which is why it sits here rather
 * than in `EncryptedBackup`: a file on disk that carried its own passphrase would be a
 * file with no encryption at all.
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
 * What a restore did, table by table, and everything it did not do.
 *
 * The contract this answers: nothing the export writes is dropped in silence. Every
 * table of the payload has a counter below, and anything the restore declined to write
 * is named in `skipped` with the reason it was declined. A restore that came back short
 * says so here rather than nowhere.
 */
export interface ImportReport {
  /** The version of the file that was read, once accepted. */
  schemaVersion: number;
  /** The scope the file was taken at, echoed back. */
  scope: string;
  /**
   * Which of the two shapes arrived: a plain file, or one that had to be opened with a
   * passphrase. Said rather than left to be inferred from the counts, because the two
   * files carry different things and a reader restoring the wrong one would otherwise
   * only find out when a connector stays quiet.
   */
  encryption: ImportEncryption;
  /** Rows written. `profile` and `preferences` are one row each, so 0 or 1. */
  restored: {
    profile: number;
    preferences: number;
    /** `courseProgress` is one row, so 0 or 1, like the two above. */
    courseProgress: number;
    categories: number;
    categoryRules: number;
    /** Goals, the safety cushion counted among them. */
    goals: number;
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
 * The file versions this build reads. A file from anywhere else is refused whole:
 * the keys it would carry and this code would not recognise are exactly the ones a
 * half-read would drop in silence, which is the defect being fixed here.
 */
export const READABLE_VERSIONS = [1, 2, 3, 4];

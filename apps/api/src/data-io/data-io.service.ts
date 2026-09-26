import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { Prisma } from '../generated/prisma/client';
import { dedupKey, transactionSearchText } from '@badlen/shared';
import { compositeKey } from '../common/composite-key';
import { readLots } from '../common/lot-quantity';
import { msg, msgWith } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { SEED_KEYS } from '../categories/default-taxonomy';
import { adoptSeedKeys } from '../categories/seed-keys';
import {
  BackupCryptoService,
  isEncryptedBackup,
  type EncryptedBackup,
} from '../crypto/backup-crypto.service';
import { ymd } from '../common/date-utc';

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
interface ExportedAsset {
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
     * Which category of the shipped tree this is, when it is one of them, so the
     * identity travels with the backup instead of being guessed again on arrival.
     *
     * The reader's name is the only other thing in this list, and a name is exactly what
     * a rename takes away: a `Mouvements internes` they called `Transferts` is still the
     * family whose euros are moves and not spending, and everything reading
     * `isNonExpense` — the donut, the budget, the recurring charges, the insights, the
     * recommendations, the profile — answers off this column and not off the name.
     *
     * The catch-up on the way in re-derives a key from the shape under a parent, so a
     * renamed family that still carries its own children needs no help. Where there is no
     * shape left to read it has nothing to work from, and that is what this field is for:
     * a parent whose children were renamed too, and `Frais professionnels`, which the tree
     * gives no children at all. Without it a restore turned the reader's own transfers
     * back into spending, in silence.
     *
     * Optional, and absent is not a value: a file written before this key existed
     * restores exactly as it did, through that same catch-up. The format's version does
     * not move, because nothing that reads an older file has to know about this.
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
   * What the reader is saving toward, the safety cushion included. Hand-stated, derived
   * from nothing, and lost with the database if a backup does not carry it.
   *
   * The accounts funding each goal travel by name, the way the loan-to-property link
   * does, because an export names accounts and never ids. A name a restore cannot match
   * is dropped from the list rather than refused: the goal is worth putting back with
   * one account short, and a dangling id would be worse than a missing one.
   *
   * Absent from a file written before this key existed, and absent means "no goals",
   * never "delete the ones already there".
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
     * They travel in the plain file rather than in the sealed `secrets` block, and the
     * paragraph above that block says why in full: what a passphrase protects here is
     * what a leak would let somebody *do*, and neither of these opens anything. A
     * crypto wallet's address already travels in the clear a few keys above for the
     * same reason. What that means for the reader is worth saying plainly all the same:
     * a plain export of a bank account carries the IBAN of that bank account.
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
     * amount per year, and a flat amount per operation. Stated by a person and derivable
     * from nothing in this file -- no operation and no order in it is an account fee, and
     * no bareme is shipped to fall back on -- so a restore that dropped them would put the
     * account back with the fees page saying it was never told. Absent from a file written
     * before the keys existed, and absent means "leave the column alone", never "this
     * platform charges nothing".
     */
    platformFeeAnnual: string | null;
    platformFeePerOperation: string | null;
    /**
     * What the reader said this account's gains are taxed at, when the ordinary case is
     * not theirs: the social levies, the income tax before this envelope's threshold, and
     * the income tax left once it is behind. Percentages.
     *
     * Stated by a person and derivable from nothing in this file. A restore that dropped
     * them would put the account back estimated at the shipped defaults, which is exactly
     * the case the reader corrected. Absent from a file written before the keys existed,
     * and absent means "leave the column alone", never "the ordinary case applies".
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
       * When the reader declared the line worth nothing, as a full ISO instant, null
       * when they never did. Declared by a person and derivable from nothing: a
       * restore that dropped it would put a dead share back at its last quote before
       * it died, which is the figure the declaration exists to replace. The whole
       * instant and not the day the screen shows, so a backup comes back byte for
       * byte rather than rounded to midnight. Absent from a file written before this
       * key existed, and absent means "leave the column alone", never "it is alive".
       */
      worthlessAt: string | null;
      /**
       * The day the reader says the line entered the portfolio, as a full ISO instant,
       * null when they stated nothing. Stated by a person and derivable from nothing:
       * it is where the rebuilt history of the line is allowed to begin, so a restore
       * that dropped it would give a portfolio held since 2015 back a curve that starts
       * on the day of the restore. Absent from a file written before this key existed,
       * and absent means "leave the column alone", never "entered today".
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
       * The reader's own annotation on the line, and the one thing on an operation that
       * nothing anywhere can put back: a label comes from the statement, a category can be
       * inferred again by the rules, an amount is on the bank's own record. This was typed
       * by a person who remembered something, and a restore that dropped it would lose it
       * for good. Absent from a file written before this key existed, and absent means
       * "no note".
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
 * **This is provider API keys, and not wallet addresses.** Do not let that sentence grow
 * to cover both, and above all not on the export screen: a plain file does contain the
 * reader's addresses. `AccountsService.create` writes `connectorMeta` in
 * the clear (accounts.service.ts), `secret-crypto.service.ts` lists an address out of
 * what it encrypts because an address is public by construction, and `export()` copies
 * the column into `accounts` for both shapes of file. Nothing here adds an address to a
 * backup; the passphrase adds this block on top of one that already had them.
 *
 * `provider` is whatever the file says, so a foreign name a restore once wrote can travel
 * back out. What this build itself puts in the table is `CREDENTIAL_PROVIDERS`, today
 * moralis, coingecko and openfigi.
 *
 * The values are plaintext here. That is the point and not an oversight: they are inside
 * a payload that is encrypted before it leaves the process, and a ciphertext copied
 * across from the database would only be readable by the instance that wrote it, which
 * is the trap this whole design exists to avoid.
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

type ExportedAccount = DataExport['accounts'][number];

/**
 * What the restore reads.
 *
 * Three shapes are one of these, and `READABLE_VERSIONS` below is the authority on
 * which: a version 4 file, which is what the export writes today, and the version 1,
 * version 2 and version 3 files still sitting in readers' backup folders. An older file
 * is this shape minus the keys added since, which is why everything past the version is
 * optional here: a version 1 file carries neither `investorProfile` nor `preferences`, a
 * version 2 one neither `categoryRules` nor `courseProgress`, and a version 3 one no
 * `assets` list, because in that shape an asset travels only inside the lines that hold it.
 *
 * That optionality only covers the gaps that sit at this level, and most of what
 * version 3 added does not: the TER of an asset, `feesTotal` on a holding, `fee`, `tax`
 * and `dedupHash` on an operation are all missing keys inside `accounts` rather than
 * next to it. Which is the same point as the last sentence, one level down. Nothing
 * validates a file beyond its version, so this type says what may be in it, never what
 * is.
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
type ImportEncryption = 'none' | 'passphrase';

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

/** Drops the keys a file does not carry, so restoring a version 1 file never blanks a column. */
function present<T extends object>(o: T): { [K in keyof T]: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };
}

/**
 * A Json column, told apart three ways: absent means leave it alone (a version 1 file
 * knows nothing about it), null means the export saw nothing there and the column is
 * cleared, anything else is written.
 */
function jsonColumn(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull | undefined {
  if (v === undefined) return undefined;
  if (v === null) return Prisma.DbNull;
  return v as Prisma.InputJsonValue;
}

/**
 * A stored instant, written as short as it can be written without losing anything.
 *
 * The columns below are days in the product: an operation happens on the 3rd, a balance
 * is the balance of the 3rd. So the file says `2024-03-03`, which is what makes it
 * readable and hand-editable, and `new Date` reads it back to the same instant.
 *
 * But nothing in the schema forces those columns to midnight, and a real database has
 * rows that are not: lots carrying noon, written there by an importer. Cutting such an
 * instant to ten characters moves the lot back twelve hours on every restore, without a
 * word. So the day form is used only when the instant is
 * exactly midnight UTC, and anything else is written whole.
 */
function dayOrInstant(d: Date): string {
  const iso = d.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

/** A date column, told apart the same three ways as a Json one. */
function dateColumn(v: string | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return new Date(v);
}

/**
 * The version of the file, or a refusal. A file this build cannot read is turned away
 * whole: reading the keys it happens to recognise and ignoring the rest is exactly the
 * half-read this endpoint is being fixed not to do.
 */
function readVersion(file: ImportableExport): number {
  if (!file || typeof file !== 'object' || file.schemaVersion === undefined) {
    throw new BadRequestException(msg('restore.notAFile'));
  }
  const version = file.schemaVersion;
  if (typeof version !== 'number' || !READABLE_VERSIONS.includes(version)) {
    throw new BadRequestException(msgWith('restore.unknownVersion', JSON.stringify(version)));
  }
  return version;
}

/**
 * Every place a Decimal column can be reached from a file: the path to the objects that
 * carry it, then the keys on them.
 *
 * This route takes no DTO. `ImportBody` is an interface, so the global pipe has no
 * decorator metadata to run and nothing here is validated beyond the version: the
 * `string` in the type above says what an export writes, never what a hand-edited file
 * holds. Every other route that takes an amount refuses a JSON number outright
 * (common/decimal-input.ts); without this list, the one door left open would
 * be the widest of them, since a restore writes to fourteen Decimal columns at once.
 *
 * Held to the schema by `data-io.service.test.ts`, which reads schema.prisma and fails
 * on a Decimal column that is exported and missing here.
 */
const DECIMAL_PATHS: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
  [['goals'], ['targetAmount', 'monthlyExpenses', 'contributionAmount']],
  [
    ['accounts'],
    [
      'costBasis',
      'contributionsEur',
      'platformFeeAnnual',
      'platformFeePerOperation',
      'taxSocialPct',
      'taxIncomePct',
      'taxMaturedIncomePct',
      'loanOriginalPrincipal',
      'loanRatePct',
    ],
  ],
  [
    ['accounts', 'holdings'],
    ['quantity', 'costBasis', 'feesTotal'],
  ],
  [['accounts', 'holdings', 'asset'], ['ter']],
  [['accounts', 'manualBalances'], ['balance']],
  [
    ['accounts', 'transactions'],
    ['amount', 'fee', 'tax'],
  ],
  [
    ['accounts', 'trades'],
    ['quantity', 'unitPrice', 'amount', 'fee'],
  ],
  [['accounts', 'trades', 'asset'], ['ter']],
  [['snapshots'], ['gross', 'liabilities', 'net']],
  [['assets'], ['ter']],
  [['prices', 'asset'], ['ter']],
  [['prices', 'points'], ['price']],
];

/** The objects a path reaches, arrays walked through rather than descended into. */
function reach(node: unknown, path: readonly string[]): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap((one) => reach(one, path));
  if (node === null || typeof node !== 'object') return [];
  const [head, ...rest] = path;
  if (head === undefined) return [node as Record<string, unknown>];
  return reach((node as Record<string, unknown>)[head], rest);
}

/**
 * Refuse the whole file over one amount written as a JSON number.
 *
 * Whole, and not "that row skipped with a note": a number in the file is a figure that
 * has already been through a double, so what would be restored is not what was exported,
 * and a report saying one operation was dropped would let the other nine hundred land
 * rounded. The field is named because a hand-edited file is the only way to get here and
 * the writer needs to know where to put the quotes back.
 */
function refuseJsonNumbers(file: ImportableExport): void {
  for (const [path, keys] of DECIMAL_PATHS) {
    for (const node of reach(file, path)) {
      for (const key of keys) {
        if (typeof node[key] === 'number') {
          throw new BadRequestException(
            msgWith('restore.amountAsNumber', [...path, key].join('.')),
          );
        }
      }
    }
  }
}

/**
 * Normalised amount, for the fingerprints below. Through Decimal, never Number: a
 * quantity written `6.00000000` by the export and read back `6` from the column is the
 * same lot, and a float would be neither reliably.
 */
function amountKey(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  return new Decimal(v).toString();
}

/**
 * Natural key of a buy/sell lot. Trade carries no unique index (two identical lots on
 * one day are a real thing a broker does), so a restore cannot lean on the database to
 * stay idempotent: it counts how many rows of each fingerprint the file names, counts
 * how many the account already holds, and writes the difference.
 */
function tradeKey(t: {
  date: string;
  side: string;
  quantity: string;
  unitPrice: string;
  amount: string;
  fee: string | null;
  currency: string;
  isin: string | null;
  securityName: string | null;
}): string {
  return compositeKey(
    t.date.slice(0, 10),
    t.side,
    amountKey(t.quantity),
    amountKey(t.unitPrice),
    amountKey(t.amount),
    amountKey(t.fee),
    t.currency,
    t.isin ?? '',
    // A security is named by the reader, so it can hold whatever a separator would be.
    t.securityName ?? '',
  );
}

/** Counts each value of an iterable, for the count-based matching the trades need. */
function tally(keys: Iterable<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  return counts;
}

/** An Asset row as the export reads it: the natural key, its TER, and the id it is grouped by. */
interface AssetRow {
  id: string;
  kind: string;
  isin: string | null;
  ticker: string | null;
  coingeckoId: string | null;
  name: string;
  currency: string;
  ter?: { toString(): string } | null;
}

function assetKey(a: Omit<AssetRow, 'id'>): ExportedAsset {
  return {
    kind: a.kind,
    isin: a.isin,
    ticker: a.ticker,
    coingeckoId: a.coingeckoId,
    name: a.name,
    currency: a.currency,
    ter: a.ter ? a.ter.toString() : null,
  };
}

@Injectable()
export class DataIoService {
  private readonly logger = new Logger(DataIoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: SecretCryptoService,
    private readonly backupCrypto: BackupCryptoService,
  ) {}

  /**
   * Export a reader's data, optionally sealed under a passphrase.
   *
   * Without one the answer is the same file it has always been: readable, hand-editable,
   * and carrying no secret. With one it carries the secrets too and the whole thing is
   * sealed. Both properties are kept; neither is traded for the other.
   */
  async exportFile(
    userId: string,
    scope: ExportScope,
    passphrase?: string,
  ): Promise<DataExport | EncryptedBackup> {
    if (!passphrase) return this.export(userId, scope);
    const payload = await this.export(userId, scope, { withSecrets: true });
    return this.backupCrypto.seal(payload, passphrase);
  }

  async export(
    userId: string,
    scope: ExportScope,
    opts?: { withSecrets?: boolean },
  ): Promise<DataExport> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { investorProfile: true, preferences: true },
    });

    // Ordered by a natural key rather than left to the table's physical order, here and
    // on the rules below: a reader comparing the file taken before a restore with the
    // one taken after should be reading a diff of what changed, not of what moved.
    const categories = await this.prisma.category.findMany({
      where: { userId },
      orderBy: [{ name: 'asc' }, { parentId: 'asc' }],
    });
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const [categoryRules, courseProgress] = await Promise.all([
      this.prisma.categoryRule.findMany({
        where: { userId },
        orderBy: [{ priority: 'desc' }, { pattern: 'asc' }],
      }),
      this.prisma.courseProgress.findUnique({ where: { userId } }),
    ]);

    // Every asset the reader owns, read on its own rather than gathered from the
    // holdings and trades that happen to point at one: an asset nothing points at is
    // still an asset the reader typed a name and a TER into.
    const userAssets = await this.prisma.asset.findMany({
      where: { userId },
      orderBy: [{ kind: 'asc' }, { isin: 'asc' }, { coingeckoId: 'asc' }, { ticker: 'asc' }],
    });

    const accounts = await this.prisma.account.findMany({
      where: { userId },
      include: {
        holdings: { include: { asset: true } },
        manualBalances: { orderBy: { date: 'asc' } },
        transactions: { orderBy: { date: 'asc' } },
        deletedTransactions: { orderBy: { deletedAt: 'asc' } },
        trades: { include: { asset: true }, orderBy: { date: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
    // The loan-to-property link is stored as an id; an export names accounts, so resolve it.
    const accName = new Map(accounts.map((a) => [a.id, a.name]));

    const goals = await this.prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });

    const base: DataExport = {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope,
      investorProfile: user?.investorProfile ?? null,
      preferences: user?.preferences ?? null,
      courseProgress: courseProgress
        ? { read: courseProgress.read, quiz: courseProgress.quiz }
        : null,
      categories: categories.map((c) => ({
        name: c.name,
        parentName: c.parentId ? (catName.get(c.parentId) ?? null) : null,
        seedKey: c.seedKey,
      })),
      // A rule names its category the way a transaction does, by name alone, which is
      // the export's shape rather than a shortcut taken here.
      categoryRules: categoryRules
        .filter((r) => catName.has(r.categoryId))
        .map((r) => ({
          pattern: r.pattern,
          categoryName: catName.get(r.categoryId)!,
          priority: r.priority,
        })),
      goals: goals.map((g) => ({
        kind: g.kind,
        name: g.name,
        icon: g.icon,
        targetAmount: g.targetAmount.toString(),
        monthlyExpenses: g.monthlyExpenses ? g.monthlyExpenses.toString() : null,
        monthsCovered: g.monthsCovered,
        horizonMonths: g.horizonMonths,
        contributionAmount: g.contributionAmount ? g.contributionAmount.toString() : null,
        contributionFrequency: g.contributionFrequency,
        accountNames: g.accountIds.map((id) => accName.get(id)).filter((n) => n !== undefined),
      })),
      assets: userAssets.map((a) => assetKey(a)),
      accounts: accounts.map((a) => ({
        name: a.name,
        type: a.type,
        institution: a.institution,
        currency: a.currency,
        iban: a.iban,
        bic: a.bic,
        syncMode: a.syncMode,
        connectorMeta: a.connectorMeta,
        archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
        openedAt: a.openedAt ? dayOrInstant(a.openedAt) : null,
        costBasis: a.costBasis ? a.costBasis.toString() : null,
        contributionsEur: a.contributionsEur ? a.contributionsEur.toString() : null,
        contributionsStatedAt: a.contributionsStatedAt
          ? a.contributionsStatedAt.toISOString()
          : null,
        platformFeeAnnual: a.platformFeeAnnual ? a.platformFeeAnnual.toString() : null,
        platformFeePerOperation: a.platformFeePerOperation
          ? a.platformFeePerOperation.toString()
          : null,
        // Null and not zero when the reader corrected nothing: the columns are nullable
        // precisely so that "the ordinary case" and "a rate of zero" stay two answers, and
        // a reader whose allowance covers their gains may well have stated the second.
        taxSocialPct: a.taxSocialPct ? a.taxSocialPct.toString() : null,
        taxIncomePct: a.taxIncomePct ? a.taxIncomePct.toString() : null,
        taxMaturedIncomePct: a.taxMaturedIncomePct ? a.taxMaturedIncomePct.toString() : null,
        loanOriginalPrincipal: a.loanOriginalPrincipal ? a.loanOriginalPrincipal.toString() : null,
        loanRatePct: a.loanRatePct ? a.loanRatePct.toString() : null,
        loanTermMonths: a.loanTermMonths,
        linkedAccountName: a.linkedAccountId ? (accName.get(a.linkedAccountId) ?? null) : null,
        realEstateKind: a.realEstateKind,
        areaSqm: a.areaSqm,
        address: a.address,
        builtYear: a.builtYear,
        details: a.details,
        holdings: a.holdings.map((h) => ({
          asset: assetKey(h.asset),
          quantity: h.quantity.toString(),
          costBasis: h.costBasis ? h.costBasis.toString() : null,
          feesTotal: h.feesTotal ? h.feesTotal.toString() : null,
          worthlessAt: h.worthlessAt ? h.worthlessAt.toISOString() : null,
          entryDate: h.entryDate ? h.entryDate.toISOString() : null,
        })),
        manualBalances: a.manualBalances.map((b) => ({
          date: dayOrInstant(b.date),
          balance: b.balance.toString(),
          currency: b.currency,
          changeKind: b.changeKind,
        })),
        transactions: a.transactions.map((t) => ({
          date: dayOrInstant(t.date),
          amount: t.amount.toString(),
          currency: t.currency,
          label: t.label,
          type: t.type,
          fee: t.fee ? t.fee.toString() : null,
          tax: t.tax ? t.tax.toString() : null,
          categoryName: t.categoryId ? (catName.get(t.categoryId) ?? null) : null,
          note: t.note,
          source: t.source,
          dedupHash: t.dedupHash,
        })),
        deletedTransactions: a.deletedTransactions.map((d) => ({
          dedupHash: d.dedupHash,
          deletedAt: d.deletedAt.toISOString(),
        })),
        trades: a.trades.map((t) => ({
          asset: t.asset ? assetKey(t.asset) : null,
          isin: t.isin,
          securityName: t.securityName,
          date: dayOrInstant(t.date),
          side: t.side,
          quantity: t.quantity.toString(),
          unitPrice: t.unitPrice.toString(),
          amount: t.amount.toString(),
          fee: t.fee ? t.fee.toString() : null,
          currency: t.currency,
          source: t.source,
        })),
      })),
    };

    // The secrets belong to both scopes: what `personal` means is "everything that is
    // lost forever", and a provider key nobody wrote down is exactly that.
    if (opts?.withSecrets) base.secrets = await this.exportSecrets(userId);

    if (scope === 'personal') return base;

    // Everything below is recomputable, which is exactly why it is `full` only.
    const [snapshots, achievements] = await Promise.all([
      this.prisma.netWorthSnapshot.findMany({ where: { userId }, orderBy: { date: 'asc' } }),
      this.prisma.userAchievement.findMany({ where: { userId }, orderBy: { unlockedAt: 'asc' } }),
    ]);

    return {
      ...base,
      snapshots: snapshots.map((s) => ({
        date: dayOrInstant(s.date),
        gross: s.gross.toString(),
        liabilities: s.liabilities.toString(),
        net: s.net.toString(),
        breakdown: s.breakdown,
      })),
      prices: await this.exportPrices(userAssets),
      achievements: achievements.map((a) => ({
        key: a.key,
        unlockedAt: a.unlockedAt.toISOString(),
        seenAt: a.seenAt ? a.seenAt.toISOString() : null,
      })),
    };
  }

  /**
   * The reader's stored secrets, decrypted for the sealed payload.
   *
   * Decrypted here and not copied across as ciphertext, because a ciphertext is only
   * worth what `SECRET_ENCRYPTION_KEY` is worth, and that key lives outside the file.
   * A row this instance can no longer open is counted rather than skipped in silence:
   * the count travels in the file and the restore says it out loud.
   */
  private async exportSecrets(userId: string): Promise<ExportedSecrets> {
    const rows = await this.prisma.credential.findMany({
      where: { userId },
      orderBy: { provider: 'asc' },
    });
    const credentials: ExportedSecrets['credentials'] = [];
    let unreadable = 0;
    for (const row of rows) {
      try {
        credentials.push({
          provider: row.provider,
          label: row.label,
          secret: this.secrets.decrypt({
            ciphertext: row.ciphertext,
            iv: row.iv,
            authTag: row.authTag,
          }),
          meta: row.meta,
        });
      } catch {
        unreadable++;
        this.logger.warn(
          `Credential ${row.id} (${row.provider}) did not decrypt: SECRET_ENCRYPTION_KEY has ` +
            'changed since it was written, so the export cannot carry it.',
        );
      }
    }
    return { credentials, unreadable };
  }

  /**
   * Price series for this user's assets. PriceHistory carries no `userId`, so a plain
   * findMany would hand out every other reader's asset list along with a payload nobody
   * wants to download; the ids come from the asset list of the file instead.
   *
   * Gathering that list from the holdings and the trades instead drops an untouched
   * fund's whole price series along with the fund itself.
   */
  private async exportPrices(userAssets: AssetRow[]): Promise<NonNullable<DataExport['prices']>> {
    const assets = new Map<string, ExportedAsset>(
      userAssets.map((a) => [a.id, assetKey(a)] as const),
    );
    if (assets.size === 0) return [];

    const rows = await this.prisma.priceHistory.findMany({
      where: { assetId: { in: [...assets.keys()] } },
      orderBy: [{ assetId: 'asc' }, { date: 'asc' }],
    });

    const byAsset = new Map<string, NonNullable<DataExport['prices']>[number]>();
    for (const r of rows) {
      const asset = assets.get(r.assetId);
      if (!asset) continue;
      let group = byAsset.get(r.assetId);
      if (!group) {
        group = { asset, points: [] };
        byAsset.set(r.assetId, group);
      }
      group.points.push({
        date: dayOrInstant(r.date),
        price: r.price.toString(),
        currency: r.currency,
      });
    }
    // Sorted by what names the asset, not by the id it happens to have been given: the
    // ids are new after a restore, and the file would otherwise come back reshuffled.
    return [...byAsset.values()].sort((a, b) =>
      `${a.asset.kind}|${a.asset.isin}|${a.asset.coingeckoId}|${a.asset.ticker}|${a.asset.name}`.localeCompare(
        `${b.asset.kind}|${b.asset.isin}|${b.asset.coingeckoId}|${b.asset.ticker}|${b.asset.name}`,
      ),
    );
  }

  /**
   * Merge an export back into the user's data.
   *
   * Two rules the whole method is built around.
   *
   * Nothing is dropped in silence. Every table the export writes is either restored
   * here or named in the report's `skipped` list with the reason it was not, so a
   * restore that came back short says so in its answer. The version is read first and
   * an unknown one is refused whole rather than half-read.
   *
   * Restoring twice changes nothing. Every table is matched on a natural key before it
   * is written: the unique indexes for balances, snapshots, achievements, prices and
   * transactions, and, for the trades, which carry no unique index at all, a count of
   * how many rows of each fingerprint the account already holds.
   *
   * The three derived tables (snapshots, price history, achievements) are restored
   * rather than skipped. They are said to recompute, and only partly do: a daily point
   * dated two years ago depends on balances and prices as they were then, an unlock
   * date is not re-derivable from criteria that merely re-evaluate to true, and a
   * refetch of a price series depends on a provider still serving it. They are
   * idempotent, cheap and absent from a `personal` file anyway.
   */
  async import(userId: string, body: ImportBody): Promise<ImportReport> {
    // The two shapes, told apart before anything is read. A sealed file is opened
    // first and everything below it is the ordinary restore: the encryption is a
    // wrapper around the same file, never a second format.
    let file: ImportableExport;
    let encryption: ImportEncryption;
    if (isEncryptedBackup(body)) {
      file = (await this.backupCrypto.open(
        body,
        typeof body.passphrase === 'string' ? body.passphrase : undefined,
      )) as ImportableExport;
      encryption = 'passphrase';
    } else {
      file = body;
      encryption = 'none';
    }

    const schemaVersion = readVersion(file);
    // Before a single row is written: an amount that arrived as a JSON number has
    // already lost what a double loses, and no column can put it back.
    refuseJsonNumbers(file);
    const report: ImportReport = {
      schemaVersion,
      scope: typeof file.scope === 'string' ? file.scope : 'unknown',
      encryption,
      restored: {
        profile: 0,
        preferences: 0,
        courseProgress: 0,
        categories: 0,
        categoryRules: 0,
        goals: 0,
        accounts: 0,
        holdings: 0,
        balances: 0,
        transactions: 0,
        trades: 0,
        tombstones: 0,
        snapshots: 0,
        prices: 0,
        achievements: 0,
        credentials: 0,
      },
      skipped: [],
    };
    const note = (what: string, count: number, reason: string) => {
      report.skipped.push({ what, count, reason });
    };

    if (schemaVersion === 1) note('file', 0, msg('restore.legacyFile'));
    if (schemaVersion === 2) note('file', 0, msg('restore.v2File'));
    if (schemaVersion === 3) note('file', 0, msg('restore.v3File'));
    // Said on every restore, because it is true of every export: one table a reader can
    // own is not in the file. POST /api-keys writes a row, the browser lists it, and
    // since the column keeps a SHA-256 and a prefix rather than the token, no restore
    // could put back a key anyone still holds even if the export carried it, so a client
    // that used one needs a new one. Nothing else belongs in this line: a table that no
    // longer exists sends a reader looking for something they never had.
    note('apiKeys', 0, msg('restore.neverCarried'));
    // And the second factor, for the same reason and with the same silence to break: the
    // secret is encrypted at rest under SECRET_ENCRYPTION_KEY and no export decrypts it,
    // not even a sealed one, which only ever opens the provider keys. So a reader who had
    // two-factor authentication comes out of a restore without it, and hears that here
    // rather than the next time they are asked for a code that no longer exists.
    note('secondFactor', 0, msg('restore.secondFactor'));
    // And the third one, which is now a property of the file rather than of the format:
    // a plain file carries no secret, and the reader hears why here rather than when a
    // connector goes quiet a week later.
    if (encryption === 'none') note('credentials', 0, msg('restore.plainFileNoSecrets'));

    await this.restoreSecrets(userId, file, report, note);
    await this.restoreUser(userId, file, report, note);
    // Before the accounts, so an asset the file carries exists whether or not a holding
    // or a trade reaches it. A version 3 file has no such list and nothing happens here.
    for (const a of file.assets ?? []) {
      if (!a?.kind || !a.name) continue;
      await this.resolveAsset(userId, a);
    }
    const catByName = await this.restoreCategories(userId, file, report, note);
    await this.restoreCategoryRules(userId, file, catByName, report, note);
    const restoredAccounts = await this.restoreAccounts(userId, file, report, note);
    // After the accounts, since a goal names the accounts that fund it and they have to
    // exist before they can be pointed at.
    await this.restoreGoals(userId, file, restoredAccounts.idByName, report, note);

    // Aggregated across accounts: one line per reason beats one line per account.
    let buried = 0;
    let repeated = 0;
    // By the line of the file and not by the name on it: two accounts may share a name,
    // and their balances and operations belong to one each.
    for (const [i, acc] of (file.accounts ?? []).entries()) {
      const accountId = restoredAccounts.ids[i];
      if (!accountId) continue;
      await this.restoreHoldings(userId, accountId, acc, report);
      await this.restoreBalances(accountId, acc, report);
      // Before the transactions, so a gravestone the file carries buries a line the
      // same file carries. A restore must not resurrect what the user deleted.
      const graves = await this.restoreTombstones(accountId, acc, report);
      const dropped = await this.restoreTransactions(accountId, acc, catByName, graves, report);
      buried += dropped.buried;
      repeated += dropped.repeated;
      await this.restoreTrades(userId, accountId, acc, report);
    }
    if (buried) note('transactions', buried, msg('restore.buriedTransaction'));
    if (repeated) note('transactions', repeated, msg('restore.repeatedFingerprint'));

    await this.restoreDerived(userId, file, report, note);
    return report;
  }

  /**
   * The provider API keys a sealed file carries, and only those: a wallet address rides
   * in `accounts.connectorMeta`, in the clear, in every file.
   *
   * They come out of the file in the clear and go back into their columns encrypted with
   * *this* instance's `SECRET_ENCRYPTION_KEY`, which is what makes a backup restorable on
   * a machine that never saw the old key. That round trip is the whole reason the file
   * carries plaintext rather than the ciphertext it was stored as.
   *
   * Idempotent on (user, provider), like everything else here: a second restore of the
   * same file overwrites the same row and reports nothing new.
   *
   * The provider is written as the file names it, including a provider this build no
   * longer offers. A restore is not the place to decide a reader's stored key is no
   * longer interesting; dropping it would lose the only copy that existed.
   */
  private async restoreSecrets(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const secrets = file.secrets;
    if (!secrets || typeof secrets !== 'object') return;
    if (typeof secrets.unreadable === 'number' && secrets.unreadable > 0) {
      note('credentials', secrets.unreadable, msg('restore.secretUnreadableAtExport'));
    }

    let nameless = 0;
    for (const c of secrets.credentials ?? []) {
      if (!c || typeof c.provider !== 'string' || typeof c.secret !== 'string' || !c.secret) {
        nameless++;
        continue;
      }
      const enc = this.secrets.encrypt(c.secret);
      const columns = {
        ciphertext: enc.ciphertext,
        iv: enc.iv,
        authTag: enc.authTag,
        label: c.label ?? null,
        meta: jsonColumn(c.meta) ?? Prisma.DbNull,
      };
      const existing = await this.prisma.credential.findFirst({
        where: { userId, provider: c.provider },
      });
      if (existing) {
        await this.prisma.credential.update({ where: { id: existing.id }, data: columns });
      } else {
        await this.prisma.credential.create({
          data: { userId, provider: c.provider, ...columns },
        });
        // Counted as written only when the row was not already there, so a second
        // restore of the same file reports nothing new, like every other table here.
        report.restored.credentials++;
      }
    }
    if (nameless) note('credentials', nameless, msg('restore.namelessSecret'));
  }

  /**
   * The questionnaire and the display preferences: two Json columns on User, each
   * unrecoverable by definition, and each replaced whole rather than merged. A restore
   * puts back what the file says, and a half-merged palette is not what the file says.
   */
  private async restoreUser(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const investorProfile = jsonColumn(file.investorProfile);
    const preferences = jsonColumn(file.preferences);
    const data = present({ investorProfile, preferences });
    if (Object.keys(data).length) await this.prisma.user.update({ where: { id: userId }, data });

    if (file.investorProfile) report.restored.profile = 1;
    else if (file.schemaVersion !== 1) note('investorProfile', 0, msg('restore.noProfile'));
    if (file.preferences) report.restored.preferences = 1;
    else if (file.schemaVersion !== 1) note('preferences', 0, msg('restore.noPreferences'));

    // The course place, replaced whole for the same reason as the two above: a merged
    // reading position is nobody's reading position.
    const course = file.courseProgress;
    if (course && typeof course === 'object') {
      const row = {
        read: (course.read ?? {}) as Prisma.InputJsonValue,
        quiz: (course.quiz ?? {}) as Prisma.InputJsonValue,
      };
      await this.prisma.courseProgress.upsert({
        where: { userId },
        create: { userId, ...row },
        update: row,
      });
      report.restored.courseProgress = 1;
    }
  }

  /**
   * The reader's own categorization rules. They point at a category by name, like a
   * transaction does, and a rule whose category is in neither the file nor the database
   * is named rather than written against nothing.
   *
   * Idempotent on (pattern, category): the table has no unique index, so a second
   * restore is stopped by this lookup and not by the database.
   */
  private async restoreCategoryRules(
    userId: string,
    file: ImportableExport,
    catByName: Map<string, string>,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const wanted = file.categoryRules ?? [];
    if (!wanted.length) return;
    const held = new Set(
      (await this.prisma.categoryRule.findMany({ where: { userId } })).map(
        (r) => `${r.categoryId}|${r.pattern}`,
      ),
    );
    let orphans = 0;
    for (const r of wanted) {
      const categoryId = catByName.get(r.categoryName);
      if (!categoryId) {
        orphans++;
        continue;
      }
      const k = `${categoryId}|${r.pattern}`;
      if (held.has(k)) continue;
      await this.prisma.categoryRule.create({
        data: { userId, pattern: r.pattern, categoryId, priority: r.priority },
      });
      held.add(k);
      report.restored.categoryRules++;
    }
    if (orphans) note('categoryRules', orphans, msg('restore.ruleWithoutCategory'));
  }

  /**
   * Goals, the safety cushion included, with the accounts that fund them resolved by
   * name the way the loan-to-property link is.
   *
   * Idempotent on (kind, name) rather than on a fingerprint of every column: a second
   * restore of the same file finds the goal already there and leaves it alone, and a
   * reader who has since raised their target keeps the figure they raised it to. The
   * cushion has one name of its own so the pair is unique for it too.
   *
   * A named account that is in neither the file nor the database is dropped from the
   * list and counted: putting the goal back one account short is worth more than
   * refusing it, and a stored id pointing at nothing would be worse than either.
   */
  private async restoreGoals(
    userId: string,
    file: ImportableExport,
    accountIdByName: Map<string, string>,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const wanted = file.goals ?? [];
    if (!wanted.length) return;
    const held = new Set(
      (await this.prisma.goal.findMany({ where: { userId } })).map((g) => `${g.kind}|${g.name}`),
    );
    // An account funds at most one goal, and the file is not trusted to have kept that:
    // an edited export could name the same account under two goals, and the first goal
    // to claim it here is the one that keeps it.
    const claimed = new Set<string>();
    let orphans = 0;
    for (const g of wanted) {
      if (!g.name || !g.kind) continue;
      const k = `${g.kind}|${g.name}`;
      if (held.has(k)) continue;
      const accountIds: string[] = [];
      for (const name of g.accountNames ?? []) {
        const id = accountIdByName.get(name);
        if (!id) {
          orphans++;
          continue;
        }
        if (claimed.has(id)) continue;
        claimed.add(id);
        accountIds.push(id);
      }
      await this.prisma.goal.create({
        data: {
          userId,
          kind: g.kind,
          name: g.name,
          icon: g.icon ?? null,
          targetAmount: g.targetAmount,
          monthlyExpenses: g.monthlyExpenses ?? null,
          monthsCovered: g.monthsCovered ?? null,
          horizonMonths: g.horizonMonths ?? null,
          contributionAmount: g.contributionAmount ?? null,
          contributionFrequency: g.contributionFrequency ?? null,
          accountIds,
        },
      });
      held.add(k);
      report.restored.goals++;
    }
    if (orphans) note('goals', orphans, msg('restore.goalWithoutAccount'));
  }

  /**
   * Categories, roots before children so a child can point at a parent this same
   * restore just created. Flattening the tree here brings every category back at the root
   * and drops `parentName`, which the export has always written, without a word.
   *
   * Returns the name-to-id map the transactions resolve their category through. That
   * lookup is by name alone because a transaction names its category by name alone,
   * which is a limit of the export's shape, not of this restore: where two categories
   * share a name the first one wins.
   */
  private async restoreCategories(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<Map<string, string>> {
    const rows = await this.prisma.category.findMany({ where: { userId } });
    const nameById = new Map(rows.map((c) => [c.id, c.name]));
    const key = (parentName: string | null, name: string) => compositeKey(parentName ?? '', name);

    const idByKey = new Map<string, string>();
    const idByName = new Map<string, string>();
    const rootIdByName = new Map<string, string>();
    const keysTaken = new Set(rows.map((c) => c.seedKey).filter((k): k is string => k !== null));
    const seedKeyById = new Map(rows.map((c) => [c.id, c.seedKey]));
    for (const c of rows) {
      const parentName = c.parentId ? (nameById.get(c.parentId) ?? null) : null;
      idByKey.set(key(parentName, c.name), c.id);
      if (!idByName.has(c.name)) idByName.set(c.name, c.id);
      if (!c.parentId && !rootIdByName.has(c.name)) rootIdByName.set(c.name, c.id);
    }

    const wanted = file.categories ?? [];
    const ordered = [...wanted.filter((c) => !c.parentName), ...wanted.filter((c) => c.parentName)];
    let orphans = 0;
    for (const c of ordered) {
      const parentId = c.parentName ? (rootIdByName.get(c.parentName) ?? null) : null;
      if (c.parentName && !parentId) orphans++;
      const k = key(parentId ? c.parentName : null, c.name);
      if (idByKey.has(k)) continue;
      // The key the file carries, when the tree carries it too.
      //
      // Checked, where the rest of this file is taken as it comes, because a key is not
      // like the rest of it: a wrong name or a wrong amount is on screen and the reader
      // can repair it, while a key is the product's own identity for a row, no screen
      // shows one, and nothing ever re-judges a row that has one — `adoptSeedKeys` only
      // writes onto a row whose key is null. A key this build never handed out, from a
      // file edited by hand or from a backup older than a taxonomy migration, would sit
      // there for good and hold the row out of every lookup, while the real key stayed
      // unclaimed and the catch-up built a second `Logement` beside the reader's: the
      // duplicate this column exists to remove, reintroduced by a restore.
      //
      // Nothing is refused. An unknown key falls back to null, which is exactly how a
      // backup taken before the key travelled is restored, and `adoptSeedKeys` below
      // gives the row the right key back off its name or its shape.
      //
      // Same fallback where the account already holds a row with that key:
      // `@@unique([userId, seedKey])` binds one key to one row, and two backups merged
      // into one account will name the same one. There the row arrives without a key
      // rather than the restore answering a 500 over it.
      //
      // And the same question again about the level, because a key names a place in the
      // tree and not just a row: `mouvements-internes/cheque` on a root, or under a
      // parent that is not `Mouvements internes`, is a key nothing downstream can read
      // the way it reads every other one. The second is reachable without editing a file
      // by hand — merging two backups leaves `Logement` keyless because the key is taken
      // while its `Énergie` still asks for `logement/energie`. So a composed key is only
      // taken when the parent this row resolved to carries its first segment, and a
      // family key only on a root.
      const fromFile = typeof c.seedKey === 'string' && SEED_KEYS.has(c.seedKey) ? c.seedKey : null;
      const family = fromFile?.split('/')[0];
      const levelFits =
        fromFile === family
          ? parentId === null
          : parentId !== null && seedKeyById.get(parentId) === family;
      const seedKey = fromFile && levelFits && !keysTaken.has(fromFile) ? fromFile : null;
      if (seedKey) keysTaken.add(seedKey);
      const created = await this.prisma.category.create({
        data: { userId, name: c.name, parentId, seedKey },
      });
      seedKeyById.set(created.id, created.seedKey);
      idByKey.set(k, created.id);
      if (!idByName.has(c.name)) idByName.set(c.name, created.id);
      if (!parentId && !rootIdByName.has(c.name)) rootIdByName.set(c.name, created.id);
      report.restored.categories++;
    }
    if (orphans) note('categories', orphans, msg('restore.orphanParent'));
    // A file written before the key travelled names categories and nothing else, so what
    // this restore wrote from one is a tree of names. This is where those get their keys,
    // by the one rule that establishes a key anywhere.
    await adoptSeedKeys(this.prisma.category, userId);
    return idByName;
  }

  /**
   * Accounts, in two passes: every account first, then the loan-to-property links,
   * which name an account that may only exist once the first pass is through.
   *
   * An account already in the database has its columns refreshed from the file rather
   * than left as they are: the file is the restore's truth, and leaving a stale opening
   * date or a stale DPE behind would be the same silent drop under another name. Only
   * the keys the file actually carries are written, so a version 1 file, which knows
   * nothing of those columns, blanks none of them.
   *
   * **Each row of the database is taken by at most one line of the file.** Nothing
   * anywhere makes an account's name unique, and two of the same product at two banks is
   * an ordinary thing to own: two `Livret A` and two `PEL` on one file. Matching each
   * file line against the whole table by name and type hands all of them the same row, so
   * the second `Livret A` merges into the first and its balances land on the wrong
   * account, while `restored.accounts` counts a success and `skipped` stays empty. A row
   * already taken is passed over here, so the second line
   * either finds the second row or creates it, and a second restore of the same file
   * pairs them the same way round: the candidates come back in a fixed order, and the
   * institution decides between them when the file names one.
   *
   * What that still cannot fix is the reference: a goal, or a loan, names an account by
   * its name alone, and two accounts of the same name make that name ambiguous. It lands
   * on the first, and the reader is told rather than left to find out.
   */
  private async restoreAccounts(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<{ idByName: Map<string, string>; ids: Array<string | undefined> }> {
    const idByName = new Map<string, string>();
    /** One id per line of the file, in the file's own order. Undefined where it was refused. */
    const ids: Array<string | undefined> = [];
    /** Rows already handed to a line of this file, which no later line may take again. */
    const claimed = new Set<string>();
    const wanted = file.accounts ?? [];
    const nameless = wanted.filter((a) => !a.name || !a.type).length;
    if (nameless) note('accounts', nameless, msg('restore.namelessAccount'));
    const seenNames = new Set<string>();
    let sharedNames = 0;
    for (const acc of wanted) {
      if (!acc.name) continue;
      if (seenNames.has(acc.name)) sharedNames++;
      seenNames.add(acc.name);
    }
    if (sharedNames) note('accounts', sharedNames, msg('restore.sharedAccountName'));

    for (const acc of wanted) {
      if (!acc.name || !acc.type) {
        ids.push(undefined);
        continue;
      }
      const columns = present({
        institution: acc.institution,
        currency: acc.currency,
        iban: acc.iban,
        bic: acc.bic,
        syncMode: acc.syncMode,
        connectorMeta: jsonColumn(acc.connectorMeta),
        archivedAt: dateColumn(acc.archivedAt),
        openedAt: dateColumn(acc.openedAt),
        costBasis: acc.costBasis,
        contributionsEur: acc.contributionsEur,
        contributionsStatedAt: dateColumn(acc.contributionsStatedAt),
        platformFeeAnnual: acc.platformFeeAnnual,
        platformFeePerOperation: acc.platformFeePerOperation,
        taxSocialPct: acc.taxSocialPct,
        taxIncomePct: acc.taxIncomePct,
        taxMaturedIncomePct: acc.taxMaturedIncomePct,
        loanOriginalPrincipal: acc.loanOriginalPrincipal,
        loanRatePct: acc.loanRatePct,
        loanTermMonths: acc.loanTermMonths,
        realEstateKind: acc.realEstateKind,
        areaSqm: acc.areaSqm,
        address: acc.address,
        builtYear: acc.builtYear,
        details: jsonColumn(acc.details),
      });

      // Ordered rather than left to the table's physical order, so a second restore of
      // the same file pairs the same lines with the same rows.
      const candidates = await this.prisma.account.findMany({
        where: { userId, name: acc.name, type: acc.type },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const free = candidates.filter((c) => !claimed.has(c.id));
      const existing =
        (acc.institution !== undefined
          ? free.find((c) => c.institution === acc.institution)
          : undefined) ?? free[0];
      let id: string;
      if (existing) {
        if (Object.keys(columns).length) {
          await this.prisma.account.update({ where: { id: existing.id }, data: columns });
        }
        id = existing.id;
      } else {
        const created = await this.prisma.account.create({
          data: { userId, name: acc.name, type: acc.type, ...columns },
        });
        id = created.id;
        report.restored.accounts++;
      }
      claimed.add(id);
      ids.push(id);
      // First one wins, so a name two accounts share resolves the same way on every
      // restore rather than following the file's order.
      if (!idByName.has(acc.name)) idByName.set(acc.name, id);
    }

    let unlinked = 0;
    for (const [i, acc] of wanted.entries()) {
      if (!acc.name || acc.linkedAccountName === undefined) continue;
      const id = ids[i];
      if (!id) continue;
      let linkedAccountId: string | null = null;
      if (acc.linkedAccountName !== null) {
        linkedAccountId = idByName.get(acc.linkedAccountName) ?? null;
        if (!linkedAccountId) {
          const found = await this.prisma.account.findFirst({
            where: { userId, name: acc.linkedAccountName },
            select: { id: true },
          });
          linkedAccountId = found?.id ?? null;
        }
        if (!linkedAccountId) {
          unlinked++;
          continue;
        }
      }
      await this.prisma.account.update({ where: { id }, data: { linkedAccountId } });
    }
    if (unlinked) note('accounts', unlinked, msg('restore.unknownLinkedAccount'));
    return { idByName, ids };
  }

  private async restoreHoldings(
    userId: string,
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<void> {
    for (const h of acc.holdings ?? []) {
      const asset = await this.resolveAsset(userId, h.asset);
      const existing = await this.prisma.holding.findFirst({
        where: { accountId, assetId: asset.id },
      });
      // `feesTotal` is absent from a version 1 or 2 file and left alone there, present
      // and written from a version 3 one. `worthlessAt` and `entryDate` read the same
      // three ways, and absent has to mean "leave it alone" for both: a file written
      // before the key existed says nothing about the state, and turning that silence
      // into "alive" would resurrect a dead line at its last quote on every restore,
      // while turning it into "entered today" would cut the rebuilt history short.
      const columns = present({
        quantity: h.quantity,
        costBasis: h.costBasis,
        feesTotal: h.feesTotal,
        worthlessAt: dateColumn(h.worthlessAt),
        entryDate: dateColumn(h.entryDate),
      });
      if (existing) {
        await this.prisma.holding.update({ where: { id: existing.id }, data: columns });
      } else {
        await this.prisma.holding.create({
          data: { accountId, assetId: asset.id, ...columns, quantity: h.quantity ?? '0' },
        });
        report.restored.holdings++;
      }
    }
  }

  private async restoreBalances(
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<void> {
    const rows = acc.manualBalances ?? [];
    if (!rows.length) return;
    const known = new Set(
      (
        await this.prisma.manualBalance.findMany({ where: { accountId }, select: { date: true } })
      ).map((b) => ymd(b.date)),
    );
    for (const b of rows) {
      const date = new Date(b.date);
      // Handed over as it arrived, told apart the three ways a held line's own columns
      // are: absent leaves the column alone, because a file written before the key
      // existed says nothing about what a step was; null is an answer taken back and
      // clears it; a value is written. Absent lands as undefined here, which Prisma
      // skips on the update and defaults to null on the create.
      const changeKind = b.changeKind;
      await this.prisma.manualBalance.upsert({
        where: { accountId_date: { accountId, date } },
        create: { accountId, date, balance: b.balance, currency: b.currency, changeKind },
        update: { balance: b.balance, currency: b.currency, changeKind },
      });
      // Counted as written only when the row was not already there, so a second
      // restore of the same file reports nothing new.
      if (!known.has(b.date.slice(0, 10))) {
        known.add(b.date.slice(0, 10));
        report.restored.balances++;
      }
    }
  }

  /**
   * The gravestones, and the reason they are restored before anything else on the
   * account: the transactions that follow are filtered against them. Returns every
   * fingerprint this account has buried, the file's and the database's together.
   */
  private async restoreTombstones(
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<Set<string>> {
    const buried = new Set(
      (
        await this.prisma.deletedTransaction.findMany({
          where: { accountId },
          select: { dedupHash: true },
        })
      ).map((d) => d.dedupHash),
    );
    for (const d of acc.deletedTransactions ?? []) {
      const deletedAt = new Date(d.deletedAt);
      await this.prisma.deletedTransaction.upsert({
        where: { accountId_dedupHash: { accountId, dedupHash: d.dedupHash } },
        create: { accountId, dedupHash: d.dedupHash, deletedAt },
        update: { deletedAt },
      });
      if (!buried.has(d.dedupHash)) {
        buried.add(d.dedupHash);
        report.restored.tombstones++;
      }
    }
    return buried;
  }

  /** Returns what this account's transactions cost the file: rows buried, rows repeated. */
  private async restoreTransactions(
    accountId: string,
    acc: Partial<ExportedAccount>,
    catByName: Map<string, string>,
    buried: Set<string>,
    report: ImportReport,
  ): Promise<{ buried: number; repeated: number }> {
    const all = (acc.transactions ?? []).map((t) => ({
      accountId,
      date: new Date(t.date),
      amount: t.amount,
      currency: t.currency,
      label: t.label,
      type: t.type,
      // The provenance the file names, including none. Forcing it to 'import' makes a
      // restored line claim it came from a bank statement it never came from: a field the
      // export writes, quietly rewritten on the way back.
      fee: t.fee ?? null,
      tax: t.tax ?? null,
      // The hand-written annotation, put back verbatim. Nothing recomputes it, so a file
      // that carries one is the only thing that can restore it.
      note: t.note ?? null,
      // Recomputed rather than carried in the file, because it is not a value the reader
      // owns: it is `label` and `note` folded, and a stored fold restored beside sources it
      // no longer matches would be a row the search cannot find. Folding here is what keeps
      // a restore's operations as searchable as the ones that never left.
      searchText: transactionSearchText(t.label, t.note ?? null),
      source: t.source ?? null,
      categoryId: t.categoryName ? (catByName.get(t.categoryName) ?? null) : null,
      // The fingerprint the file carries, and only a recomputed one when the file is
      // too old to carry it. A hand-entered row's fingerprint is a uuid that hashes
      // nothing, so recomputing it from the content collapses two identical operations
      // into one and leaves every gravestone naming a manual row pointing at nothing.
      dedupHash: t.dedupHash ?? dedupKey({ date: t.date, amount: t.amount, label: t.label }),
    }));
    const rows = all.filter((r) => !buried.has(r.dedupHash));
    // The unique index is (accountId, dedupHash), so a file naming one fingerprint
    // twice can only ever land one of them. Counted here rather than lost in the
    // difference between what was sent and what arrived.
    const repeated = rows.length - tally(rows.map((r) => r.dedupHash)).size;

    if (rows.length) {
      const before = await this.prisma.transaction.count({ where: { accountId } });
      await this.prisma.transaction.createMany({ data: rows, skipDuplicates: true });
      const after = await this.prisma.transaction.count({ where: { accountId } });
      report.restored.transactions += after - before;
    }
    return { buried: all.length - rows.length, repeated };
  }

  /**
   * Buy/sell lots. Trade has no unique index, on purpose: two identical lots on one day
   * are something a broker really does. So idempotence is counted rather than enforced
   * by the database. Each fingerprint the file names is created only as many times as
   * the account is short of it, which restores a genuine pair of identical lots once
   * and only once.
   */
  private async restoreTrades(
    userId: string,
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<void> {
    const wanted = acc.trades ?? [];
    if (!wanted.length) return;
    // Unordered: this counts the lots an account already carries, by fingerprint, so a
    // file restored twice creates each of them once. A tally of a bag of rows.
    const held = await readLots(this.prisma, { where: { accountId }, order: 'unordered' });
    const remaining = tally(
      held.map((t) =>
        tradeKey({
          date: ymd(t.date),
          side: t.side,
          quantity: t.quantity.toString(),
          unitPrice: t.unitPrice.toString(),
          amount: t.amount.toString(),
          fee: t.fee ? t.fee.toString() : null,
          currency: t.currency,
          isin: t.isin,
          securityName: t.securityName,
        }),
      ),
    );

    for (const t of wanted) {
      const k = tradeKey(t);
      const left = remaining.get(k) ?? 0;
      if (left > 0) {
        remaining.set(k, left - 1);
        continue;
      }
      const asset = t.asset ? await this.resolveAsset(userId, t.asset) : null;
      await this.prisma.trade.create({
        data: {
          userId,
          accountId,
          assetId: asset?.id ?? null,
          isin: t.isin,
          securityName: t.securityName,
          date: new Date(t.date),
          side: t.side,
          quantity: t.quantity,
          unitPrice: t.unitPrice,
          amount: t.amount,
          fee: t.fee,
          currency: t.currency,
          source: t.source,
        },
      });
      report.restored.trades++;
    }
  }

  /**
   * The three tables a `full` export adds. Restored, not skipped, and the reasoning is
   * at `import` above; each one has a unique index to land on, so a second restore
   * writes nothing.
   */
  private async restoreDerived(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    if (!file.snapshots && !file.prices && !file.achievements) {
      if (file.schemaVersion !== 1)
        note('snapshots, prices, achievements', 0, msg('restore.personalFile'));
      return;
    }

    const snapshots = file.snapshots ?? [];
    if (snapshots.length) {
      const known = new Set(
        (
          await this.prisma.netWorthSnapshot.findMany({ where: { userId }, select: { date: true } })
        ).map((s) => ymd(s.date)),
      );
      for (const s of snapshots) {
        const date = new Date(s.date);
        const row = {
          gross: s.gross,
          liabilities: s.liabilities,
          net: s.net,
          breakdown: jsonColumn(s.breakdown),
        };
        await this.prisma.netWorthSnapshot.upsert({
          where: { userId_date: { userId, date } },
          create: { userId, date, ...row },
          update: row,
        });
        if (!known.has(s.date.slice(0, 10))) {
          known.add(s.date.slice(0, 10));
          report.restored.snapshots++;
        }
      }
    }

    for (const series of file.prices ?? []) {
      if (!series.points.length) continue;
      const asset = await this.resolveAsset(userId, series.asset);
      const written = await this.prisma.priceHistory.createMany({
        data: series.points.map((p) => ({
          assetId: asset.id,
          date: new Date(p.date),
          price: p.price,
          currency: p.currency,
        })),
        skipDuplicates: true,
      });
      report.restored.prices += written.count;
    }

    const achievements = file.achievements ?? [];
    if (achievements.length) {
      const known = new Set(
        (
          await this.prisma.userAchievement.findMany({ where: { userId }, select: { key: true } })
        ).map((a) => a.key),
      );
      for (const a of achievements) {
        const row = {
          unlockedAt: new Date(a.unlockedAt),
          seenAt: a.seenAt ? new Date(a.seenAt) : null,
        };
        await this.prisma.userAchievement.upsert({
          where: { userId_key: { userId, key: a.key } },
          create: { userId, key: a.key, ...row },
          update: row,
        });
        if (!known.has(a.key)) {
          known.add(a.key);
          report.restored.achievements++;
        }
      }
    }
  }

  /** `ter` is optional here and nowhere else: a version 1 or 2 file has no such key. */
  private async resolveAsset(
    userId: string,
    a: Omit<ExportedAsset, 'ter'> & { ter?: string | null },
  ) {
    const where: Prisma.AssetWhereInput = a.isin
      ? { userId, isin: a.isin }
      : a.coingeckoId
        ? { userId, coingeckoId: a.coingeckoId }
        : { userId, kind: a.kind, ticker: a.ticker };
    const existing = await this.prisma.asset.findFirst({ where });
    if (existing) {
      // The TER is not part of the identity above, so an asset found by its ISIN can
      // still be carrying a different charge than the file says. The file wins, as it
      // does on the account columns, and a file too old to carry one changes nothing.
      if (a.ter !== undefined && amountKey(a.ter) !== amountKey(existing.ter?.toString())) {
        return this.prisma.asset.update({ where: { id: existing.id }, data: { ter: a.ter } });
      }
      return existing;
    }
    return this.prisma.asset.create({
      data: {
        userId,
        kind: a.kind,
        isin: a.isin,
        ticker: a.ticker,
        coingeckoId: a.coingeckoId,
        name: a.name,
        currency: a.currency,
        ter: a.ter ?? null,
      },
    });
  }
}

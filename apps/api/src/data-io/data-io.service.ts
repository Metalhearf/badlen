import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Prisma, type Account } from '../generated/prisma/client';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  DATE_PRECISIONS,
  dedupKey,
  isRealDay,
  LIFE_EVENT_NOTE_MAX,
  LOAN_TERM_MAX_MONTHS,
  transactionSearchText,
} from '@badlen/shared';
import { compositeKey } from '../common/composite-key';
import { readLots } from '../common/lot-quantity';
import { msg, msgWith } from '../common/errors';
import { PrismaService } from '../prisma/prisma.service';
import { SecretCryptoService } from '../crypto/secret-crypto.service';
import { bankSessionsOf, closeBankSessions } from '../bank-sync/close-sessions';
import { SEED_KEYS } from '../categories/default-taxonomy';
import { adoptSeedKeys } from '../categories/seed-keys';
import { PERSONAL_RULES_MAX } from '../categories/categories.service';
import { UpdatePreferencesDto } from '../auth/dto';
import {
  BackupCryptoService,
  isEncryptedBackup,
  type EncryptedBackup,
} from '../crypto/backup-crypto.service';
import { ymd } from '../common/date-utc';
import {
  READABLE_VERSIONS,
  type DataExport,
  type ExportedAccount,
  type ExportedAsset,
  type ExportedSecrets,
  type ExportScope,
  type ImportableExport,
  type ImportBody,
  type ImportEncryption,
  type ImportReport,
} from './export-format';

// Re-exported so a caller reaches the shape of a backup through the service that
// produces it, and so the format can move without moving every import of it.
export {
  EXPORT_SCOPES,
  READABLE_VERSIONS,
  type DataExport,
  type ExportScope,
  type ExportedSecrets,
  type ImportableExport,
  type ImportBody,
  type ImportReport,
} from './export-format';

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
 * A stored instant, written as short as it can be without losing anything.
 *
 * The columns below are days in the product, so the file says `2024-03-03`, which is what
 * makes it readable and hand-editable. But nothing in the schema forces those columns to
 * midnight, and cutting an instant that is not to ten characters moves the row on every
 * restore, without a word. So the day form is used only at exactly midnight UTC.
 */
function dayOrInstant(d: Date): string {
  const iso = d.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

/** A loan term the edit route would take, or none: the schedule walks every month of it. */
function loanTermColumn(v: number | null | undefined): number | null | undefined {
  if (v === undefined || v === null) return v;
  return Number.isInteger(v) && v >= 1 && v <= LOAN_TERM_MAX_MONTHS ? v : null;
}

/** Preferences held to the bounds the settings route keeps; a key past them is dropped. */
function boundedPreferences(
  prefs: unknown,
  note: (what: string, count: number, reason: string) => void,
): unknown {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return prefs;
  const refused = new Set(
    validateSync(plainToInstance(UpdatePreferencesDto, prefs)).map((e) => e.property),
  );
  if (!refused.size) return prefs;
  note('preferences', refused.size, msg('restore.preferencesOutOfBounds'));
  return Object.fromEntries(Object.entries(prefs).filter(([k]) => !refused.has(k)));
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
 * decorator metadata to run and nothing is validated beyond the version: the `string` in
 * the type above says what an export writes and never what a hand-edited file holds.
 * Every other route refuses a JSON amount outright (common/decimal-input.ts), and without
 * this list the door left open would be the widest of them.
 *
 * Held to the schema by `data-io.service.test.ts`, which reads schema.prisma and fails on
 * a Decimal column that is exported and missing here.
 */
const DECIMAL_PATHS: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
  [['goals'], ['targetAmount', 'monthlyExpenses', 'contributionAmount']],
  [
    ['accounts'],
    [
      'costBasis',
      'contributionsEur',
      'platformFeeAnnual',
      'platformFeeAnnualPct',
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
 * Whole, and not that row skipped with a note: a number in the file has already been
 * through a double, so a report naming one dropped operation would let every other one
 * land rounded. The field is named because a hand-edited file is the only way to get here.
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

/** Past any list an export writes; the restore's cost grows with it, linearly. */
const MAX_LIST = 100_000;

/**
 * Refuse a file holding a list longer than any export writes: the top-level lists, an
 * account's own and a price's points. Three levels and no deeper, so a hand-nested file
 * cannot take the walk past the stack.
 */
function refuseLongLists(node: unknown, path = '', depth = 0): void {
  if (depth > 3 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    if (node.length > MAX_LIST) {
      throw new BadRequestException(msgWith('restore.listTooLong', [path, String(MAX_LIST)]));
    }
    for (const one of node) refuseLongLists(one, path, depth + 1);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    refuseLongLists(value, path ? `${path}.${key}` : key, depth + 1);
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
  contract: string | null;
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
    contract: a.contract,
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
      select: { investorProfile: true, preferences: true, avatarIcon: true, avatarColor: true },
    });

    // Ordered by a natural key rather than left to the table's physical order, here and
    // on the rules below: a reader comparing the file taken before a restore with the
    // one taken after should be reading a diff of what changed, not of what moved.
    const categories = await this.prisma.category.findMany({
      where: { userId },
      orderBy: [{ name: 'asc' }, { parentId: 'asc' }],
    });
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const [categoryRules, courseProgress, handOver] = await Promise.all([
      this.prisma.categoryRule.findMany({
        where: { userId },
        orderBy: [{ priority: 'desc' }, { pattern: 'asc' }],
      }),
      this.prisma.courseProgress.findUnique({ where: { userId } }),
      this.prisma.handOver.findUnique({ where: { userId } }),
    ]);

    // Every asset the reader owns, read on its own rather than gathered from the
    // holdings and trades that happen to point at one: an asset nothing points at is
    // still an asset the reader typed a name and a TER into.
    const userAssets = await this.prisma.asset.findMany({
      where: { userId },
      orderBy: [
        { kind: 'asc' },
        { isin: 'asc' },
        { coingeckoId: 'asc' },
        { contract: 'asc' },
        { ticker: 'asc' },
      ],
    });

    const accounts = await this.prisma.account.findMany({
      where: { userId },
      include: {
        holdings: { include: { asset: true } },
        manualBalances: { orderBy: { date: 'asc' } },
        transactions: { orderBy: { date: 'asc' } },
        deletedTransactions: { orderBy: { deletedAt: 'asc' } },
      },
      orderBy: { createdAt: 'asc' },
    });
    // The loan-to-property link is stored as an id; an export names accounts, so resolve it.
    const accName = new Map(accounts.map((a) => [a.id, a.name]));

    // The lots are read on their own rather than as one more relation of the account
    // above, because an include carries an `orderBy` written on the spot and the order a
    // line's lots come back in is not this file's to state. Ordered rather than not,
    // although nothing here walks them: two orders passed the same day were tied under
    // `date` alone, so two exports of one untouched portfolio could disagree and a reader
    // comparing two backups read a difference that was not one.
    const lots = await readLots(this.prisma, {
      where: { userId },
      order: 'walk',
      select: {
        accountId: true,
        asset: true,
        isin: true,
        securityName: true,
        date: true,
        side: true,
        quantity: true,
        unitPrice: true,
        amount: true,
        fee: true,
        currency: true,
        source: true,
      },
    });
    const lotsOf = new Map<string, typeof lots>();
    for (const lot of lots) {
      const carried = lotsOf.get(lot.accountId);
      if (carried) carried.push(lot);
      else lotsOf.set(lot.accountId, [lot]);
    }

    const goals = await this.prisma.goal.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    const lifeEvents = await this.prisma.lifeEvent.findMany({
      where: { userId },
      orderBy: { startsOn: 'asc' },
    });

    const base: DataExport = {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope,
      investorProfile: user?.investorProfile ?? null,
      preferences: user?.preferences ?? null,
      avatarIcon: user?.avatarIcon ?? null,
      avatarColor: user?.avatarColor ?? null,
      courseProgress: courseProgress
        ? { read: courseProgress.read, quiz: courseProgress.quiz, lessons: courseProgress.lessons }
        : null,
      handOver: handOver
        ? {
            note: handOver.note,
            contacts: handOver.contacts,
            papers: handOver.papers,
            untracked: handOver.untracked,
            showAmounts: handOver.showAmounts,
          }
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
      lifeEvents: lifeEvents.map((e) => ({
        type: e.type,
        note: e.note,
        startsOn: ymd(e.startsOn),
        precision: e.precision,
        approximate: e.approximate,
        endsOn: e.endsOn ? ymd(e.endsOn) : null,
        endPrecision: e.endPrecision,
        accountName: e.accountId ? (accName.get(e.accountId) ?? null) : null,
        onCharts: e.onCharts,
      })),
      assets: userAssets.map((a) => assetKey(a)),
      accounts: accounts.map((a) => ({
        name: a.name,
        type: a.type,
        institution: a.institution,
        currency: a.currency,
        iban: a.iban,
        bic: a.bic,
        // A bank link is the reader's session at their bank: only a sealed file carries it.
        ...((a.connectorMeta as { provider?: string } | null)?.provider === 'enablebanking' &&
        !opts?.withSecrets
          ? { syncMode: 'manual', connectorMeta: null }
          : { syncMode: a.syncMode, connectorMeta: a.connectorMeta }),
        archivedAt: a.archivedAt ? a.archivedAt.toISOString() : null,
        openedAt: a.openedAt ? dayOrInstant(a.openedAt) : null,
        costBasis: a.costBasis ? a.costBasis.toString() : null,
        contributionsEur: a.contributionsEur ? a.contributionsEur.toString() : null,
        contributionsStatedAt: a.contributionsStatedAt
          ? a.contributionsStatedAt.toISOString()
          : null,
        platformFeeAnnual: a.platformFeeAnnual ? a.platformFeeAnnual.toString() : null,
        platformFeeAnnualPct: a.platformFeeAnnualPct ? a.platformFeeAnnualPct.toString() : null,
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
        savingsProduct: a.savingsProduct,
        inLetter: a.inLetter,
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
        trades: (lotsOf.get(a.id) ?? []).map((t) => ({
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
      `${a.asset.kind}|${a.asset.isin}|${a.asset.coingeckoId}|${a.asset.contract}|${a.asset.ticker}|${a.asset.name}`.localeCompare(
        `${b.asset.kind}|${b.asset.isin}|${b.asset.coingeckoId}|${b.asset.contract}|${b.asset.ticker}|${b.asset.name}`,
      ),
    );
  }

  /**
   * Merge an export back into the user's data, on two rules.
   *
   * Nothing is dropped in silence: every table the export writes is either restored here
   * or named in the report's `skipped` list with the reason. The version is read first and
   * an unknown one is refused whole rather than half-read.
   *
   * Restoring twice changes nothing: every table is matched on a natural key before it is
   * written, the unique indexes where there are any and, for the trades, a count of how
   * many rows of each fingerprint the account already holds.
   *
   * The three derived tables are restored rather than skipped. They are said to
   * recompute and only partly do: a daily point dated two years ago depends on balances
   * and prices as they were then, an unlock date is not re-derivable from criteria that
   * merely re-evaluate to true, and a refetch depends on a provider still serving it.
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
    refuseLongLists(file);
    const report: ImportReport = {
      schemaVersion,
      scope: typeof file.scope === 'string' ? file.scope : 'unknown',
      encryption,
      restored: {
        profile: 0,
        preferences: 0,
        courseProgress: 0,
        handOver: 0,
        categories: 0,
        categoryRules: 0,
        goals: 0,
        lifeEvents: 0,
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
    // connector goes quiet a week later. Only when the file is what it says: one that
    // arrived plain and carries a secrets block all the same is named by `restoreSecrets`.
    if (encryption === 'none' && !file.secrets) {
      note('credentials', 0, msg('restore.plainFileNoSecrets'));
    }

    await this.restoreSecrets(userId, file, encryption, report, note);
    await this.restoreUser(userId, file, report, note);
    // Before the accounts, so an asset the file carries exists whether or not a holding
    // or a trade reaches it. A version 3 file has no such list and nothing happens here.
    for (const a of file.assets ?? []) {
      if (!a?.kind || !a.name) continue;
      await this.resolveAsset(userId, a);
    }
    const catByName = await this.restoreCategories(userId, file, report, note);
    await this.restoreCategoryRules(userId, file, catByName, report, note);
    const restoredAccounts = await this.restoreAccounts(userId, file, encryption, report, note);
    // After the accounts, since a goal names the accounts that fund it and they have to
    // exist before they can be pointed at.
    await this.restoreGoals(userId, file, restoredAccounts.idByName, report, note);
    await this.restoreLifeEvents(userId, file, restoredAccounts.idByName, report, note);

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
   * The provider API keys a sealed file carries, and only those: a wallet address rides in
   * `accounts.connectorMeta`, in the clear, in every file.
   *
   * They come out of the file in the clear and go back into their columns encrypted with
   * this instance's `SECRET_ENCRYPTION_KEY`, which is what makes a backup restorable on a
   * machine that never saw the old key.
   *
   * Idempotent on (user, provider). The provider is written as the file names it, even one
   * this build does not offer: a restore is not the place to decide a reader's stored key
   * is no longer interesting.
   */
  private async restoreSecrets(
    userId: string,
    file: ImportableExport,
    encryption: ImportEncryption,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const secrets = file.secrets;
    if (!secrets || typeof secrets !== 'object') return;
    // An export writes this block into a sealed file and nowhere else, so a plain file
    // carrying one did not come out of here. Writing it would replace a key the reader
    // pasted themselves while the line above says the file carries none.
    if (encryption !== 'passphrase') {
      note('credentials', (secrets.credentials ?? []).length, msg('restore.secretsInPlainFile'));
      return;
    }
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
        // A different bank key ends the consents the stored one opened; the reader's own
        // backup, carrying the same key, keeps them.
        if (
          c.provider === 'enablebanking' &&
          (existing.label !== columns.label || !this.sameSecret(existing, c.secret))
        ) {
          const accounts = await this.prisma.account.findMany({ where: { userId } });
          await closeBankSessions(this.prisma, this.secrets, userId, bankSessionsOf(accounts));
        }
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

  private sameSecret(cred: { ciphertext: string; iv: string; authTag: string }, secret: string) {
    try {
      return this.secrets.decrypt(cred) === secret;
    } catch {
      return false;
    }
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
    const preferences = jsonColumn(boundedPreferences(file.preferences, note));
    // Absent (an older file) leaves the account's own; a value no longer offered falls back
    // to the default, the initial or the main colour, and says so.
    const offered = (list: readonly string[], v: unknown) =>
      v === undefined || v === null || list.includes(v as string) ? v : null;
    const avatarIcon = offered(AVATAR_ICONS, file.avatarIcon) as string | null | undefined;
    const avatarColor = offered(AVATAR_COLORS, file.avatarColor) as string | null | undefined;
    if (avatarIcon !== file.avatarIcon || avatarColor !== file.avatarColor)
      note('avatar', 0, msg('restore.unknownAvatar'));
    const data = present({ investorProfile, preferences, avatarIcon, avatarColor });
    if (Object.keys(data).length) await this.prisma.user.update({ where: { id: userId }, data });

    if (file.investorProfile) report.restored.profile = 1;
    else if (file.schemaVersion !== 1) note('investorProfile', 0, msg('restore.noProfile'));
    if (file.preferences) report.restored.preferences = 1;
    else if (file.schemaVersion !== 1) note('preferences', 0, msg('restore.noPreferences'));

    // The course place, replaced whole for the same reason as the two above: a merged
    // reading position is nobody's reading position.
    const course = file.courseProgress;
    if (course && typeof course === 'object') {
      // A file from before the lessons has none: the browser then converts the two maps.
      const row = {
        read: (course.read ?? {}) as Prisma.InputJsonValue,
        quiz: (course.quiz ?? {}) as Prisma.InputJsonValue,
        lessons: jsonColumn(course.lessons ?? null),
      };
      await this.prisma.courseProgress.upsert({
        where: { userId },
        create: { userId, ...row },
        update: row,
      });
      report.restored.courseProgress = 1;
    }

    const letter = file.handOver;
    if (letter && typeof letter === 'object') {
      const text = (v: unknown) => (typeof v === 'string' ? v : '');
      const row = {
        note: text(letter.note),
        contacts: text(letter.contacts),
        papers: text(letter.papers),
        untracked: text(letter.untracked),
        showAmounts: letter.showAmounts !== false,
      };
      await this.prisma.handOver.upsert({
        where: { userId },
        create: { userId, ...row },
        update: row,
      });
      report.restored.handOver = 1;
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
    let pastCap = 0;
    for (const r of wanted) {
      const categoryId = catByName.get(r.categoryName);
      if (!categoryId) {
        orphans++;
        continue;
      }
      const k = `${categoryId}|${r.pattern}`;
      if (held.has(k)) continue;
      if (held.size >= PERSONAL_RULES_MAX) {
        pastCap++;
        continue;
      }
      await this.prisma.categoryRule.create({
        data: { userId, pattern: r.pattern, categoryId, priority: r.priority },
      });
      held.add(k);
      report.restored.categoryRules++;
    }
    if (orphans) note('categoryRules', orphans, msg('restore.ruleWithoutCategory'));
    if (pastCap) {
      note('categoryRules', pastCap, msgWith('restore.rulesPastCap', String(PERSONAL_RULES_MAX)));
    }
  }

  /**
   * Goals, the safety cushion included, with the accounts that fund them resolved by name
   * the way the loan-to-property link is.
   *
   * Idempotent on (kind, name) rather than on a fingerprint of every column, so a reader
   * who has since raised their target keeps the figure they raised it to. The cushion has
   * one name of its own so the pair is unique for it too.
   *
   * A named account in neither the file nor the database is dropped and counted: putting
   * the goal back one account short is worth more than refusing it.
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
   * The events stated on Parcours, idempotent on (type, day, note). A type this build does
   * not know is kept: the timeline files it under Autre. The rest is held to what
   * `LifeEventDto` takes, since this door writes rows without it.
   */
  private async restoreLifeEvents(
    userId: string,
    file: ImportableExport,
    accountIdByName: Map<string, string>,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const wanted = file.lifeEvents ?? [];
    if (!wanted.length) return;
    const key = (type: string, day: string, text: string | null) => `${type}|${day}|${text ?? ''}`;
    const held = new Set(
      (await this.prisma.lifeEvent.findMany({ where: { userId } })).map((e) =>
        key(e.type, ymd(e.startsOn), e.note),
      ),
    );
    let unreadable = 0;
    let orphans = 0;
    for (const e of wanted) {
      const endsOn = typeof e?.endsOn === 'string' && isRealDay(e.endsOn) ? e.endsOn : null;
      if (
        typeof e?.type !== 'string' ||
        typeof e.startsOn !== 'string' ||
        !isRealDay(e.startsOn) ||
        (e.note != null && (typeof e.note !== 'string' || e.note.length > LIFE_EVENT_NOTE_MAX)) ||
        !knownPrecision(e.precision) ||
        !knownPrecision(e.endPrecision) ||
        (endsOn !== null && endsOn < e.startsOn)
      ) {
        unreadable++;
        continue;
      }
      const k = key(e.type, e.startsOn, e.note ?? null);
      if (held.has(k)) continue;
      const accountId = e.accountName ? accountIdByName.get(e.accountName) : undefined;
      if (e.accountName && !accountId) orphans++;
      await this.prisma.lifeEvent.create({
        data: {
          userId,
          type: e.type,
          note: e.note ?? null,
          startsOn: new Date(`${e.startsOn}T00:00:00.000Z`),
          precision: e.precision ?? 'day',
          approximate: e.approximate === true,
          endsOn: endsOn ? new Date(`${endsOn}T00:00:00.000Z`) : null,
          endPrecision: endsOn ? (e.endPrecision ?? 'day') : null,
          accountId: accountId ?? null,
          onCharts: e.onCharts !== false,
        },
      });
      held.add(k);
      report.restored.lifeEvents++;
    }
    if (unreadable) note('lifeEvents', unreadable, msg('restore.lifeEventUnreadable'));
    if (orphans) note('lifeEvents', orphans, msg('restore.lifeEventWithoutAccount'));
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
      // Checked, where the rest of this file is taken as it comes, because a key is the
      // product's own identity for a row: no screen shows one, and nothing re-judges a row
      // that has one, since `adoptSeedKeys` only writes onto a null key. A key this build
      // never handed out would sit there for good, hold the row out of every lookup, and
      // leave the catch-up to build a second copy of it beside the reader's.
      //
      // Nothing is refused. An unknown key falls back to null, which is how a backup taken
      // before the key travelled is restored, and `adoptSeedKeys` gives the row the right
      // key back off its name or its shape.
      //
      // Same fallback where the account already holds a row with that key:
      // `@@unique([userId, seedKey])` binds one key to one row, and two backups merged
      // into one account will name the same one.
      //
      // And the same question again about the level, because a key names a place in the
      // tree and not just a row: `mouvements-internes/cheque` on a root, or under a
      // parent that is not `Mouvements internes`, is a key nothing downstream can read
      // the way it reads every other one. The second is reachable without editing a file
      // by hand: merging two backups leaves `Logement` keyless because the key is taken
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
    encryption: ImportEncryption,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<{ idByName: Map<string, string>; ids: Array<string | undefined> }> {
    const idByName = new Map<string, string>();
    /** One id per line of the file, in the file's own order. Undefined where it was refused. */
    const ids: Array<string | undefined> = [];
    /** Rows already handed to a line of this file, which no later line may take again. */
    const claimed = new Set<string>();
    // A string or nothing: an object here would reach Prisma as a filter or a column.
    const wanted = (file.accounts ?? []).map((a) =>
      typeof a?.name === 'string' && typeof a.type === 'string' ? a : { ...a, name: undefined },
    );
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

    // The reader's accounts read once, ordered rather than left to the table's physical
    // order, so a second restore of the same file pairs the same lines with the same rows.
    // One query per line read back every row the file had just created: 38 s for 1 600
    // lines of one name.
    type Queue = { rows: Account[]; at: number };
    const queues = new Map<string, Queue>();
    const queue = (key: string) =>
      queues.get(key) ?? queues.set(key, { rows: [], at: 0 }).get(key)!;
    for (const c of await this.prisma.account.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    })) {
      queue(JSON.stringify([c.type, c.name])).rows.push(c);
      queue(JSON.stringify([c.type, c.name, c.institution])).rows.push(c);
    }
    /** The oldest row of a queue no line has taken yet; each queue is walked once. */
    const firstFree = (key: string) => {
      const q = queues.get(key);
      if (!q) return undefined;
      while (q.at < q.rows.length && claimed.has(q.rows[q.at]!.id)) q.at++;
      return q.rows[q.at];
    };

    for (const acc of wanted) {
      if (!acc.name || !acc.type) {
        ids.push(undefined);
        continue;
      }
      // A bank link rides only with the key that opened it, so only in a sealed file.
      const bankLink =
        encryption !== 'passphrase' &&
        (acc.connectorMeta as { provider?: unknown } | null | undefined)?.provider ===
          'enablebanking';
      const columns = present({
        institution: acc.institution,
        currency: acc.currency,
        iban: acc.iban,
        bic: acc.bic,
        syncMode: bankLink ? undefined : acc.syncMode,
        connectorMeta: bankLink ? undefined : jsonColumn(acc.connectorMeta),
        archivedAt: dateColumn(acc.archivedAt),
        openedAt: dateColumn(acc.openedAt),
        costBasis: acc.costBasis,
        contributionsEur: acc.contributionsEur,
        contributionsStatedAt: dateColumn(acc.contributionsStatedAt),
        platformFeeAnnual: acc.platformFeeAnnual,
        platformFeeAnnualPct: acc.platformFeeAnnualPct,
        taxSocialPct: acc.taxSocialPct,
        taxIncomePct: acc.taxIncomePct,
        taxMaturedIncomePct: acc.taxMaturedIncomePct,
        loanOriginalPrincipal: acc.loanOriginalPrincipal,
        loanRatePct: acc.loanRatePct,
        loanTermMonths: loanTermColumn(acc.loanTermMonths),
        realEstateKind: acc.realEstateKind,
        savingsProduct: acc.savingsProduct,
        inLetter: typeof acc.inLetter === 'boolean' ? acc.inLetter : undefined,
        areaSqm: acc.areaSqm,
        address: acc.address,
        builtYear: acc.builtYear,
        details: jsonColumn(acc.details),
      });

      const existing =
        (acc.institution !== undefined
          ? firstFree(JSON.stringify([acc.type, acc.name, acc.institution]))
          : undefined) ?? firstFree(JSON.stringify([acc.type, acc.name]));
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
    const contract = typeof a.contract === 'string' ? a.contract : null;
    const where: Prisma.AssetWhereInput = a.isin
      ? { userId, isin: a.isin }
      : a.coingeckoId
        ? { userId, coingeckoId: a.coingeckoId }
        : contract
          ? { userId, contract }
          : { userId, kind: a.kind, ticker: a.ticker, contract: null };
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
        contract,
        name: a.name,
        currency: a.currency,
        ter: a.ter ?? null,
      },
    });
  }
}

const knownPrecision = (p: unknown) =>
  p == null || (DATE_PRECISIONS as readonly unknown[]).includes(p);

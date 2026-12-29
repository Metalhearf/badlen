import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { JsonValue } from '@prisma/orm-postgres/contract-builder';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { BigNumber } from '@prisma/orm-postgres/runtime';
import {
  AVATAR_COLORS,
  AVATAR_ICONS,
  clip,
  DATE_PRECISIONS,
  dedupKey,
  EARLIEST_STATED_DAY,
  HAND_OVER_FIELD_MAX,
  isRealDay,
  isStatableDay,
  latestStatableDay,
  LIFE_EVENT_NOTE_MAX,
  LOAN_TERM_MAX_MONTHS,
  TRANSACTION_LABEL_MAX_LENGTH,
  transactionSearchText,
} from '@badlen/shared';
import { compositeKey } from '../common/composite-key';
import { bankKeyRefusal, isAnotherBankKey } from '../credentials/credentials.service';
import { LOT_WALK } from '../common/lot-quantity';
import { msg, msgWith } from '../common/errors';
import { textList, toBig } from '../prisma/columns';
import type { Models } from '../prisma/contract';
import { DB, type Db } from '../prisma/db';
import { toJson } from '../common/json';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { bankSessionsOf, closeBankSessions } from '../bank-sync/close-sessions';
import { SEED_KEYS } from '../categories/default-taxonomy';
import { adoptSeedKeys } from '../categories/seed-keys';
import {
  CATEGORIES_MAX,
  PERSONAL_RULES_MAX,
  PRIORITY_MAX,
  RULE_PATTERN_MAX,
} from '../categories/categories.service';
import { UpdatePreferencesDto } from '../auth/dto';
import { detailsFit } from '../accounts/dto';
import { sanitizeLessons, sanitizeQuiz, sanitizeRead } from '../course/course.service';
import {
  BackupCryptoService,
  isEncryptedBackup,
  type EncryptedBackup,
} from '../crypto/backup-crypto.service';
import { startOfUtcDay, ymd } from '../common/date-utc';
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

type Account = Scalars<Models.public_Account>;
type Asset = Scalars<Models.public_Asset>;

/** `ter` is optional here and nowhere else: a version 1 or 2 file has no such key. */
type AssetResolver = (a: Omit<ExportedAsset, 'ter'> & { ter?: string | null }) => Promise<Asset>;

/** CoinGecko's shape for a coin id: every reader's ids share one price call, which a crafted one fails. */
const COIN_ID = /^[a-z0-9][a-z0-9._-]{0,99}$/;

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
function jsonColumn(v: unknown): JsonValue | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return toJson(v);
}

/**
 * A Decimal column from a file, told apart the same three ways. A value that is no finite
 * number is refused, as the column refuses it: a `BigNumber` reads `abc` as `NaN`, which
 * PostgreSQL stores, and every sum over the account would read it back.
 */
function decimalColumn(v: string): BigNumber;
function decimalColumn(v: string | null): BigNumber | null;
function decimalColumn(v: string | null | undefined): BigNumber | null | undefined;
function decimalColumn(v: string | null | undefined): BigNumber | null | undefined {
  if (v === undefined || v === null) return v;
  const d = new Decimal(v);
  if (!d.isFinite()) throw new Error('A decimal column takes a finite number');
  return toBig(d);
}

/** A day at exactly midnight UTC, else the full instant: cutting one would move the row on restore. */
function dayOrInstant(d: Date): string {
  const iso = d.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
}

/** A loan term the edit route would take, or none: the schedule walks every month of it. */
function loanTermColumn(v: number | null | undefined): number | null | undefined {
  if (v === undefined || v === null) return v;
  return Number.isInteger(v) && v >= 1 && v <= LOAN_TERM_MAX_MONTHS ? v : null;
}

/**
 * The notification settings hold an address the server calls, possibly with a token in it, and
 * the memory of what was sent: they stay on the instance, out of a file that gets shared, and a
 * restore leaves the account's own in place.
 */
function withoutNotifications(prefs: unknown): unknown {
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) return prefs;
  const { notifications: _, ...rest } = prefs as Record<string, unknown>;
  return rest;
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
/** The window the balance route keeps; a point dated year 1 walked the nightly refill until the heap gave out. */
const inReach = (date: unknown): boolean =>
  typeof date === 'string' && isStatableDay(date.slice(0, 10));
const outOfReach = () =>
  msgWith('restore.dayOutOfReach', [EARLIEST_STATED_DAY, latestStatableDay()]);

function dateColumn(v: string | null | undefined): Date | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return new Date(v);
}

/** The file's version, or a refusal: an unknown version is refused whole, never half-read. */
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
 * Where a Decimal column sits in a file. This route has no DTO, so without this list a JSON
 * number would reach an amount; `data-io.service.test.ts` holds it to schema.prisma.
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

/** Refuse the whole file over one JSON-number amount: it has already been through a double. */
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

/** Refuse a list longer than any export writes, three levels deep at most so the walk stays bounded. */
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

/** Through Decimal, so `6.00000000` and `6` fingerprint alike. */
function amountKey(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  return new Decimal(v).toString();
}

/** A lot's natural key: Trade has no unique index, so the restore counts fingerprints instead. */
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
    @Inject(DB) private readonly db: Db,
    private readonly secrets: SecretCryptoService,
    private readonly backupCrypto: BackupCryptoService,
  ) {}

  /** Plain: readable and secret-free. Sealed under a passphrase: secrets included. */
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
    const orm = this.db.orm.public;
    const user = await orm.User.where({ id: userId })
      .select('investorProfile', 'preferences', 'avatarIcon', 'avatarColor')
      .first();

    // Natural-key order, so two exports diff by what changed, not what moved.
    const categories = await orm.Category.where({ userId })
      .orderBy([(c) => c.name.asc(), (c) => c.parentId.asc()])
      .all();
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    // A name alone is ambiguous: two parents may each hold a `Divers`.
    const catParentName = new Map(
      categories.map((c) => [c.id, c.parentId ? (catName.get(c.parentId) ?? null) : null]),
    );
    const [categoryRules, courseProgress, handOver] = await Promise.all([
      orm.CategoryRule.where({ userId })
        .orderBy([(r) => r.priority.desc(), (r) => r.pattern.asc()])
        .all(),
      orm.CourseProgress.where({ userId }).first(),
      orm.HandOver.where({ userId }).first(),
    ]);

    // Read on its own: an asset nothing points at is still the reader's.
    const userAssets = await orm.Asset.where({ userId })
      .orderBy([
        (a) => a.kind.asc(),
        (a) => a.isin.asc(),
        (a) => a.coingeckoId.asc(),
        (a) => a.contract.asc(),
        (a) => a.ticker.asc(),
      ])
      .all();

    const accounts = await orm.Account.where({ userId })
      .include('holdings', (h) =>
        h.include('asset').orderBy([(x) => x.createdAt.asc(), (x) => x.id.asc()]),
      )
      .include('manualBalances', (b) => b.orderBy((x) => x.date.asc()))
      // Two exports differ only by what changed, so one day's operations keep one order.
      .include('transactions', (t) =>
        t.orderBy([(x) => x.date.asc(), (x) => x.createdAt.asc(), (x) => x.id.asc()]),
      )
      .include('deletedTransactions', (d) => d.orderBy((x) => x.deletedAt.asc()))
      .orderBy((a) => a.createdAt.asc())
      .all();
    // The loan-to-property link is stored as an id; an export names accounts, so resolve it.
    const accName = new Map(accounts.map((a) => [a.id, a.name]));
    // And says which line it means, since two accounts may share a name.
    const accLine = new Map(accounts.map((a, i) => [a.id, i]));

    // In the lot walk's fixed order, so two exports of one portfolio agree.
    const lots = await orm.Trade.where({ userId })
      .orderBy(LOT_WALK)
      .select(
        'accountId',
        'isin',
        'securityName',
        'date',
        'side',
        'quantity',
        'unitPrice',
        'amount',
        'fee',
        'currency',
        'source',
      )
      .include('asset')
      .all();
    const lotsOf = new Map<string, typeof lots>();
    for (const lot of lots) {
      const carried = lotsOf.get(lot.accountId);
      if (carried) carried.push(lot);
      else lotsOf.set(lot.accountId, [lot]);
    }

    const goals = await orm.Goal.where({ userId })
      .orderBy((g) => g.createdAt.asc())
      .all();
    const lifeEvents = await orm.LifeEvent.where({ userId })
      .orderBy((e) => e.startsOn.asc())
      .all();

    const base: DataExport = {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope,
      investorProfile: user?.investorProfile ?? null,
      preferences: withoutNotifications(user?.preferences) ?? null,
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
      categoryRules: categoryRules
        .filter((r) => catName.has(r.categoryId))
        .map((r) => ({
          pattern: r.pattern,
          categoryName: catName.get(r.categoryId)!,
          categoryParentName: catParentName.get(r.categoryId) ?? null,
          priority: r.priority,
        })),
      goals: goals.map((g) => {
        const funding = textList(g.accountIds).filter((id) => accName.has(id));
        return {
          kind: g.kind,
          name: g.name,
          icon: g.icon,
          targetAmount: g.targetAmount.toString(),
          monthlyExpenses: g.monthlyExpenses ? g.monthlyExpenses.toString() : null,
          monthsCovered: g.monthsCovered,
          horizonMonths: g.horizonMonths,
          contributionAmount: g.contributionAmount ? g.contributionAmount.toString() : null,
          contributionFrequency: g.contributionFrequency,
          accountNames: funding.map((id) => accName.get(id)!),
          accountLines: funding.map((id) => accLine.get(id)!),
        };
      }),
      lifeEvents: lifeEvents.map((e) => ({
        type: e.type,
        note: e.note,
        startsOn: ymd(e.startsOn),
        precision: e.precision,
        approximate: e.approximate,
        endsOn: e.endsOn ? ymd(e.endsOn) : null,
        endPrecision: e.endPrecision,
        accountName: e.accountId ? (accName.get(e.accountId) ?? null) : null,
        accountLine: e.accountId ? (accLine.get(e.accountId) ?? null) : null,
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
        // Null, not zero: "the ordinary case" and "a rate of zero" differ.
        taxSocialPct: a.taxSocialPct ? a.taxSocialPct.toString() : null,
        taxIncomePct: a.taxIncomePct ? a.taxIncomePct.toString() : null,
        taxMaturedIncomePct: a.taxMaturedIncomePct ? a.taxMaturedIncomePct.toString() : null,
        loanOriginalPrincipal: a.loanOriginalPrincipal ? a.loanOriginalPrincipal.toString() : null,
        loanRatePct: a.loanRatePct ? a.loanRatePct.toString() : null,
        loanTermMonths: a.loanTermMonths,
        linkedAccountName: a.linkedAccountId ? (accName.get(a.linkedAccountId) ?? null) : null,
        linkedAccountLine: a.linkedAccountId ? (accLine.get(a.linkedAccountId) ?? null) : null,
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
          categoryParentName: t.categoryId ? (catParentName.get(t.categoryId) ?? null) : null,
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

    // Both scopes: an unrecorded provider key is lost forever otherwise.
    if (opts?.withSecrets) base.secrets = await this.exportSecrets(userId);

    if (scope === 'personal') return base;

    // Everything below is recomputable, which is exactly why it is `full` only.
    const [snapshots, achievements] = await Promise.all([
      orm.NetWorthSnapshot.where({ userId })
        .orderBy((s) => s.date.asc())
        .all(),
      orm.UserAchievement.where({ userId })
        .orderBy((a) => a.unlockedAt.asc())
        .all(),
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

  /** Decrypted, since the ciphertext needs a key the file lacks; unopenable rows are counted, not dropped. */
  private async exportSecrets(userId: string): Promise<ExportedSecrets> {
    const rows = await this.db.orm.public.Credential.where({ userId })
      .orderBy((c) => c.provider.asc())
      .all();
    const credentials: ExportedSecrets['credentials'] = [];
    let unreadable = 0;
    for (const row of rows) {
      try {
        credentials.push({
          provider: row.provider,
          label: row.label,
          secret: this.secrets.decrypt(row, secretContext.credential(userId, row.provider)),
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

  /** Price series for the file's assets: PriceHistory has no `userId`, so the ids come from the asset list. */
  private async exportPrices(userAssets: AssetRow[]): Promise<NonNullable<DataExport['prices']>> {
    const assets = new Map<string, ExportedAsset>(
      userAssets.map((a) => [a.id, assetKey(a)] as const),
    );
    if (assets.size === 0) return [];

    const rows = await this.db.orm.public.PriceHistory.where((p) =>
      p.assetId.in([...assets.keys()]),
    )
      .orderBy([(p) => p.assetId.asc(), (p) => p.date.asc()])
      .all();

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
    // By the asset's name: ids change on restore.
    return [...byAsset.values()].sort((a, b) =>
      `${a.asset.kind}|${a.asset.isin}|${a.asset.coingeckoId}|${a.asset.contract}|${a.asset.ticker}|${a.asset.name}`.localeCompare(
        `${b.asset.kind}|${b.asset.isin}|${b.asset.coingeckoId}|${b.asset.contract}|${b.asset.ticker}|${b.asset.name}`,
      ),
    );
  }

  /**
   * Merge an export back. Nothing is dropped silently: every table is restored or named in
   * `skipped`. Restoring twice changes nothing: every table matches on a natural key. The
   * derived tables are restored too, since they do not fully recompute.
   */
  async import(userId: string, body: ImportBody): Promise<ImportReport> {
    // A sealed file is opened first; everything below is the ordinary restore.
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
    // API keys are never in a file: only their hash is stored.
    note('apiKeys', 0, msg('restore.neverCarried'));
    // Nor the second factor, whose secret no export decrypts.
    note('secondFactor', 0, msg('restore.secondFactor'));
    // A plain file carries no secret; a plain file with a secrets block is `restoreSecrets`' case.
    if (encryption === 'none' && !file.secrets) {
      note('credentials', 0, msg('restore.plainFileNoSecrets'));
    }

    await this.restoreSecrets(userId, file, encryption, report, note);
    await this.restoreUser(userId, file, report, note);
    const unreadableCoins = new Set<unknown>();
    const asset = await this.assetResolver(userId, unreadableCoins);
    // Before the accounts, so an asset exists whether or not anything reaches it.
    for (const a of file.assets ?? []) {
      if (!a?.kind || !a.name) continue;
      await asset(a);
    }
    const categoryIdOf = await this.restoreCategories(userId, file, report, note);
    await this.restoreCategoryRules(userId, file, categoryIdOf, report, note);
    const restoredAccounts = await this.restoreAccounts(userId, file, encryption, report, note);
    await this.restoreGoals(userId, file, restoredAccounts.idOf, report, note);
    await this.restoreLifeEvents(userId, file, restoredAccounts.idOf, report, note);
    const byNameAlone = restoredAccounts.byNameAlone();
    if (byNameAlone) note('accounts', byNameAlone, msg('restore.sharedAccountName'));

    // Aggregated across accounts: one line per reason beats one line per account.
    let buried = 0;
    let repeated = 0;
    let unreachable = 0;
    // By file line, not name: two accounts may share one.
    for (const [i, acc] of (file.accounts ?? []).entries()) {
      const accountId = restoredAccounts.ids[i];
      if (!accountId) continue;
      await this.restoreHoldings(asset, accountId, acc, report);
      // Gravestones first, so they bury the file's own lines too.
      const graves = await this.restoreTombstones(accountId, acc, report);
      const dropped = await this.restoreTransactions(accountId, acc, categoryIdOf, graves, report);
      // After the lines: the bank sync counts a line stored after its balance as not yet in it.
      unreachable += await this.restoreBalances(accountId, acc, report);
      buried += dropped.buried;
      repeated += dropped.repeated;
      await this.restoreTrades(userId, asset, accountId, acc, report);
    }
    if (buried) note('transactions', buried, msg('restore.buriedTransaction'));
    if (repeated) note('transactions', repeated, msg('restore.repeatedFingerprint'));
    if (unreachable) note('balances', unreachable, outOfReach());

    await this.restoreDerived(userId, asset, file, report, note);
    if (unreadableCoins.size) note('assets', unreadableCoins.size, msg('restore.coinIdUnreadable'));
    return report;
  }

  /**
   * Provider keys from a sealed file, re-encrypted under this instance's key. Idempotent on
   * (user, provider); a provider this build does not offer is still written.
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
    // Only a sealed file carries this block; a plain one with it did not come from an export.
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
      const refusal = c.provider === 'enablebanking' ? bankKeyRefusal(c.label, c.secret) : null;
      if (refusal) {
        note('credentials', 1, msg(refusal));
        continue;
      }
      const columns = {
        ...this.secrets.encrypt(c.secret, secretContext.credential(userId, c.provider)),
        label: c.label ?? null,
        meta: jsonColumn(c.meta) ?? null,
      };
      const existing = await this.db.orm.public.Credential.where({
        userId,
        provider: c.provider,
      }).first();
      if (existing) {
        if (
          c.provider === 'enablebanking' &&
          isAnotherBankKey(this.secrets, existing, c.label, c.secret)
        ) {
          const accounts = await this.db.orm.public.Account.where({ userId }).all();
          await closeBankSessions(this.db, this.secrets, userId, bankSessionsOf(accounts));
        }
        await this.db.orm.public.Credential.where({ id: existing.id }).updateAll(columns);
      } else {
        await this.db.orm.public.Credential.create({ userId, provider: c.provider, ...columns });
        // New rows only, so a second restore reports nothing.
        report.restored.credentials++;
      }
    }
    if (nameless) note('credentials', nameless, msg('restore.namelessSecret'));
  }

  /** Questionnaire and preferences, each replaced whole: a half-merged palette is not the file's. */
  private async restoreUser(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const investorProfile = jsonColumn(file.investorProfile);
    const kept = (await this.db.orm.public.User.where({ id: userId }).select('preferences').first())
      ?.preferences as { notifications?: unknown } | null;
    const bounded = withoutNotifications(boundedPreferences(file.preferences, note));
    const base = bounded === null && kept?.notifications !== undefined ? {} : bounded;
    const preferences = jsonColumn(
      base && typeof base === 'object' && kept?.notifications !== undefined
        ? { ...base, notifications: kept.notifications }
        : base,
    );
    const offered = (list: readonly string[], v: unknown) =>
      v === undefined || v === null || list.includes(v as string) ? v : null;
    const avatarIcon = offered(AVATAR_ICONS, file.avatarIcon) as string | null | undefined;
    const avatarColor = offered(AVATAR_COLORS, file.avatarColor) as string | null | undefined;
    if (avatarIcon !== file.avatarIcon || avatarColor !== file.avatarColor)
      note('avatar', 0, msg('restore.unknownAvatar'));
    const data = present({ investorProfile, preferences, avatarIcon, avatarColor });
    if (Object.keys(data).length)
      await this.db.orm.public.User.where({ id: userId }).updateAll(data);

    if (file.investorProfile) report.restored.profile = 1;
    else if (file.schemaVersion !== 1) note('investorProfile', 0, msg('restore.noProfile'));
    if (file.preferences) report.restored.preferences = 1;
    else if (file.schemaVersion !== 1) note('preferences', 0, msg('restore.noPreferences'));

    const course = file.courseProgress;
    if (course && typeof course === 'object') {
      // Held to the course route's caps. A file from before the lessons has none: the browser
      // then converts the two maps.
      const row = {
        read: sanitizeRead(course.read),
        quiz: sanitizeQuiz(course.quiz),
        lessons: jsonColumn(sanitizeLessons(course.lessons)) ?? null,
      };
      await this.db.orm.public.CourseProgress.upsert({
        create: { userId, ...row },
        update: row,
        conflictOn: ['userId'],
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
      const parts = [row.note, row.contacts, row.papers, row.untracked];
      if (parts.some((part) => part.length > HAND_OVER_FIELD_MAX)) {
        note('handOver', 1, msg('restore.handOverTooLong'));
        return;
      }
      await this.db.orm.public.HandOver.upsert({
        create: { userId, ...row },
        update: row,
        conflictOn: ['userId'],
      });
      report.restored.handOver = 1;
    }
  }

  /** Rules, by category name; idempotent on (pattern, category) by lookup, there being no unique index. */
  private async restoreCategoryRules(
    userId: string,
    file: ImportableExport,
    categoryIdOf: (name: string, parentName?: string | null) => string | undefined,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const wanted = file.categoryRules ?? [];
    if (!wanted.length) return;
    const held = new Set(
      (await this.db.orm.public.CategoryRule.where({ userId }).all()).map(
        (r) => `${r.categoryId}|${r.pattern}`,
      ),
    );
    let orphans = 0;
    let pastCap = 0;
    let unreadable = 0;
    for (const raw of wanted) {
      // What the rules screen accepts, or Prisma refuses it part-way through a restore.
      const pattern = typeof raw.pattern === 'string' ? raw.pattern.trim() : '';
      if (
        !pattern ||
        pattern.length > RULE_PATTERN_MAX ||
        !Number.isInteger(raw.priority) ||
        raw.priority < 0 ||
        raw.priority > PRIORITY_MAX
      ) {
        unreadable++;
        continue;
      }
      const r = { ...raw, pattern };
      const categoryId = categoryIdOf(r.categoryName, r.categoryParentName);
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
      await this.db.orm.public.CategoryRule.create({
        userId,
        pattern: r.pattern,
        categoryId,
        priority: r.priority,
      });
      held.add(k);
      report.restored.categoryRules++;
    }
    if (orphans) note('categoryRules', orphans, msg('restore.ruleWithoutCategory'));
    if (unreadable) note('categoryRules', unreadable, msg('restore.ruleUnreadable'));
    if (pastCap) {
      note('categoryRules', pastCap, msgWith('restore.rulesPastCap', String(PERSONAL_RULES_MAX)));
    }
  }

  /**
   * Goals, idempotent on (kind, name), so a raised target survives. A funding account found
   * nowhere is dropped and counted rather than refusing the goal.
   */
  private async restoreGoals(
    userId: string,
    file: ImportableExport,
    accountIdOf: (name: string, line: unknown) => string | undefined,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const wanted = file.goals ?? [];
    if (!wanted.length) return;
    const existing = await this.db.orm.public.Goal.where({ userId }).all();
    const held = new Set(existing.map((g) => `${g.kind}|${g.name}`));
    // One goal per account, whatever a file says: the goals already there keep theirs.
    const claimed = new Set(existing.flatMap((g) => textList(g.accountIds)));
    let orphans = 0;
    for (const g of wanted) {
      if (!g.name || !g.kind) continue;
      const k = `${g.kind}|${g.name}`;
      if (held.has(k)) continue;
      const accountIds: string[] = [];
      for (const [i, name] of (g.accountNames ?? []).entries()) {
        const id = accountIdOf(name, g.accountLines?.[i]);
        if (!id) {
          orphans++;
          continue;
        }
        if (claimed.has(id)) continue;
        claimed.add(id);
        accountIds.push(id);
      }
      await this.db.orm.public.Goal.create({
        userId,
        kind: g.kind,
        name: g.name,
        icon: g.icon ?? null,
        targetAmount: decimalColumn(g.targetAmount),
        monthlyExpenses: decimalColumn(g.monthlyExpenses ?? null),
        monthsCovered: g.monthsCovered ?? null,
        horizonMonths: g.horizonMonths ?? null,
        contributionAmount: decimalColumn(g.contributionAmount ?? null),
        contributionFrequency: g.contributionFrequency ?? null,
        accountIds,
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
    accountIdOf: (name: string, line: unknown) => string | undefined,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    const wanted = file.lifeEvents ?? [];
    if (!wanted.length) return;
    const key = (type: string, day: string, text: string | null) => `${type}|${day}|${text ?? ''}`;
    const held = new Set(
      (await this.db.orm.public.LifeEvent.where({ userId }).all()).map((e) =>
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
      const accountId = e.accountName ? accountIdOf(e.accountName, e.accountLine) : undefined;
      if (e.accountName && !accountId) orphans++;
      await this.db.orm.public.LifeEvent.create({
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
      });
      held.add(k);
      report.restored.lifeEvents++;
    }
    if (unreadable) note('lifeEvents', unreadable, msg('restore.lifeEventUnreadable'));
    if (orphans) note('lifeEvents', orphans, msg('restore.lifeEventWithoutAccount'));
  }

  /**
   * Roots before children. Returns how an operation or a rule finds its category: by parent
   * and name, else, for an older file or a parent left out, the first of that name.
   */
  private async restoreCategories(
    userId: string,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<(name: string, parentName?: string | null) => string | undefined> {
    const { Category } = this.db.orm.public;
    const rows = await Category.where({ userId }).all();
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
    let pastCap = 0;
    let held = rows.length;
    for (const c of ordered) {
      const parentId = c.parentName ? (rootIdByName.get(c.parentName) ?? null) : null;
      if (c.parentName && !parentId) orphans++;
      const k = key(parentId ? c.parentName : null, c.name);
      if (idByKey.has(k)) continue;
      if (held >= CATEGORIES_MAX) {
        pastCap++;
        continue;
      }
      held++;
      // A key only if this build issued it, no row already holds it, and its level matches the
      // resolved parent; otherwise null, and `adoptSeedKeys` sets it from the name.
      const fromFile = typeof c.seedKey === 'string' && SEED_KEYS.has(c.seedKey) ? c.seedKey : null;
      const family = fromFile?.split('/')[0];
      const levelFits =
        fromFile === family
          ? parentId === null
          : parentId !== null && seedKeyById.get(parentId) === family;
      const seedKey = fromFile && levelFits && !keysTaken.has(fromFile) ? fromFile : null;
      if (seedKey) keysTaken.add(seedKey);
      const created = await Category.create({ userId, name: c.name, parentId, seedKey });
      seedKeyById.set(created.id, created.seedKey);
      idByKey.set(k, created.id);
      if (!idByName.has(c.name)) idByName.set(c.name, created.id);
      if (!parentId && !rootIdByName.has(c.name)) rootIdByName.set(c.name, created.id);
      report.restored.categories++;
    }
    if (orphans) note('categories', orphans, msg('restore.orphanParent'));
    if (pastCap) {
      note('categories', pastCap, msgWith('restore.categoriesPastCap', String(CATEGORIES_MAX)));
    }
    await adoptSeedKeys(this.db, userId);
    return (name, parentName) => idByKey.get(key(parentName ?? null, name)) ?? idByName.get(name);
  }

  /**
   * Accounts, then the loan-to-property links. Columns the file carries are refreshed.
   * Each database row is taken by at most one file line, in a fixed order, so two
   * `Livret A` stay two. A goal or loan naming a shared name lands on the first, and says so.
   */
  private async restoreAccounts(
    userId: string,
    file: ImportableExport,
    encryption: ImportEncryption,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<{
    idOf: (name: string, line: unknown) => string | undefined;
    byNameAlone: () => number;
    ids: Array<string | undefined>;
  }> {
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
    const sharedNames = new Set<string>();
    for (const acc of wanted) {
      if (!acc.name) continue;
      if (seenNames.has(acc.name)) sharedNames.add(acc.name);
      seenNames.add(acc.name);
    }

    // Read once, in a fixed order: a query per line took 38 s for 1 600 lines.
    type Queue = { rows: Account[]; at: number };
    const queues = new Map<string, Queue>();
    const queue = (key: string) =>
      queues.get(key) ?? queues.set(key, { rows: [], at: 0 }).get(key)!;
    /** The oldest account of each name already there, for a loan naming one the file does not carry. */
    const heldByName = new Map<string, string>();
    for (const c of await this.db.orm.public.Account.where({ userId })
      .orderBy([(a) => a.createdAt.asc(), (a) => a.id.asc()])
      .all()) {
      if (!heldByName.has(c.name)) heldByName.set(c.name, c.id);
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

    const replaced = new Set<string>();
    let oversized = 0;
    for (const acc of wanted) {
      if (!acc.name || !acc.type) {
        ids.push(undefined);
        continue;
      }
      const existing =
        (acc.institution !== undefined
          ? firstFree(JSON.stringify([acc.type, acc.name, acc.institution]))
          : undefined) ?? firstFree(JSON.stringify([acc.type, acc.name]));
      // A bank link rides only with the key that opened it, so only a sealed file writes one,
      // and a plain one leaves a link in place: nothing else could close its session after.
      const bankLink =
        encryption !== 'passphrase' &&
        [acc.connectorMeta, existing?.connectorMeta].some(
          (m) => (m as { provider?: unknown } | null | undefined)?.provider === 'enablebanking',
        );
      const sheetFits = detailsFit(acc.details);
      if (!sheetFits) oversized++;
      const columns = present({
        institution: acc.institution,
        currency: acc.currency,
        iban: acc.iban,
        bic: acc.bic,
        syncMode: bankLink ? undefined : acc.syncMode,
        connectorMeta: bankLink ? undefined : jsonColumn(acc.connectorMeta),
        archivedAt: dateColumn(acc.archivedAt),
        openedAt: dateColumn(acc.openedAt),
        costBasis: decimalColumn(acc.costBasis),
        contributionsEur: decimalColumn(acc.contributionsEur),
        contributionsStatedAt: dateColumn(acc.contributionsStatedAt),
        platformFeeAnnual: decimalColumn(acc.platformFeeAnnual),
        platformFeeAnnualPct: decimalColumn(acc.platformFeeAnnualPct),
        taxSocialPct: decimalColumn(acc.taxSocialPct),
        taxIncomePct: decimalColumn(acc.taxIncomePct),
        taxMaturedIncomePct: decimalColumn(acc.taxMaturedIncomePct),
        loanOriginalPrincipal: decimalColumn(acc.loanOriginalPrincipal),
        loanRatePct: decimalColumn(acc.loanRatePct),
        loanTermMonths: loanTermColumn(acc.loanTermMonths),
        realEstateKind: acc.realEstateKind,
        savingsProduct: acc.savingsProduct,
        inLetter: typeof acc.inLetter === 'boolean' ? acc.inLetter : undefined,
        areaSqm: acc.areaSqm,
        address: acc.address,
        builtYear: acc.builtYear,
        details: sheetFits ? jsonColumn(acc.details) : undefined,
      });

      let id: string;
      if (existing) {
        if (columns.connectorMeta !== undefined)
          for (const s of bankSessionsOf([existing])) replaced.add(s);
        if (Object.keys(columns).length) {
          await this.db.orm.public.Account.where({ id: existing.id }).updateAll(columns);
        }
        id = existing.id;
      } else {
        const created = await this.db.orm.public.Account.create({
          userId,
          name: acc.name,
          type: acc.type,
          ...columns,
        });
        id = created.id;
        report.restored.accounts++;
      }
      claimed.add(id);
      ids.push(id);
      if (!idByName.has(acc.name)) idByName.set(acc.name, id);
    }

    let byNameAlone = 0;
    /** The line a reference names when that line bears its name, else the first line of the name. */
    const idOf = (name: string, line: unknown): string | undefined => {
      if (typeof line === 'number' && wanted[line]?.name === name && ids[line]) return ids[line];
      if (sharedNames.has(name)) byNameAlone++;
      return idByName.get(name);
    };

    let unlinked = 0;
    for (const [i, acc] of wanted.entries()) {
      if (!acc.name || acc.linkedAccountName === undefined) continue;
      const id = ids[i];
      if (!id) continue;
      let linkedAccountId: string | null = null;
      if (acc.linkedAccountName !== null) {
        linkedAccountId =
          idOf(acc.linkedAccountName, acc.linkedAccountLine) ??
          heldByName.get(acc.linkedAccountName) ??
          null;
        if (!linkedAccountId) {
          unlinked++;
          continue;
        }
      }
      await this.db.orm.public.Account.where({ id }).updateAll({ linkedAccountId });
    }
    if (oversized) note('accounts', oversized, msg('restore.detailsTooLarge'));
    if (unlinked) note('accounts', unlinked, msg('restore.unknownLinkedAccount'));
    if (replaced.size) {
      const read = bankSessionsOf(await this.db.orm.public.Account.where({ userId }).all());
      const ended = [...replaced].filter((s) => !read.has(s));
      await closeBankSessions(this.db, this.secrets, userId, ended);
    }
    return { idOf, byNameAlone: () => byNameAlone, ids };
  }

  private async restoreHoldings(
    asset: AssetResolver,
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<void> {
    const wanted = acc.holdings ?? [];
    if (!wanted.length) return;
    const lines: { h: (typeof wanted)[number]; assetId: string }[] = [];
    for (const h of wanted) lines.push({ h, assetId: (await asset(h.asset)).id });
    const free = await this.db.orm.public.Holding.where({ accountId }).all();
    const day = (d: Date | string | null | undefined) =>
      d ? (typeof d === 'string' ? d.slice(0, 10) : ymd(d)) : '';
    const FIGURES = ['quantity', 'costBasis', 'feesTotal', 'entryDate'] as const;
    const held = free.map((r) => ({
      r,
      figures: {
        quantity: amountKey(r.quantity.toString()),
        costBasis: amountKey(r.costBasis?.toString()),
        feesTotal: amountKey(r.feesTotal?.toString()),
        entryDate: day(r.entryDate),
      },
    }));
    // One index per set of columns a line names, each list reversed so pop() is the first left.
    const indexes = new Map<string, Map<string, (typeof free)[number][]>>();
    const taken = new Set<string>();
    const keyOf = (assetId: string, figures: Record<string, string>, named: readonly string[]) =>
      JSON.stringify([assetId, ...named.map((c) => figures[c])]);
    const take = (assetId: string, figures: Record<string, string>, named: readonly string[]) => {
      let index = indexes.get(named.join());
      if (!index) {
        index = new Map();
        for (const row of [...held].reverse()) {
          const key = keyOf(row.r.assetId, row.figures, named);
          const rows = index.get(key);
          if (rows) rows.push(row.r);
          else index.set(key, [row.r]);
        }
        indexes.set(named.join(), index);
      }
      const rows = index.get(keyOf(assetId, figures, named));
      for (let row = rows?.pop(); row; row = rows!.pop()) {
        if (taken.has(row.id)) continue;
        taken.add(row.id);
        return row;
      }
      return undefined;
    };
    // A fund may hold several lines in one account: each first takes the line with its exact
    // figures, so none is overwritten by another, and what is left pairs in order, so a
    // figure corrected in the file updates its line. A column the file leaves out matches.
    const exact = lines.map(({ h, assetId }) => {
      const figures = {
        quantity: amountKey(h.quantity),
        costBasis: amountKey(h.costBasis),
        feesTotal: amountKey(h.feesTotal),
        entryDate: day(h.entryDate),
      };
      return take(
        assetId,
        figures,
        FIGURES.filter((c) => h[c] !== undefined),
      );
    });
    for (const [i, { h, assetId }] of lines.entries()) {
      const row = exact[i] ?? take(assetId, {}, []);
      // Absent means leave alone: an older file says nothing, and reading it as "alive" or
      // "entered today" would rewrite the line.
      const columns = present({
        quantity: decimalColumn(h.quantity),
        costBasis: decimalColumn(h.costBasis),
        feesTotal: decimalColumn(h.feesTotal),
        worthlessAt: dateColumn(h.worthlessAt),
        entryDate: dateColumn(h.entryDate),
      });
      if (row) {
        await this.db.orm.public.Holding.where({ id: row.id }).updateAll(columns);
      } else {
        await this.db.orm.public.Holding.create({
          accountId,
          assetId,
          ...columns,
          quantity: decimalColumn(h.quantity ?? '0'),
        });
        report.restored.holdings++;
      }
    }
  }

  private async restoreBalances(
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<number> {
    const all = acc.manualBalances ?? [];
    const rows = all.filter((b) => inReach(b.date));
    if (!rows.length) return all.length;
    const known = new Set(
      (await this.db.orm.public.ManualBalance.where({ accountId }).select('date').all()).map((b) =>
        ymd(b.date),
      ),
    );
    for (const b of rows) {
      const date = new Date(b.date);
      // Absent leaves it, null clears it, a value writes it.
      const changeKind = b.changeKind;
      const balance = decimalColumn(b.balance);
      await this.db.orm.public.ManualBalance.upsert({
        create: { accountId, date, balance, currency: b.currency, changeKind },
        update: { balance, currency: b.currency, changeKind },
        conflictOn: ['accountId', 'date'],
      });
      // New rows only, so a second restore reports nothing.
      if (!known.has(b.date.slice(0, 10))) {
        known.add(b.date.slice(0, 10));
        report.restored.balances++;
      }
    }
    return all.length - rows.length;
  }

  /** Gravestones, before the transactions they filter; returns every buried fingerprint. */
  private async restoreTombstones(
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<Set<string>> {
    const buried = new Set(
      (
        await this.db.orm.public.DeletedTransaction.where({ accountId }).select('dedupHash').all()
      ).map((d) => d.dedupHash),
    );
    for (const d of acc.deletedTransactions ?? []) {
      const deletedAt = new Date(d.deletedAt);
      await this.db.orm.public.DeletedTransaction.upsert({
        create: { accountId, dedupHash: d.dedupHash, deletedAt },
        update: { deletedAt },
        conflictOn: ['accountId', 'dedupHash'],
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
    categoryIdOf: (name: string, parentName?: string | null) => string | undefined,
    buried: Set<string>,
    report: ImportReport,
  ): Promise<{ buried: number; repeated: number }> {
    const all = (acc.transactions ?? []).map((t) => {
      const label = clip(t.label, TRANSACTION_LABEL_MAX_LENGTH);
      return {
        accountId,
        date: new Date(t.date),
        amount: decimalColumn(t.amount),
        currency: t.currency,
        label,
        type: t.type,
        fee: decimalColumn(t.fee ?? null),
        tax: decimalColumn(t.tax ?? null),
        note: t.note ?? null,
        // Recomputed: a stale stored fold would hide the row from search.
        searchText: transactionSearchText(label, t.note ?? null),
        source: t.source ?? null,
        categoryId: t.categoryName
          ? (categoryIdOf(t.categoryName, t.categoryParentName) ?? null)
          : null,
        // The file's fingerprint; recomputing a manual row's uuid would merge identical rows.
        dedupHash: t.dedupHash ?? dedupKey({ date: t.date, amount: t.amount, label }),
      };
    });
    const rows = all.filter((r) => !buried.has(r.dedupHash));
    // A fingerprint named twice lands once; count the difference.
    const repeated = rows.length - tally(rows.map((r) => r.dedupHash)).size;

    if (rows.length) {
      const { Transaction } = this.db.orm.public;
      const count = async () =>
        (await Transaction.where({ accountId }).aggregate((a) => ({ n: a.count() }))).n;
      const before = await count();
      await Transaction.createAndCount(rows, { onConflict: 'skip' });
      const after = await count();
      report.restored.transactions += after - before;
    }
    return { buried: all.length - rows.length, repeated };
  }

  /** Lots: each fingerprint is created only as often as the account is short of it. */
  private async restoreTrades(
    userId: string,
    asset: AssetResolver,
    accountId: string,
    acc: Partial<ExportedAccount>,
    report: ImportReport,
  ): Promise<void> {
    const wanted = acc.trades ?? [];
    if (!wanted.length) return;
    const held = await this.db.orm.public.Trade.where({ accountId }).all();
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
      const assetId = t.asset ? (await asset(t.asset)).id : null;
      await this.db.orm.public.Trade.create({
        userId,
        accountId,
        assetId,
        isin: t.isin,
        securityName: t.securityName,
        date: new Date(t.date),
        side: t.side,
        quantity: decimalColumn(t.quantity),
        unitPrice: decimalColumn(t.unitPrice),
        amount: decimalColumn(t.amount),
        fee: decimalColumn(t.fee),
        currency: t.currency,
        source: t.source,
      });
      report.restored.trades++;
    }
  }

  /** The three tables a `full` export adds; each lands on a unique index. */
  private async restoreDerived(
    userId: string,
    asset: AssetResolver,
    file: ImportableExport,
    report: ImportReport,
    note: (what: string, count: number, reason: string) => void,
  ): Promise<void> {
    if (!file.snapshots && !file.prices && !file.achievements) {
      if (file.schemaVersion !== 1)
        note('snapshots, prices, achievements', 0, msg('restore.personalFile'));
      return;
    }

    const snapshots = (file.snapshots ?? []).filter((s) => inReach(s.date));
    let unreachable = (file.snapshots ?? []).length - snapshots.length;
    if (unreachable) note('snapshots', unreachable, outOfReach());
    if (snapshots.length) {
      const known = new Set(
        (await this.db.orm.public.NetWorthSnapshot.where({ userId }).select('date').all()).map(
          (s) => ymd(s.date),
        ),
      );
      for (const s of snapshots) {
        const date = new Date(s.date);
        const row = {
          gross: decimalColumn(s.gross),
          liabilities: decimalColumn(s.liabilities),
          net: decimalColumn(s.net),
          breakdown: jsonColumn(s.breakdown),
        };
        await this.db.orm.public.NetWorthSnapshot.upsert({
          create: { userId, date, ...row },
          update: row,
          conflictOn: ['userId', 'date'],
        });
        if (!known.has(s.date.slice(0, 10))) {
          known.add(s.date.slice(0, 10));
          report.restored.snapshots++;
        }
      }
    }

    unreachable = 0;
    for (const series of file.prices ?? []) {
      const points = series.points.filter((p) => inReach(p.date));
      unreachable += series.points.length - points.length;
      if (!points.length) continue;
      const { id: assetId } = await asset(series.asset);
      const written = await this.db.orm.public.PriceHistory.createAndCount(
        points.map((p) => ({
          assetId,
          // Midnight, as every live quote is: an instant would be a day of its own in the walk.
          date: startOfUtcDay(new Date(p.date)),
          price: decimalColumn(p.price),
          currency: p.currency,
        })),
        { onConflict: 'skip' },
      );
      report.restored.prices += written;
    }
    if (unreachable) note('prices', unreachable, outOfReach());

    const achievements = file.achievements ?? [];
    if (achievements.length) {
      const known = new Set(
        (await this.db.orm.public.UserAchievement.where({ userId }).select('key').all()).map(
          (a) => a.key,
        ),
      );
      for (const a of achievements) {
        const row = {
          unlockedAt: new Date(a.unlockedAt),
          seenAt: a.seenAt ? new Date(a.seenAt) : null,
        };
        await this.db.orm.public.UserAchievement.upsert({
          create: { userId, key: a.key, ...row },
          update: row,
          conflictOn: ['userId', 'key'],
        });
        if (!known.has(a.key)) {
          known.add(a.key);
          report.restored.achievements++;
        }
      }
    }
  }

  /**
   * Finds or creates each asset the file names, by the first of its ISIN, coin, contract or
   * kind and ticker it carries. The reader's assets are read once: a query per line scanned
   * them all on every line, and a large file paid that thousands of times.
   */
  private async assetResolver(
    userId: string,
    unreadableCoins: Set<unknown>,
  ): Promise<AssetResolver> {
    const byKey = new Map<string, Asset>();
    const index = (a: Asset) => {
      for (const k of [
        a.isin && `isin:${a.isin}`,
        a.coingeckoId && `coin:${a.coingeckoId}`,
        a.contract && `contract:${a.contract}`,
        !a.contract && JSON.stringify([a.kind, a.ticker ?? null]),
      ])
        if (k && !byKey.has(k)) byKey.set(k, a);
    };
    (
      await this.db.orm.public.Asset.where({ userId })
        .orderBy([(a) => a.createdAt.asc(), (a) => a.id.asc()])
        .all()
    ).forEach(index);

    return async (a) => {
      const contract = typeof a.contract === 'string' ? a.contract : null;
      const coingeckoId =
        typeof a.coingeckoId === 'string' && COIN_ID.test(a.coingeckoId) ? a.coingeckoId : null;
      if (a.coingeckoId != null && !coingeckoId) unreadableCoins.add(a.coingeckoId);
      const key = a.isin
        ? `isin:${a.isin}`
        : coingeckoId
          ? `coin:${coingeckoId}`
          : contract
            ? `contract:${contract}`
            : JSON.stringify([a.kind, a.ticker ?? null]);
      const existing = byKey.get(key);
      if (existing) {
        // The TER is not in the identity: the file's wins.
        if (a.ter !== undefined && amountKey(a.ter) !== amountKey(existing.ter?.toString())) {
          const data = { ter: decimalColumn(a.ter) };
          Object.assign(
            existing,
            await this.db.orm.public.Asset.where({ id: existing.id }).updateFirst(data),
          );
        }
        return existing;
      }
      const created = await this.db.orm.public.Asset.create({
        userId,
        kind: a.kind,
        isin: a.isin,
        ticker: a.ticker,
        coingeckoId,
        contract,
        name: a.name,
        currency: a.currency,
        ter: decimalColumn(a.ter ?? null),
      });
      index(created);
      return created;
    };
  }
}

const knownPrecision = (p: unknown) =>
  p == null || (DATE_PRECISIONS as readonly unknown[]).includes(p);

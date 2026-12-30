import { beforeAll, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BadRequestException,
  UnauthorizedException,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { Decimal } from 'decimal.js';
import {
  ACCOUNT_TYPES,
  accountAssetClass,
  dedupKey,
  LIFE_EVENT_NOTE_MAX,
  TRANSACTION_LABEL_MAX_LENGTH,
  transactionSearchText,
} from '@badlen/shared';
import { BigNumber } from '@prisma/orm-postgres/runtime';
import { emptyDatabase, type ModelName, type TestDatabase } from '../common/test-db';
import { runWithLocale } from '../common/request-locale';
import { sources } from '../common/sources';
import { ACCOUNT_DETAILS_MAX_LENGTH, CreateAccountDto } from '../accounts/dto';
import type { SnapshotsService } from '../accounts/snapshots.service';
import { DataIoController } from './data-io.controller';
import { ExportRequestDto } from './dto';
import {
  DataIoService,
  EXPORT_SCOPES,
  READABLE_VERSIONS,
  type DataExport,
} from './data-io.service';
import type { WipeService } from './wipe.service';
import { BackupCryptoService, isEncryptedBackup } from '../crypto/backup-crypto.service';
import type { SecretCryptoService } from '../crypto/secret-crypto.service';
import type { AchievementsService } from '../achievements/achievements.service';
import type { AuthUser } from '../auth/decorators';
import { isNonExpense } from '../categories/default-taxonomy';
import { CATEGORIES_MAX, PERSONAL_RULES_MAX } from '../categories/categories.service';
import { HAND_OVER_FIELD_MAX } from '@badlen/shared';

const MINE = 'user-mine';
const THEIRS = 'user-theirs';

/**
 * The third collaborator of the controller, which nothing in this file reaches: an
 * export and a restore never erase anything. What the erasure does is proved in
 * wipe.service.test.ts and against a real database in common/tenant-isolation.live.test.ts,
 * so leaving it unreachable here keeps a wrong call to it a crash rather than a pass.
 */
const noWipe = null as unknown as WipeService;

/** The point a restore takes: an export that reached for it would be a write. */
const noSnapshots = null as unknown as SnapshotsService;

/**
 * A stand-in for the column cipher, reversible so the round trip is readable in the
 * fixture: what goes into a column as `enc(x)` comes back out as `x`. A ciphertext this
 * key cannot open throws, which is exactly what a regenerated SECRET_ENCRYPTION_KEY does
 * to a real row and is the case the export has to count rather than swallow.
 */
const columnCipher = {
  encrypt: (plain: string) => ({ ciphertext: `enc(${plain})`, iv: 'iv', authTag: 'tag' }),
  decrypt: ({ ciphertext }: { ciphertext: string }) => {
    const m = /^enc\((.*)\)$/s.exec(ciphertext);
    if (!m) throw new Error('this key does not open that ciphertext');
    return m[1]!;
  },
} as unknown as SecretCryptoService;

/**
 * The real envelope, not a double: argon2id and AES-GCM as they ship. A test that sealed
 * with a fake would prove nothing about whether a wrong passphrase is caught.
 */
const backupCrypto = new BackupCryptoService();

/** Two stored secrets of the fixture reader, and one row no key of this instance opens. */
const CREDENTIALS = [
  {
    id: 'cred-coingecko',
    userId: MINE,
    provider: 'coingecko',
    label: 'CoinGecko demo',
    ciphertext: 'enc(CG-DEMO-9f2a)',
    iv: 'iv',
    authTag: 'tag',
    meta: { hint: '9f2a' },
  },
  {
    id: 'cred-btc',
    userId: MINE,
    provider: 'btc_address',
    label: 'Grimoire',
    ciphertext: 'enc(bc1qhaddockmoulesfrites0000)',
    iv: 'iv',
    authTag: 'tag',
    meta: { hint: '0000' },
  },
  {
    id: 'cred-lost',
    userId: MINE,
    provider: 'moralis',
    label: 'Moralis',
    // Written under a SECRET_ENCRYPTION_KEY this instance no longer has.
    ciphertext: 'ZmFudG9tZQ==',
    iv: 'iv',
    authTag: 'tag',
    meta: null,
  },
  {
    id: 'cred-theirs',
    userId: THEIRS,
    provider: 'coingecko',
    label: 'Not mine',
    ciphertext: 'enc(NOT-MINE)',
    iv: 'iv',
    authTag: 'tag',
    meta: null,
  },
];

const ASSET_ETF = {
  id: 'asset-etf',
  userId: MINE,
  kind: 'etf',
  isin: 'ZZMAPMONDE17',
  ticker: 'MAPM',
  coingeckoId: null,
  name: 'Mappemonde Actions',
  currency: 'EUR',
  ter: '0.2000',
};
const ASSET_BTC = {
  id: 'asset-btc',
  userId: MINE,
  kind: 'crypto',
  isin: null,
  ticker: 'BTC',
  coingeckoId: 'bitcoin',
  name: 'Bitcoin',
  currency: 'EUR',
  ter: null,
};
// Held by nobody in this fixture: it exists only to prove the price scoping filters.
const ASSET_ORPHAN = { ...ASSET_ETF, id: 'asset-orphan', userId: THEIRS, name: 'Someone else' };
/**
 * The reader's own, reached by neither a held line nor a lot. Until version 4 an asset
 * travelled only inside the holdings and the trades that named it, so this one, the TER
 * somebody typed into it by hand and its whole price series were in no file at all, and
 * no `skipped` line said so.
 */
const ASSET_UNTOUCHED = {
  id: 'asset-untouched',
  userId: MINE,
  kind: 'fund',
  isin: 'ZZWORLDETF13',
  ticker: null,
  coingeckoId: null,
  name: 'Fund sold last year',
  currency: 'EUR',
  ter: '1.7500',
};
const ASSETS = [ASSET_ETF, ASSET_BTC, ASSET_UNTOUCHED, ASSET_ORPHAN];

/**
 * One goal per reader, so the export is asked to name only its own and to resolve the
 * accounts funding it by name rather than by id.
 */
const GOALS = [
  {
    userId: MINE,
    kind: 'cushion',
    name: 'cushion',
    icon: null,
    targetAmount: '9000.00',
    monthlyExpenses: '1500.00',
    monthsCovered: 6,
    horizonMonths: null,
    contributionAmount: null,
    contributionFrequency: null,
    // The second id belongs to nothing in this fixture: a goal naming an account that
    // has since gone must not put an unresolvable name in the file.
    accountIds: ['acc-pea', 'acc-disparu'],
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
  },
  {
    userId: THEIRS,
    kind: 'project',
    name: 'Le voisin part en vacances',
    icon: 'Umbrella',
    targetAmount: '3000.00',
    monthlyExpenses: null,
    monthsCovered: null,
    horizonMonths: 10,
    contributionAmount: '250.00',
    contributionFrequency: 'month',
    accountIds: [],
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
  },
];

const ACCOUNTS = [
  {
    id: 'acc-pea',
    userId: MINE,
    name: 'PEA',
    type: 'pea',
    institution: 'Banque du Toucan',
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: null,
    openedAt: new Date('2019-04-01T00:00:00.000Z'),
    costBasis: null,
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    createdAt: new Date('2019-04-01T00:00:00.000Z'),
    holdings: [
      {
        id: 'h1',
        asset: ASSET_ETF,
        quantity: '12.5',
        costBasis: '1234.56',
        feesTotal: '18.40',
      },
    ],
    manualBalances: [],
    transactions: [
      {
        id: 't1',
        date: new Date('2024-03-02T00:00:00.000Z'),
        amount: '-500.00',
        currency: 'EUR',
        label: 'Versement',
        type: 'transfer',
        fee: '1.50',
        tax: '0.30',
        categoryId: 'cat-epargne',
        source: null,
        dedupHash: 'manual:1d9a0c3e-6f52-4f27-8b7b-0a41f2b6d5c1',
      },
    ],
    // A line the user deleted: the row is gone, this gravestone is all that is left of it.
    deletedTransactions: [
      {
        id: 'd1',
        dedupHash: '2024-02-01|-19.9|abonnement',
        deletedAt: new Date('2024-04-05T10:00:00.000Z'),
      },
      {
        id: 'd2',
        dedupHash: 'manual:5f0c4f6e-2b4a-4a1b-9f0e-0f1c2d3e4a5b',
        deletedAt: new Date('2024-04-06T10:00:00.000Z'),
      },
    ],
    trades: [
      {
        id: 'tr1',
        asset: ASSET_ETF,
        isin: 'ZZMAPMONDE17',
        securityName: 'Mappemonde Actions',
        date: new Date('2024-03-02T00:00:00.000Z'),
        side: 'buy',
        quantity: '6.00000000',
        unitPrice: '82.4100',
        amount: '494.46',
        fee: '1.95',
        currency: 'EUR',
        source: 'manual',
      },
    ],
  },
  {
    id: 'acc-maison',
    userId: MINE,
    name: 'Maison',
    type: 'real_estate',
    institution: null,
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: null,
    openedAt: new Date('2021-06-15T00:00:00.000Z'),
    costBasis: '310000.00',
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    realEstateKind: 'residence_principale',
    areaSqm: 92,
    address: '12 rue des Lilas',
    builtYear: 1974,
    details: { dpe: 'D' },
    createdAt: new Date('2021-06-15T00:00:00.000Z'),
    holdings: [],
    manualBalances: [
      {
        id: 'b1',
        date: new Date('2024-01-01T00:00:00.000Z'),
        balance: '325000.00',
        currency: 'EUR',
      },
    ],
    transactions: [],
    deletedTransactions: [],
    trades: [
      // Asset-less lot (a fully sold line keeps only its ISIN), plus a crypto lot whose
      // asset is reachable through a trade and nothing else.
      // Stamped at noon, and not by accident: nothing in the schema pins these columns
      // to midnight, and a lot at 12:00, written there by an importer, is ordinary. An
      // export that cuts every date to ten characters brings it back twelve hours early on
      // every restore, without a count anywhere moving.
      {
        id: 'tr2',
        asset: ASSET_BTC,
        isin: null,
        securityName: 'Bitcoin',
        date: new Date('2023-11-04T12:00:00.000Z'),
        side: 'buy',
        quantity: '0.05000000',
        unitPrice: '31000.00000000',
        amount: '1550.00',
        fee: null,
        currency: 'EUR',
        source: 'manual',
      },
    ],
  },
  {
    id: 'acc-pret',
    userId: MINE,
    name: 'Pret immobilier',
    type: 'loan',
    institution: 'Banque Colibri',
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: new Date('2025-02-01T09:30:00.000Z'),
    openedAt: new Date('2021-06-15T00:00:00.000Z'),
    costBasis: null,
    loanOriginalPrincipal: '240000.00',
    loanRatePct: '1.2500',
    loanTermMonths: 300,
    linkedAccountId: 'acc-maison',
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    // An hour after the house: the export orders accounts by creation alone, and a tie
    // would leave the order of the two to the database.
    createdAt: new Date('2021-06-15T01:00:00.000Z'),
    holdings: [],
    manualBalances: [],
    transactions: [],
    deletedTransactions: [],
    trades: [],
  },
  // Never reachable: a different user's account.
  {
    id: 'acc-theirs',
    userId: THEIRS,
    name: 'Compte du voisin',
    type: 'checking',
    institution: null,
    currency: 'EUR',
    syncMode: 'manual',
    connectorMeta: null,
    archivedAt: null,
    openedAt: null,
    costBasis: null,
    loanOriginalPrincipal: null,
    loanRatePct: null,
    loanTermMonths: null,
    linkedAccountId: null,
    realEstateKind: null,
    areaSqm: null,
    address: null,
    builtYear: null,
    details: null,
    createdAt: new Date('2020-01-01T00:00:00.000Z'),
    holdings: [{ id: 'h9', asset: ASSET_ORPHAN, quantity: '3', costBasis: null, feesTotal: null }],
    manualBalances: [],
    transactions: [],
    deletedTransactions: [],
    trades: [],
  },
];

const PRICES = [
  {
    assetId: 'asset-etf',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: '82.4100',
    currency: 'EUR',
  },
  {
    assetId: 'asset-etf',
    date: new Date('2024-03-02T00:00:00.000Z'),
    price: '82.9000',
    currency: 'EUR',
  },
  // Filed in pence, the way Yahoo quotes London. No total reads it, because every
  // statement that values something filters on VALUATION_CURRENCY; the export is the one
  // read that does not, so this row has to come back in the file all the same.
  {
    assetId: 'asset-etf',
    date: new Date('2024-03-02T00:00:00.000Z'),
    price: '7053.0000',
    currency: 'GBp',
  },
  {
    assetId: 'asset-btc',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: '58000.00000000',
    currency: 'EUR',
  },
  // The series of the fund nothing points at. It has to come back too.
  {
    assetId: 'asset-untouched',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: '112.3400',
    currency: 'EUR',
  },
  // Belongs to the other user's asset: must never surface.
  {
    assetId: 'asset-orphan',
    date: new Date('2024-03-01T00:00:00.000Z'),
    price: '1.0000',
    currency: 'EUR',
  },
];

/**
 * The fixture above, in the database, for both readers: "another user's rows never
 * appear" is then proven by the query and not by the database happening to hold nothing
 * else.
 */
async function seedFixture({ seed }: TestDatabase): Promise<void> {
  await seed('User', [
    {
      id: MINE,
      email: 'mine@example.test',
      username: 'mine',
      passwordHash: 'x',
      investorProfile: { birthYear: 1986, homeowner: true },
      preferences: {
        palette: 'foret',
        theme: 'dark',
        privacyMode: false,
        notifications: { active: true, target: 'http://192.168.1.10:8090/badlen-bill' },
      },
    },
    { id: THEIRS, email: 'theirs@example.test', username: 'theirs', passwordHash: 'x' },
  ]);
  await seed('Category', [
    // Renamed by the reader from `Épargne et placements` and `Épargne bancaire`,
    // which is why they still carry those keys: the name is theirs, the key says
    // which category of the shipped tree it is. `Épargne et placements` is one of
    // the two families the whole product treats as movement and not as spending,
    // so this pair is exactly what a backup must not lose.
    {
      id: 'cat-epargne',
      userId: MINE,
      name: 'Epargne',
      parentId: null,
      seedKey: 'epargne-et-placements',
    },
    {
      id: 'cat-livret',
      userId: MINE,
      name: 'Livret A',
      parentId: 'cat-epargne',
      seedKey: 'epargne-et-placements/epargne-bancaire',
    },
    { id: 'cat-theirs', userId: THEIRS, name: 'Courses', parentId: null, seedKey: null },
  ]);
  await seed('CategoryRule', [
    { userId: MINE, pattern: 'boulangerie zola', categoryId: 'cat-livret', priority: 5 },
    // Points at a category the export cannot name: another user's. Dropped.
    { userId: MINE, pattern: 'orpheline', categoryId: 'cat-theirs', priority: 0 },
    { userId: THEIRS, pattern: 'chez le voisin', categoryId: 'cat-theirs', priority: 1 },
  ]);
  await seed('CourseProgress', [
    {
      userId: MINE,
      read: { 'les-bases': [0, 1] },
      quiz: { 'les-bases': { '0': [1] } },
    },
  ]);
  await seed('HandOver', [
    {
      userId: MINE,
      note: 'Rien ne presse.',
      contacts: '',
      papers: 'Classeur bleu.',
      untracked: '',
      showAmounts: false,
    },
  ]);
  await seed('Asset', ASSETS);
  await seed(
    'Account',
    ACCOUNTS.map(
      ({
        holdings: _h,
        manualBalances: _b,
        transactions: _t,
        deletedTransactions: _d,
        trades: _l,
        ...a
      }) => a,
    ),
  );
  await seed(
    'Holding',
    ACCOUNTS.flatMap((a) =>
      a.holdings.map(({ asset, ...h }) => ({ ...h, accountId: a.id, assetId: asset.id })),
    ),
  );
  await seed(
    'ManualBalance',
    ACCOUNTS.flatMap((a) => a.manualBalances.map((b) => ({ ...b, accountId: a.id }))),
  );
  await seed(
    'Transaction',
    ACCOUNTS.flatMap((a) =>
      a.transactions.map((t) => ({
        ...t,
        accountId: a.id,
        searchText: transactionSearchText(t.label, null),
      })),
    ),
  );
  await seed(
    'DeletedTransaction',
    ACCOUNTS.flatMap((a) => a.deletedTransactions.map((d) => ({ ...d, accountId: a.id }))),
  );
  await seed(
    'Trade',
    ACCOUNTS.flatMap((a) =>
      a.trades.map(({ asset, ...t }) => ({
        ...t,
        userId: a.userId,
        accountId: a.id,
        assetId: asset.id,
      })),
    ),
  );
  await seed('Goal', GOALS);
  await seed('LifeEvent', [
    {
      userId: MINE,
      type: 'family.marriage',
      note: 'Camille',
      startsOn: new Date('2019-07-13T00:00:00.000Z'),
      precision: 'day',
      approximate: false,
      endsOn: null,
      endPrecision: null,
      accountId: null,
      onCharts: true,
    },
    { userId: THEIRS, type: 'family.pacs', note: 'x', startsOn: new Date(0) },
  ]);
  await seed('NetWorthSnapshot', [
    {
      userId: MINE,
      date: new Date('2024-03-01T00:00:00.000Z'),
      gross: '336234.56',
      liabilities: '210000.00',
      net: '126234.56',
      breakdown: { immobilier: '325000.00' },
    },
    {
      userId: THEIRS,
      date: new Date('2024-03-01T00:00:00.000Z'),
      gross: '1.00',
      liabilities: '0.00',
      net: '1.00',
      breakdown: null,
    },
  ]);
  await seed('UserAchievement', [
    {
      userId: MINE,
      key: 'data_exported',
      unlockedAt: new Date('2024-02-01T08:00:00.000Z'),
      seenAt: null,
    },
    {
      userId: THEIRS,
      key: 'first_account',
      unlockedAt: new Date('2024-02-01T08:00:00.000Z'),
      seenAt: null,
    },
  ]);
  await seed('PriceHistory', PRICES);
  await seed('Credential', CREDENTIALS);
}

/** The statements the client sent that name a table. */
const sentTo = (db: TestDatabase, table: string) =>
  db.statements().filter((text) => text.includes(`"${table}"`));

/** The rows the client wrote to a table, each statement short of the columns it reads back. */
const writtenTo = (db: TestDatabase, table: string) =>
  db
    .statements()
    .filter((text) => new RegExp(`^(INSERT INTO|UPDATE) "public"\\."${table}" `).test(text))
    .map((text) => text.split(' RETURNING ')[0]!);

async function makeService() {
  const db = await emptyDatabase();
  await seedFixture(db);
  const service = new DataIoService(db.db, columnCipher, backupCrypto);
  return { service, db };
}

const DERIVED_KEYS = ['snapshots', 'prices', 'achievements'] as const;

describe('DataIoService.export', () => {
  it('carries what is lost forever in both scopes', async () => {
    const { service } = await makeService();
    for (const scope of ['personal', 'full'] as const) {
      const out = await service.export(MINE, scope);

      expect(out.schemaVersion).toBe(4);
      expect(out.scope).toBe(scope);
      expect(out.investorProfile).toEqual({ birthYear: 1986, homeowner: true });
      expect(out.preferences).toEqual({
        palette: 'foret',
        theme: 'dark',
        privacyMode: false,
      });
      expect(out.categories).toEqual([
        { name: 'Epargne', parentName: null, seedKey: 'epargne-et-placements' },
        {
          name: 'Livret A',
          parentName: 'Epargne',
          seedKey: 'epargne-et-placements/epargne-bancaire',
        },
      ]);
      expect(out.accounts.map((a) => a.name)).toEqual(['PEA', 'Maison', 'Pret immobilier']);
    }
  });

  it('asks the lines and the operations of one day in a fixed order', async () => {
    const { service, db } = await makeService();
    // Written in the reverse of the order asked for, so a read that asked for none would
    // hand them back as they were written. The fixture's own line and operation were
    // written today, after all of these.
    await db.seed('Holding', [
      {
        id: 'h-late',
        accountId: 'acc-pea',
        assetId: 'asset-etf',
        quantity: '3',
        createdAt: new Date('2024-01-02T00:00:00.000Z'),
      },
      {
        id: 'h-b',
        accountId: 'acc-pea',
        assetId: 'asset-etf',
        quantity: '2',
        createdAt: new Date('2024-01-01T00:00:00.000Z'),
      },
      {
        id: 'h-a',
        accountId: 'acc-pea',
        assetId: 'asset-etf',
        quantity: '1',
        createdAt: new Date('2024-01-01T00:00:00.000Z'),
      },
    ]);
    const sameDay = (id: string, label: string, createdAt: string) => ({
      id,
      accountId: 'acc-pea',
      date: new Date('2024-03-02T00:00:00.000Z'),
      amount: '-1.00',
      label,
      searchText: label.toLowerCase(),
      dedupHash: `manual:${id}`,
      createdAt: new Date(createdAt),
    });
    await db.seed('Transaction', [
      sameDay('t-late', 'Second', '2024-03-03T10:00:00.000Z'),
      sameDay('t-b', 'Premier b', '2024-03-03T09:00:00.000Z'),
      sameDay('t-a', 'Premier a', '2024-03-03T09:00:00.000Z'),
    ]);

    const out = await service.export(MINE, 'personal');
    const pea = out.accounts.find((a) => a.name === 'PEA')!;
    expect(pea.holdings.map((h) => h.quantity)).toEqual(['1', '2', '3', '12.5']);
    expect(pea.transactions.map((t) => t.label)).toEqual([
      'Premier a',
      'Premier b',
      'Second',
      'Versement',
    ]);
  });

  it('exports the hand-entered account columns, the property link included', async () => {
    const { service } = await makeService();
    const out = await service.export(MINE, 'personal');

    const house = out.accounts.find((a) => a.name === 'Maison')!;
    expect(house.realEstateKind).toBe('residence_principale');
    expect(house.areaSqm).toBe(92);
    expect(house.address).toBe('12 rue des Lilas');
    expect(house.builtYear).toBe(1974);
    expect(house.details).toEqual({ dpe: 'D' });
    expect(house.openedAt).toBe('2021-06-15');
    expect(house.costBasis).toBe('310000');

    const pret = out.accounts.find((a) => a.name === 'Pret immobilier')!;
    // An id would mean nothing to a restore: the link travels as the account's name.
    expect(pret.linkedAccountName).toBe('Maison');
    expect(pret.loanOriginalPrincipal).toBe('240000');
    expect(pret.loanRatePct).toBe('1.25');
    expect(pret.loanTermMonths).toBe(300);
    expect(pret.archivedAt).toBe('2025-02-01T09:30:00.000Z');
  });

  it('exports trades under their account, amounts as strings', async () => {
    const { service } = await makeService();
    const out = await service.export(MINE, 'personal');

    const trades = out.accounts.find((a) => a.name === 'PEA')!.trades;
    expect(trades).toEqual([
      {
        asset: {
          kind: 'etf',
          isin: 'ZZMAPMONDE17',
          ticker: 'MAPM',
          coingeckoId: null,
          contract: null,
          name: 'Mappemonde Actions',
          currency: 'EUR',
          ter: '0.2',
        },
        isin: 'ZZMAPMONDE17',
        securityName: 'Mappemonde Actions',
        date: '2024-03-02',
        side: 'buy',
        quantity: '6',
        unitPrice: '82.41',
        amount: '494.46',
        fee: '1.95',
        currency: 'EUR',
        source: 'manual',
      },
    ]);
    // Never through Number(): the string keeps every decimal the column holds.
    for (const v of [trades[0].quantity, trades[0].unitPrice, trades[0].amount]) {
      expect(typeof v).toBe('string');
    }
  });

  it('carries the deletions in personal: nothing recomputes a removal', async () => {
    const { service } = await makeService();
    for (const scope of ['personal', 'full'] as const) {
      const out = await service.export(MINE, scope);
      const pea = out.accounts.find((a) => a.name === 'PEA')!;
      expect(pea.deletedTransactions).toEqual([
        { dedupHash: '2024-02-01|-19.9|abonnement', deletedAt: '2024-04-05T10:00:00.000Z' },
        {
          dedupHash: 'manual:5f0c4f6e-2b4a-4a1b-9f0e-0f1c2d3e4a5b',
          deletedAt: '2024-04-06T10:00:00.000Z',
        },
      ]);
      // An account nobody deleted anything on carries the key, empty.
      expect(out.accounts.find((a) => a.name === 'Maison')!.deletedTransactions).toEqual([]);
    }
  });

  it('leaves every recomputable table out of personal', async () => {
    const { service, db } = await makeService();
    const out = await service.export(MINE, 'personal');

    for (const key of DERIVED_KEYS) {
      expect(key in out).toBe(false);
      expect(out[key]).toBeUndefined();
    }
    // Absent, not merely empty: the queries are not even run.
    for (const table of ['NetWorthSnapshot', 'UserAchievement', 'PriceHistory']) {
      expect(sentTo(db, table), table).toEqual([]);
    }
  });

  it('adds the recomputable tables in full, and only those', async () => {
    const { service } = await makeService();
    const personal = await service.export(MINE, 'personal');
    const full = await service.export(MINE, 'full');

    expect(
      Object.keys(full)
        .filter((k) => !(k in personal))
        .sort(),
    ).toEqual(['achievements', 'prices', 'snapshots']);
    expect(full.accounts).toEqual(personal.accounts);
    expect(full.snapshots).toEqual([
      {
        date: '2024-03-01',
        gross: '336234.56',
        liabilities: '210000',
        net: '126234.56',
        breakdown: { immobilier: '325000.00' },
      },
    ]);
    expect(full.achievements).toEqual([
      { key: 'data_exported', unlockedAt: '2024-02-01T08:00:00.000Z', seenAt: null },
    ]);
  });

  it("limits prices to this reader's assets, and carries the ones nothing points at", async () => {
    const { service } = await makeService();
    const out = await service.export(MINE, 'full');

    // Asked for by the reader's asset list rather than gathered from the lines and lots
    // that reach one: `asset-untouched` is reached by neither, so a list gathered that way
    // leaves its series in no file at all. `asset-orphan` belongs to somebody else and
    // still is not here.
    expect(out.prices!.map((p) => p.asset.name).sort()).toEqual([
      'Bitcoin',
      'Fund sold last year',
      'Mappemonde Actions',
    ]);
    // Bitcoin is held by no holding: it is reachable only through a trade.
    expect(out.prices!.find((p) => p.asset.coingeckoId === 'bitcoin')!.points).toEqual([
      { date: '2024-03-01', price: '58000', currency: 'EUR' },
    ]);
    // The export orders a series by day alone, so the two quotes of 2 March, one per
    // currency, are put in an order of their own here.
    const mapm = out.prices!.find((p) => p.asset.ticker === 'MAPM')!.points;
    expect(mapm.map((p) => p.date)).toEqual(['2024-03-01', '2024-03-02', '2024-03-02']);
    expect([...mapm].sort((a, b) => a.currency.localeCompare(b.currency))).toEqual([
      { date: '2024-03-01', price: '82.41', currency: 'EUR' },
      { date: '2024-03-02', price: '82.9', currency: 'EUR' },
      { date: '2024-03-02', price: '7053', currency: 'GBp' },
    ]);
  });

  it('carries a price filed in a currency no total reads, and says which one', async () => {
    const { service, db } = await makeService();
    const out = await service.export(MINE, 'full');

    // The query asks for assets, never for a currency. Every other read of the table
    // names VALUATION_CURRENCY; this one is the exception valuation-currency.ts records,
    // because a backup that dropped a pence row would lose a figure no source can be
    // asked for again once the line is gone.
    const [priceRead, ...more] = sentTo(db, 'PriceHistory');
    expect(more).toEqual([]);
    expect(priceRead!.slice(priceRead!.indexOf(' WHERE '))).not.toContain('"currency"');

    const points = out.prices!.find((p) => p.asset.ticker === 'MAPM')!.points;
    expect(points.filter((p) => p.currency !== 'EUR')).toEqual([
      { date: '2024-03-02', price: '7053', currency: 'GBp' },
    ]);
    // Written as the source stated it: upper-casing "GBp" to "GBP" would turn pence into
    // pounds, so the file keeps the case and the restore does not touch it either.
    expect(JSON.stringify(out)).toContain('"GBp"');
  });

  it("never lets another user's rows into the payload", async () => {
    const { service } = await makeService();
    const out = await service.export(MINE, 'full');
    const serialised = JSON.stringify(out);

    for (const trace of ['Compte du voisin', 'Someone else', 'asset-orphan', 'Courses', THEIRS]) {
      expect(serialised).not.toContain(trace);
    }
    expect(out.snapshots).toHaveLength(1);
    expect(out.achievements).toHaveLength(1);
  });

  it('scopes prices per reader rather than per table', async () => {
    const { service } = await makeService();
    // The same PriceHistory table, seen from the other side: each reader gets their own
    // assets and nothing more, which is the whole point of the filter.
    const out = await service.export(THEIRS, 'full');
    expect(out.prices!.map((p) => p.asset.name)).toEqual(['Someone else']);
    expect(out.prices![0]!.points).toEqual([{ date: '2024-03-01', price: '1', currency: 'EUR' }]);
    expect(JSON.stringify(out)).not.toContain('Mappemonde');
  });
});

describe('DataIoController.export', () => {
  async function makeController() {
    const { service } = await makeService();
    const achievements = { record: vi.fn().mockResolvedValue(undefined) };
    // Spied rather than replaced: the route's own cases above read a real export out of
    // it, and what a refusal has to prove is that this method was never reached.
    const exported = vi.spyOn(service, 'export');
    const controller = new DataIoController(
      service,
      noWipe,
      achievements as unknown as AchievementsService,
      noSnapshots,
      {} as never,
    );
    return { controller, achievements, exported };
  }

  const user = { id: MINE } as AuthUser;

  it('honours scope=personal, which has to be asked for by name', async () => {
    const { controller } = await makeController();
    const out = (await controller.export(user, 'personal')) as DataExport;
    expect(out.scope).toBe('personal');
    for (const key of DERIVED_KEYS) expect(key in out).toBe(false);
  });

  // A scope nobody typed is a scope nobody chose, and of the two ways to be wrong,
  // carrying the derived tables is the one that loses nothing. An empty `?scope=` names
  // nothing either, and is read as unspoken exactly as `GET /dashboard` reads one.
  it.each([undefined, '', 'full'])('takes an unspoken scope on full: %p', async (scope) => {
    const { controller } = await makeController();
    const out = (await controller.export(user, scope)) as DataExport;
    expect(out.scope).toBe('full');
    for (const key of DERIVED_KEYS) expect(key in out).toBe(true);
  });

  /**
   * The refusal that matters more here than on the other two routes of this family: read
   * as a fallback to `full`, a scope this route cannot honour answers a request for part
   * of the reader's data with all of it.
   *
   * The file states its own scope, so the answer says `full` and is the only thing that
   * says so: `personel` misspelt and a deliberate `full` come back byte for byte
   * identical. Nothing is lost, which is the argument for a fallback; something is given,
   * which is what that argument leaves out.
   *
   * What comes back is described rather than merely type-checked, so the failure says
   * what a reader would have been handed instead of saying that no exception was raised:
   * put the fallback back and this reads "a full export, carrying snapshots, prices,
   * achievements" where it wanted "refused". And the service is asked for nothing at all
   * a 400 handed back after the whole export was read and thrown away is not a
   * refusal, it is a refusal-shaped answer to a request that was served.
   */
  it.each(['FULL', 'PERSONAL', 'Personal', 'personel', 'everything', 'personal ', 'all', '1'])(
    'refuses scope=%p rather than exporting everything',
    async (scope) => {
      const { controller, exported } = await makeController();
      const outcome = await controller
        .export(user, scope)
        .then((data) => data as DataExport)
        .catch((e: unknown) => e);
      const served =
        outcome instanceof BadRequestException
          ? 'refused'
          : `a ${(outcome as DataExport).scope} export, carrying ` +
            DERIVED_KEYS.filter((key) => key in (outcome as DataExport)).join(', ');
      expect(served, scope).toBe('refused');
      expect(exported, scope).not.toHaveBeenCalled();
      // It names what is accepted, from the list the POST's own decorator is built from.
      for (const accepted of EXPORT_SCOPES) {
        expect((outcome as BadRequestException).message, accepted).toContain(accepted);
      }
    },
  );

  // And the achievement is not recorded either: a refused export is not a backup taken.
  it('records nothing when the scope is refused', async () => {
    const { controller, achievements } = await makeController();
    await expect(controller.export(user, 'everything')).rejects.toThrow(BadRequestException);
    expect(achievements.record).not.toHaveBeenCalled();
  });

  it('records the backup achievement whatever the scope', async () => {
    const { controller, achievements } = await makeController();
    await controller.export(user, 'full');
    expect(achievements.record).toHaveBeenCalledWith(MINE, 'data_exported');
  });
});

/**
 * The POST takes its scope through a DTO where the GET takes it raw off the query string,
 * and the two used to answer a misspelt one differently for it: refused here, read as
 * `full` there. They now refuse the same words off the same list, `EXPORT_SCOPES`, and
 * these cases are the half of that held by the schema.
 *
 * The pipe is the one main.ts installs, options and all, so what is refused here is what a
 * request is refused, not what a hand-rolled validator would have refused.
 */
describe('DataIoController.exportWithPassphrase, the scope', () => {
  async function throughPipe(payload: object) {
    let refused: string[] = [];
    const pipe = new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors: ValidationError[]) => {
        refused = errors.map((e) => e.property).sort();
        return new BadRequestException(refused);
      },
    });
    const body = (await pipe
      .transform(payload, { type: 'body', metatype: ExportRequestDto })
      .catch(() => null)) as ExportRequestDto | null;
    return { refused, body };
  }

  const user = { id: MINE } as AuthUser;

  // Every one of these is refused on the GET too, asserted above, except the empty
  // string: on a query string an empty value is a parameter naming nothing, and in a
  // body it is a value somebody put there.
  it.each(['', 'FULL', 'PERSONAL', 'everything', 'personal ', '1'])(
    'refuses scope=%p rather than falling back to full',
    async (scope) => {
      const { refused, body } = await throughPipe({ scope });
      expect(refused).toEqual(['scope']);
      expect(body).toBeNull();
    },
  );

  it.each([{}, { scope: null }])(
    'takes an unspoken scope the way the GET takes it, on full: %p',
    async (payload) => {
      const { service } = await makeService();
      const achievements = { record: vi.fn().mockResolvedValue(undefined) };
      const controller = new DataIoController(
        service,
        noWipe,
        achievements as unknown as AchievementsService,
        noSnapshots,
        {} as never,
      );
      const { refused, body } = await throughPipe(payload);
      expect(refused).toEqual([]);
      const out = (await controller.exportWithPassphrase(user, body!)) as DataExport;
      expect(out.scope).toBe('full');
    },
  );

  it('seals provider keys only for whoever shows the password', async () => {
    const { service } = await makeService();
    const exported = vi.spyOn(service, 'export');
    const requireOwner = vi.fn((_id: string, password: string) =>
      password === 'the-password'
        ? Promise.resolve()
        : Promise.reject(new UnauthorizedException('wrong')),
    );
    const controller = new DataIoController(
      service,
      noWipe,
      { record: vi.fn().mockResolvedValue(undefined) } as unknown as AchievementsService,
      noSnapshots,
      { requireOwner } as never,
    );
    const passphrase = 'a long enough passphrase';
    for (const password of [undefined, 'guess']) {
      const { body } = await throughPipe({ passphrase, password });
      await expect(controller.exportWithPassphrase(user, body!)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    }
    expect(exported).not.toHaveBeenCalled();
    const { body } = await throughPipe({ passphrase, password: 'the-password', code: '123456' });
    await controller.exportWithPassphrase(user, body!);
    expect(requireOwner).toHaveBeenLastCalledWith(MINE, 'the-password', {
      code: '123456',
      recoveryCode: undefined,
    });
    expect(exported).toHaveBeenCalledOnce();
  });

  it('takes personal by its name, and full by its own', async () => {
    const { service } = await makeService();
    const achievements = { record: vi.fn().mockResolvedValue(undefined) };
    const controller = new DataIoController(
      service,
      noWipe,
      achievements as unknown as AchievementsService,
      noSnapshots,
      {} as never,
    );
    for (const scope of ['personal', 'full'] as const) {
      const { refused, body } = await throughPipe({ scope });
      expect(refused).toEqual([]);
      const out = (await controller.exportWithPassphrase(user, body!)) as DataExport;
      expect(out.scope).toBe(scope);
    }
  });
});

/* --------------------------------------------------------------- restoring, */

/** The tables a restore writes, by the name the old rows of this file went by. */
const LANDED = {
  user: 'User',
  courseProgress: 'CourseProgress',
  handOver: 'HandOver',
  category: 'Category',
  categoryRule: 'CategoryRule',
  account: 'Account',
  asset: 'Asset',
  holding: 'Holding',
  manualBalance: 'ManualBalance',
  transaction: 'Transaction',
  deletedTransaction: 'DeletedTransaction',
  trade: 'Trade',
  netWorthSnapshot: 'NetWorthSnapshot',
  priceHistory: 'PriceHistory',
  userAchievement: 'UserAchievement',
  credential: 'Credential',
  goal: 'Goal',
  lifeEvent: 'LifeEvent',
} as const satisfies Record<string, ModelName>;

type Row = Record<string, unknown>;

/** Every row of a table as the client reads it, a Decimal column as the text it prints. */
async function readTable({ db }: TestDatabase, model: ModelName): Promise<Row[]> {
  const table = db.orm.public[model] as unknown as {
    orderBy(by: (row: { id: { asc(): unknown } }) => unknown): { all(): Promise<Row[]> };
  };
  const read = await table.orderBy((r) => r.id.asc()).all();
  return read.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, BigNumber.isBigNumber(v) ? v.toString() : v]),
    ),
  );
}

/**
 * The reader a restore lands on, and nothing else: their row in an emptied database. The
 * unique indexes the restore leans on (accountId+date, accountId+dedupHash, the same on
 * the gravestones, userId+date, userId+key, assetId+date+currency) are the schema's own
 * here, so an idempotence claim is answered by the index and not by the fixture happening
 * to hold nothing.
 */
async function landing() {
  const db = await emptyDatabase();
  await db.seed('User', [
    { id: MINE, email: 'mine@example.test', username: 'mine', passwordHash: 'x' },
  ]);
  const service = new DataIoService(db.db, columnCipher, backupCrypto);
  /** What a reader would find in every table the restore writes. */
  const rows = async () => {
    const tables = await Promise.all(
      Object.entries(LANDED).map(async ([name, model]) => [name, await readTable(db, model)]),
    );
    return Object.fromEntries(tables) as Record<keyof typeof LANDED, Row[]>;
  };
  /** Row counts per table, which is what "a second restore changes nothing" means. */
  const census = async () =>
    Object.fromEntries(Object.entries(await rows()).map(([name, table]) => [name, table.length]));
  return { db, service, rows, census };
}

/**
 * A restore, read in English. Its reasons follow the language of the request like every
 * other sentence the API puts in front of a reader, so the tests below pin one language
 * rather than whichever one happens to be the default.
 */
function restore(service: DataIoService, file: unknown) {
  return runWithLocale('en', () => service.import(MINE, file as never));
}

/**
 * The files a reader would have on disk: real exports of the fixture above, taken once
 * before the first test, since taking one empties the database a restore lands in.
 */
const exported = new Map<'personal' | 'full', DataExport>();
beforeAll(async () => {
  const { service } = await makeService();
  for (const scope of ['personal', 'full'] as const) {
    exported.set(scope, await service.export(MINE, scope));
  }
});

/** A copy of one, for a test to edit. */
async function exportedFile(scope: 'personal' | 'full'): Promise<DataExport> {
  return Promise.resolve(structuredClone(exported.get(scope)!));
}

/**
 * The seed key across a backup, which is the one place a rename can still cost the
 * reader something.
 *
 * A key survives a rename in the database, which is the whole point of the column, but a
 * backup is a fresh start: the wipe takes every category away and the restore writes them
 * again from the file. If the file does not carry the key, all the catch-up has on
 * arrival is the shape under each parent, and it needs two of the branch's children to
 * call that proof. A family the reader renamed and whose children they renamed too leaves
 * nothing to read, so it came back as an ordinary category, and for one of the two
 * families that are moves rather than spending, that means their own transfers started
 * counting as spending, with nothing on screen to say so.
 *
 * The key travels in the file now. These pin the round trip end to end: a real export of
 * a renamed non-expense family, restored into an empty database, and the exclusion still
 * answering on the other side.
 */
describe('the seed key across a backup', () => {
  it('travels in the file and comes back after a wipe', async () => {
    const file = await exportedFile('personal');
    // `Frais professionnels` is the hard case and it is added to the file by hand
    // because the fixture has no room for it: it is the one parent the tree gives no
    // children, so no shape under it can ever say what it was. Renamed, the file is its
    // only chance of coming back as itself instead of as a stranger the catch-up then
    // duplicates.
    file.categories = [
      ...file.categories,
      { name: 'Notes de frais', parentName: null, seedKey: 'frais-professionnels' },
    ];

    const { service, rows } = await landing();
    await restore(service, file);

    const byName = new Map((await rows()).category.map((c) => [c.name as string, c]));
    expect([...byName.keys()].sort()).toEqual(['Epargne', 'Livret A', 'Notes de frais']);
    expect(byName.get('Epargne')!.seedKey).toBe('epargne-et-placements');
    expect(byName.get('Livret A')!.seedKey).toBe('epargne-et-placements/epargne-bancaire');
    expect(byName.get('Notes de frais')!.seedKey).toBe('frais-professionnels');

    // And the answer that matters: the renamed family is still money moved and not spent,
    // which is what every screen reading `isNonExpense` decides on.
    expect(isNonExpense(byName.get('Epargne') as never)).toBe(true);
    expect(isNonExpense(byName.get('Notes de frais') as never)).toBe(false);
  });

  it('writes the names the file carries, whatever language the request is in', async () => {
    // A tree seeded in English, restored by a reader whose interface is in French. A
    // category is the reader's data from the day it was seeded, and the seeding is the
    // only place its language is decided, so a restore puts back the words the file
    // holds and translates none of them -- in either direction.
    const file = await exportedFile('personal');
    file.categories = [
      ...file.categories,
      { name: 'Housing', parentName: null, seedKey: 'logement' },
      { name: 'Energy', parentName: 'Housing', seedKey: 'logement/energie' },
    ];

    const { service, rows } = await landing();
    await runWithLocale('fr', () => service.import(MINE, file as never));

    const byName = new Map((await rows()).category.map((c) => [c.name as string, c]));
    expect([...byName.keys()].sort()).toEqual(['Energy', 'Epargne', 'Housing', 'Livret A']);
    expect(byName.get('Housing')!.seedKey).toBe('logement');
    expect(byName.get('Energy')!.seedKey).toBe('logement/energie');
  });

  it('restores an older file exactly as before, by name and the catch-up alone', async () => {
    // A backup taken before the key travelled. It has to keep working untouched, which
    // is the condition this addition was accepted on: the format's version does not move.
    const older = await exportedFile('personal');
    const file = {
      ...older,
      categories: older.categories.map((c) => ({ name: c.name, parentName: c.parentName })),
    };

    const { service, rows } = await landing();
    const report = await restore(service, file);

    expect(report.schemaVersion).toBe(4);
    // The names came back, and no key with them: `Epargne` is not what the tree calls
    // that family, and the one child under it, `Livret A`, is not a name of the tree
    // either, so there is no shape for the catch-up to read and it assigns nothing. This
    // is the loss the file now carries the key to avoid, kept here as what an old backup
    // still does: restore it, do not refuse it.
    const byName = new Map((await rows()).category.map((c) => [c.name as string, c]));
    expect([...byName.keys()].sort()).toEqual(['Epargne', 'Livret A']);
    expect(byName.get('Epargne')!.seedKey ?? null).toBeNull();
    expect(isNonExpense(byName.get('Epargne') as never)).toBe(false);
  });

  it('drops a key the tree does not carry and lets the catch-up name the row', async () => {
    // A backup older than a taxonomy migration, or one edited by hand: the file is
    // readable and the product says so. Writing such a key would be permanent: no screen
    // shows one, and nothing re-judges a row that has one, so `logement` would stay
    // unclaimed for ever and the next catch-up would build a second `Logement` beside
    // the reader's.
    const { service, rows } = await landing();
    await restore(service, {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope: 'personal',
      categories: [
        { name: 'Logement', parentName: null, seedKey: 'logement-ancien' },
        { name: 'Cave à vin', parentName: null, seedKey: 'pas-dans-l-arbre' },
      ],
    });

    const byName = new Map((await rows()).category.map((c) => [c.name as string, c]));
    // Restored, not refused, and the catch-up gave the row the key the tree really has.
    expect(byName.get('Logement')!.seedKey).toBe('logement');
    // And a category of the reader's own stays theirs: nothing in the tree answers for it.
    expect(byName.get('Cave à vin')!.seedKey).toBeNull();
  });

  it('drops a key that names a place the row is not in', async () => {
    // A key names a place in the tree, not just a row, and the same reasoning that
    // refuses a key the tree never handed out refuses one at the wrong storey. A root
    // carrying a child's key would answer for itself everywhere, since nothing hangs
    // above it to be asked: `Mes retraits` would leave the reader's spending for good
    // and nothing would have decided that. And a child under a parent of another family
    // is reachable without editing a file: merging two backups leaves `Ma house`
    // keyless because the key is taken, while its child still asks for `logement/energie`.
    const { service, rows } = await landing();
    await restore(service, {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope: 'personal',
      categories: [
        {
          name: 'Mes retraits',
          parentName: null,
          seedKey: 'mouvements-internes/retrait-d-especes',
        },
        { name: 'Ma maison', parentName: null },
        { name: 'Énergie', parentName: 'Ma maison', seedKey: 'logement/energie' },
      ],
    });

    // Restored, not refused: the rows arrive without a key, exactly as one from a backup
    // older than the column does, and the catch-up is free to judge them by name or shape.
    const byName = new Map((await rows()).category.map((c) => [c.name as string, c]));
    expect([...byName.keys()].sort()).toEqual(['Ma maison', 'Mes retraits', 'Énergie']);
    expect(byName.get('Mes retraits')!.seedKey).toBeNull();
    expect(isNonExpense(byName.get('Mes retraits') as never)).toBe(false);
    expect(byName.get('Énergie')!.seedKey).toBeNull();
  });

  it('keeps a key whose parent carries its family', async () => {
    const { service, rows } = await landing();
    await restore(service, {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope: 'personal',
      categories: [
        { name: 'Habitation', parentName: null, seedKey: 'logement' },
        { name: 'Chauffage', parentName: 'Habitation', seedKey: 'logement/energie' },
      ],
    });

    const byName = new Map((await rows()).category.map((c) => [c.name as string, c]));
    expect(byName.get('Habitation')!.seedKey).toBe('logement');
    expect(byName.get('Chauffage')!.seedKey).toBe('logement/energie');
  });

  it('leaves a restored row keyless when the account already holds that key', async () => {
    // Two backups merged into one account. `@@unique([userId, seedKey])` binds one key to
    // one row, so the second file cannot have it: the row still arrives, under its own
    // name and without a key, and the restore does not answer a 500 over a column the
    // reader never typed.
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    const second = {
      schemaVersion: 4,
      exportedAt: new Date().toISOString(),
      scope: 'personal',
      categories: [{ name: 'Mes placements', parentName: null, seedKey: 'epargne-et-placements' }],
    };
    const report = await restore(service, second);

    expect(report.restored.categories).toBe(1);
    expect((await rows()).category.find((c) => c.name === 'Mes placements')!.seedKey).toBeNull();
    expect((await rows()).category.find((c) => c.name === 'Epargne')!.seedKey).toBe(
      'epargne-et-placements',
    );
  });
});

describe('DataIoService.import, the version', () => {
  it.each([5, 0, -1, 2.5, '2', null, {}])('refuses a file at version %p', async (version) => {
    const { service, census } = await landing();
    const file = { ...(await exportedFile('personal')), schemaVersion: version };
    await expect(restore(service, file as never)).rejects.toThrow(/version/i);
    // Refused whole: not one row of it landed.
    expect(Object.values(await census()).filter((n) => n > 1)).toEqual([]);
  });

  it('refuses something that is not an export at all', async () => {
    const { service } = await landing();
    await expect(restore(service, { accounts: [] })).rejects.toThrow(/Badlen/);
  });

  it('reads a version 1 file, and says what that format never carried', async () => {
    const { db, service, rows } = await landing();
    // The oldest shape the build still reads, two widenings back: the same keys as a
    // version 3 export, minus every one added since.
    const two = await exportedFile('personal');
    const file = {
      schemaVersion: 1,
      exportedAt: two.exportedAt,
      scope: 'personal',
      categories: two.categories,
      accounts: two.accounts.map((a) => ({
        name: a.name,
        type: a.type,
        institution: a.institution,
        currency: a.currency,
        syncMode: a.syncMode,
        connectorMeta: a.connectorMeta,
        holdings: a.holdings,
        manualBalances: a.manualBalances,
        transactions: a.transactions,
      })),
    };

    const report = await restore(service, file);

    expect(report.schemaVersion).toBe(1);
    expect(report.restored.accounts).toBe(3);
    expect(report.restored.transactions).toBe(1);
    expect(report.restored.trades).toBe(0);
    expect(report.restored.profile).toBe(0);
    // Said, not silent: one line explaining why the counts above are short.
    expect(report.skipped.map((s) => s.what)).toContain('file');
    expect(report.skipped.find((s) => s.what === 'file')!.reason).toMatch(/version 1/i);
    // And the columns that format knows nothing about are left alone rather than blanked.
    const house = (await rows()).account.find((a) => a.name === 'Maison')!;
    expect(house.realEstateKind).toBeNull();
    expect(house.areaSqm).toBeNull();
    // Null is also what a blanking writes, so the writes are read as well: none names them.
    const accountWrites = writtenTo(db, 'Account');
    expect(accountWrites.length).toBeGreaterThan(0);
    expect(accountWrites.filter((w) => /"realEstateKind"|"areaSqm"/.test(w))).toEqual([]);
  });
});

/**
 * The one door left, once every DTO refused a JSON number.
 *
 * This route takes no DTO. `ImportBody` is an interface, so the global pipe has no
 * decorator metadata to run and nothing is validated beyond the version: the `string` in
 * `DataExport` says what an export writes, never what a hand-edited file holds. It is
 * also the widest door of the lot, since one file reaches fourteen Decimal columns at
 * once, and decimal.js, which every one of them is written through, takes a number
 * without a word.
 */
describe('DataIoService.import, an amount written as a JSON number', () => {
  /** The first account of the file that actually carries the collection wanted. */
  const carrying = <K extends 'holdings' | 'manualBalances' | 'transactions' | 'trades'>(
    file: DataExport,
    what: K,
  ): DataExport['accounts'][number][K] => {
    const found = file.accounts.find((a) => (a[what] ?? []).length > 0);
    if (!found) throw new Error(`the fixture carries no ${what}`);
    return found[what];
  };

  /** Where a number can be buried, one per collection the file carries. */
  const BURIED: ReadonlyArray<readonly [string, (file: DataExport) => void, string]> = [
    ['an account', (f) => void (f.accounts[0]!.costBasis = 1000 as never), 'accounts.costBasis'],
    [
      'a held line',
      (f) => void (carrying(f, 'holdings')[0]!.quantity = 6 as never),
      'accounts.holdings.quantity',
    ],
    [
      'the TER of a fund',
      (f) => void (carrying(f, 'holdings')[0]!.asset.ter = 0.2 as never),
      'accounts.holdings.asset.ter',
    ],
    [
      'a dated balance',
      (f) => void (carrying(f, 'manualBalances')[0]!.balance = 4200.5 as never),
      'accounts.manualBalances.balance',
    ],
    [
      'an operation',
      (f) => void (carrying(f, 'transactions')[0]!.amount = -12.34 as never),
      'accounts.transactions.amount',
    ],
    [
      'a buy lot',
      (f) => void (carrying(f, 'trades')[0]!.unitPrice = 82.41 as never),
      'accounts.trades.unitPrice',
    ],
    ['a net-worth point', (f) => void (f.snapshots![0]!.net = 51000 as never), 'snapshots.net'],
    [
      'a market price',
      (f) => void (f.prices![0]!.points[0]!.price = 82.41 as never),
      'prices.points.price',
    ],
  ];

  it.each(BURIED)('refuses a file carrying one on %s', async (_what, bury, field) => {
    const { service, census } = await landing();
    const file = await exportedFile('full');
    bury(file);
    await expect(restore(service, file)).rejects.toThrow(field);
    // Whole, and before a single row: a report saying one operation was dropped would
    // let the other nine hundred land rounded.
    expect(Object.values(await census()).filter((n) => n > 1)).toEqual([]);
  });

  it('says so in the reader own language, and names where to put the quotes back', async () => {
    const { service } = await landing();
    const file = await exportedFile('personal');
    carrying(file, 'manualBalances')[0]!.balance = 4200.5 as never;
    await expect(runWithLocale('fr', () => service.import(MINE, file as never))).rejects.toThrow(
      /nombre JSON/,
    );
    await expect(restore(service, file)).rejects.toThrow(
      /JSON number.*accounts\.manualBalances\.balance/s,
    );
  });

  it('lets the file it was exported from through untouched', async () => {
    // The other half of every refusal: the guard has to be quiet on a real export, or it
    // would be a restore nobody can run.
    const { service } = await landing();
    await expect(restore(service, await exportedFile('full'))).resolves.toBeTruthy();
  });

  it('watches every Decimal column an export can reach', async () => {
    // The list in data-io.service.ts is written by hand, so this reads the schema and
    // fails on a Decimal column that travels in an export and is not watched. Without
    // it, the next money column added would be restored unguarded and nothing would say.
    const schema = readFileSync(join(__dirname, '..', '..', 'prisma', 'schema.prisma'), 'utf8');
    const decimals = new Map<string, string[]>();
    let model = '';
    for (const line of schema.split('\n')) {
      const opened = /^model (\w+) \{/.exec(line);
      if (opened) model = opened[1]!;
      const field = /^\s*(\w+)\s+Decimal\b/.exec(line);
      if (model && field) decimals.set(model, [...(decimals.get(model) ?? []), field[1]!]);
    }
    expect(decimals.size).toBeGreaterThan(5);

    // Which table each watched path writes to, stated here rather than guessed from the
    // path: `accounts.holdings.asset.ter` is an Asset column reached through a holding.
    const watched: Record<string, string[]> = {
      Goal: ['targetAmount', 'monthlyExpenses', 'contributionAmount'],
      Account: [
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
      Asset: ['ter'],
      Holding: ['quantity', 'costBasis', 'feesTotal'],
      ManualBalance: ['balance'],
      Transaction: ['amount', 'fee', 'tax'],
      Trade: ['quantity', 'unitPrice', 'amount', 'fee'],
      NetWorthSnapshot: ['gross', 'liabilities', 'net'],
      PriceHistory: ['price'],
    };
    const unguarded = [...decimals].flatMap(([table, fields]) =>
      fields.filter((f) => !watched[table]?.includes(f)).map((f) => `${table}.${f}`),
    );
    expect(unguarded).toEqual([]);

    // And the source really carries the paths this claims to have checked.
    const source = readFileSync(join(__dirname, 'data-io.service.ts'), 'utf8');
    for (const [table, fields] of Object.entries(watched)) {
      for (const field of fields) {
        expect(`${table}.${field} :: ${source.includes(`'${field}'`)}`).toBe(
          `${table}.${field} :: true`,
        );
      }
    }
  });
});

describe('DataIoService.import, what it restores', () => {
  it('puts back everything the export writes, and reports every table', async () => {
    const { service, rows } = await landing();
    const report = await restore(service, await exportedFile('full'));

    expect(report).toMatchObject({
      schemaVersion: 4,
      scope: 'full',
      restored: {
        profile: 1,
        preferences: 1,
        courseProgress: 1,
        handOver: 1,
        categories: 2,
        categoryRules: 1,
        accounts: 3,
        holdings: 1,
        balances: 1,
        transactions: 1,
        trades: 2,
        tombstones: 2,
        snapshots: 1,
        prices: 5,
        achievements: 1,
        lifeEvents: 1,
      },
    });
    expect((await rows()).lifeEvent[0]).toMatchObject({ type: 'family.marriage', note: 'Camille' });
    // The only remarks are the two every plain restore carries: what no export ever
    // holds, and what this one does not hold because it arrived unsealed.
    expect(report.skipped.map((s) => s.what)).toEqual(['apiKeys', 'secondFactor', 'credentials']);
    expect(report.encryption).toBe('none');
  });

  /**
   * A goal is hand-stated and derived from nothing, so a backup that dropped it would
   * lose it for good. The accounts funding it travel by name, which is the one thing
   * that can fail to resolve on the way back.
   */
  it('puts back the goals, with the accounts that fund them named rather than numbered', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');

    expect(file.goals).toEqual([
      {
        kind: 'cushion',
        name: 'cushion',
        icon: null,
        targetAmount: '9000',
        monthlyExpenses: '1500',
        monthsCovered: 6,
        horizonMonths: null,
        contributionAmount: null,
        contributionFrequency: null,
        // The second id of the fixture points at no account, so it reaches no name.
        accountNames: ['PEA'],
        accountLines: [file.accounts.findIndex((a) => a.name === 'PEA')],
      },
    ]);

    const report = await restore(service, file);
    expect(report.restored.goals).toBe(1);
    const goal = (await rows()).goal[0]!;
    expect(goal).toMatchObject({ kind: 'cushion', name: 'cushion', monthsCovered: 6 });
    expect(goal.accountIds).toEqual([(await rows()).account.find((a) => a.name === 'PEA')!.id]);
  });

  // This door writes rows without LifeEventDto: a note that is an object reached Prisma, and
  // its whole `data` the journal.
  it('restores only the life events the form itself would take', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('full');
    const good = file.lifeEvents![0]!;
    file.lifeEvents = [
      { ...good, note: { prenom: 'Inès' } as never },
      { ...good, note: 'x'.repeat(LIFE_EVENT_NOTE_MAX + 1) },
      { ...good, precision: 'century' },
      { ...good, endPrecision: 'century' },
      { ...good, endsOn: '2019-07-12' },
      { ...good, type: 'family.someday', note: 'Un type à venir' },
    ];

    const report = await restore(service, file);
    expect((await rows()).lifeEvent.map((e) => e.type)).toEqual(['family.someday']);
    expect(report.skipped).toContainEqual(
      expect.objectContaining({ what: 'lifeEvents', count: 5 }),
    );
  });

  it('restores a goal one of whose accounts is gone, and says so', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.goals![0]!.accountNames = ['PEA', 'Compte fantome'];

    const report = await restore(service, file);
    expect(report.restored.goals).toBe(1);
    expect((await rows()).goal[0]!.accountIds).toHaveLength(1);
    expect(report.skipped).toContainEqual({
      what: 'goals',
      count: 1,
      reason:
        'An account funding a goal and present in neither the file nor the database: the goal ' +
        'is restored without it.',
    });
  });

  /**
   * The rule the whole feature rests on, held at the one door that does not go through
   * GoalsService: a hand-edited file naming the same account under two goals must not
   * come back as two goals both counting it.
   */
  it('does not let a tampered file link one account to two goals', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.goals!.push({
      kind: 'project',
      name: 'Vacances',
      icon: 'Umbrella',
      targetAmount: '3000.00',
      monthlyExpenses: null,
      monthsCovered: null,
      horizonMonths: 10,
      contributionAmount: null,
      contributionFrequency: null,
      accountNames: ['PEA'],
    });

    await restore(service, file);
    const linked = (await rows()).goal.flatMap((g) => g.accountIds as string[]);
    expect(linked).toHaveLength(1);
    expect(new Set(linked).size).toBe(1);
  });

  it('leaves an account to the goal already funded by it, even under another name', async () => {
    const { db, service, rows } = await landing();
    const file = await exportedFile('personal');
    await restore(service, file);
    await db.db.orm.public.Goal.where({ userId: MINE }).updateAll({ name: 'Renamed since' });

    await restore(service, file);
    expect((await rows()).goal).toHaveLength(2);
    expect((await rows()).goal.flatMap((g) => g.accountIds as string[])).toHaveLength(1);
  });

  it('restores the questionnaire and the display preferences, which nothing recomputes', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    expect((await rows()).user[0]!.investorProfile).toEqual({ birthYear: 1986, homeowner: true });
    expect((await rows()).user[0]!.preferences).toEqual({
      palette: 'foret',
      theme: 'dark',
      privacyMode: false,
    });
  });

  it('leaves the notification settings out of the file and out of a restore', async () => {
    const { db, service, rows } = await landing();
    const own = { active: true, target: 'http://192.168.1.10:8090/mine' };
    await db.db.orm.public.User.where({ id: MINE }).updateAll({
      preferences: { theme: 'light', notifications: own },
    });
    const file = await exportedFile('personal');
    expect(file.preferences).not.toHaveProperty('notifications');

    file.preferences = {
      theme: 'dark',
      notifications: { active: true, target: 'http://other.lan/x' },
    };
    await restore(service, file);
    expect((await rows()).user[0]!.preferences).toEqual({ theme: 'dark', notifications: own });

    file.preferences = null as never;
    await restore(service, file);
    expect((await rows()).user[0]!.preferences).toEqual({ notifications: own });
  });

  it('drops a preference past the bounds the settings route keeps', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.preferences = {
      theme: 'dark',
      dismissedSuggestions: Array.from({ length: 600 }, (_, i) => `tx${i}`),
    };
    const report = await restore(service, file);
    expect((await rows()).user[0]!.preferences).toEqual({ theme: 'dark' });
    expect(report.skipped.find((s) => s.what === 'preferences')).toMatchObject({ count: 1 });
  });

  it('puts an avatar value no longer offered back to the default, and says so', async () => {
    const { service, rows } = await landing();
    const file = { ...(await exportedFile('personal')), avatarIcon: 'Cat', avatarColor: 'livret' };
    const report = await restore(service, file);

    expect((await rows()).user[0]).toMatchObject({ avatarIcon: 'Cat', avatarColor: null });
    expect(report.skipped.map((s) => s.what)).toContain('avatar');
  });

  it('restores the category tree rather than flattening it', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    const epargne = (await rows()).category.find((c) => c.name === 'Epargne')!;
    const livret = (await rows()).category.find((c) => c.name === 'Livret A')!;
    expect(epargne.parentId).toBeNull();
    expect(livret.parentId).toBe(epargne.id);
    // And the transaction still points at its category.
    expect((await rows()).transaction[0]!.categoryId).toBe(epargne.id);
  });

  it('files an operation and a rule under the parent the file names, not the first same name', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    expect(file.categoryRules[0]).toMatchObject({
      categoryName: 'Livret A',
      categoryParentName: 'Epargne',
    });
    file.categories.push(
      { name: 'Divers', parentName: 'Epargne' },
      { name: 'Maison', parentName: null },
      { name: 'Divers', parentName: 'Maison' },
    );
    file.categoryRules[0] = {
      ...file.categoryRules[0]!,
      categoryName: 'Divers',
      categoryParentName: 'Maison',
    };
    const t = file.accounts.find((a) => a.name === 'PEA')!.transactions[0]!;
    Object.assign(t, { categoryName: 'Divers', categoryParentName: 'Maison' });

    await restore(service, file);
    const landed = await rows();
    const parentOf = (id: unknown) => {
      const c = landed.category.find((r) => r.id === id)!;
      return landed.category.find((r) => r.id === c.parentId)?.name;
    };
    expect(parentOf(landed.transaction[0]!.categoryId)).toBe('Maison');
    expect(parentOf(landed.categoryRule[0]!.categoryId)).toBe('Maison');
  });

  it('leaves a transaction the provenance the file names, including none', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    // Forcing it to 'import' makes a restored line claim a bank statement it never came
    // from.
    expect((await rows()).transaction[0]!.source).toBeNull();
  });

  it('restores the hand-entered account columns and the loan-to-property link', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    const house = (await rows()).account.find((a) => a.name === 'Maison')!;
    expect(house).toMatchObject({
      realEstateKind: 'residence_principale',
      areaSqm: 92,
      address: '12 rue des Lilas',
      builtYear: 1974,
      costBasis: '310000',
      details: { dpe: 'D' },
    });
    expect((house.openedAt as Date).toISOString()).toBe('2021-06-15T00:00:00.000Z');

    const pret = (await rows()).account.find((a) => a.name === 'Pret immobilier')!;
    expect(pret).toMatchObject({
      loanOriginalPrincipal: '240000',
      loanRatePct: '1.25',
      loanTermMonths: 300,
      linkedAccountId: house.id,
    });
    expect((pret.archivedAt as Date).toISOString()).toBe('2025-02-01T09:30:00.000Z');
  });

  it('keeps the stored property sheet when the file carries one past the cap, and says so', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));
    const file = await exportedFile('personal');
    file.accounts.find((a) => a.name === 'Maison')!.details = {
      description: 'x'.repeat(ACCOUNT_DETAILS_MAX_LENGTH),
    };
    const report = await restore(service, file);
    expect((await rows()).account.find((a) => a.name === 'Maison')!.details).toEqual({ dpe: 'D' });
    expect(report.skipped).toContainEqual(
      expect.objectContaining({
        what: 'accounts',
        count: 1,
        reason: expect.stringMatching(/sheet/),
      }),
    );
  });

  it('cuts a restored label to the length the edit dialog takes', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const tx = file.accounts.flatMap((a) => a.transactions ?? [])[0]!;
    tx.label = 'é'.repeat(TRANSACTION_LABEL_MAX_LENGTH) + 'tail';
    await restore(service, file);
    expect((await rows()).transaction[0]!.label).toBe('é'.repeat(TRANSACTION_LABEL_MAX_LENGTH));
  });

  it('drops a loan term the edit route would refuse', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.accounts.find((a) => a.name === 'Pret immobilier')!.loanTermMonths = 2147483647;
    await restore(service, file);
    expect(
      (await rows()).account.find((a) => a.name === 'Pret immobilier')!.loanTermMonths,
    ).toBeNull();
  });

  it('restores the trades under their account, amounts untouched by any float', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    const pea = (await rows()).account.find((a) => a.name === 'PEA')!;
    const lot = (await rows()).trade.find((t) => t.accountId === pea.id)!;
    expect(lot).toMatchObject({ side: 'buy', currency: 'EUR', isin: 'ZZMAPMONDE17' });
    expect(String(lot.quantity)).toBe('6');
    expect(String(lot.amount)).toBe('494.46');
    expect(String(lot.fee)).toBe('1.95');
    // The asset-less side of the same table: a lot reachable only through its asset key.
    expect((await rows()).trade).toHaveLength(2);
    // Three assets for two reached through a line or a lot: the third is the fund the
    // file now carries on its own, and its name is the whole of what a list gathered from
    // the lines and the lots leaves behind.
    expect((await rows()).asset.map((a) => a.name).sort()).toEqual([
      'Bitcoin',
      'Fund sold last year',
      'Mappemonde Actions',
    ]);
    expect(String((await rows()).asset.find((a) => a.name === 'Fund sold last year')!.ter)).toBe(
      '1.75',
    );
  });

  it('leaves out a point, a quote or a balance dated outside the window, and counts them', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('full');
    const far = ['0001-01-01T00:00:00.000Z', '9999-12-31T00:00:00.000Z'];
    file.snapshots = [...file.snapshots!, ...far.map((date) => ({ ...file.snapshots![0]!, date }))];
    const series = file.prices![0]!;
    series.points = [...series.points, { ...series.points[0]!, date: far[0]! }];
    const held = file.accounts.find((a) => a.manualBalances?.length)!;
    held.manualBalances = [...held.manualBalances!, { ...held.manualBalances![0]!, date: far[1]! }];

    const report = await restore(service, file);
    const landed = await rows();
    const dates = [...landed.netWorthSnapshot, ...landed.priceHistory, ...landed.manualBalance].map(
      (r) => (r.date as Date).toISOString(),
    );
    expect(dates.filter((d) => far.includes(d))).toEqual([]);
    expect(report.restored).toMatchObject({ snapshots: 1, prices: 5, balances: 1 });
    expect(report.skipped.filter((s) => /outside the accepted window/.test(s.reason))).toEqual([
      expect.objectContaining({ what: 'balances', count: 1 }),
      expect.objectContaining({ what: 'snapshots', count: 2 }),
      expect.objectContaining({ what: 'prices', count: 1 }),
    ]);
  });

  it("stores an account's restored lines before its balances, which the bank sync reads by createdAt", async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('full');
    const held = file.accounts.find((a) => a.manualBalances?.length)!;
    held.transactions = [
      { ...file.accounts.find((a) => a.transactions?.length)!.transactions![0]!, dedupHash: 'h-1' },
    ];

    await restore(service, file);
    const landed = await rows();

    const checked = landed.manualBalance.filter((b) =>
      landed.transaction.some((t) => t.accountId === b.accountId),
    );
    expect(checked.length).toBeGreaterThan(0);
    for (const b of checked) {
      for (const t of landed.transaction.filter((t) => t.accountId === b.accountId)) {
        expect((t.createdAt as Date).getTime()).toBeLessThanOrEqual(
          (b.createdAt as Date).getTime(),
        );
      }
    }
  });

  it('files a restored price on its day, as every live quote is', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('full');
    const series = file.prices![0]!;
    series.points = [
      { ...series.points[0]!, date: '2026-01-05T13:37:00.000Z' },
      { ...series.points[0]!, date: '2026-01-05T18:00:00.000Z' },
    ];
    file.prices = [series];
    await restore(service, file);
    expect((await rows()).priceHistory.map((p) => (p.date as Date).toISOString())).toEqual([
      '2026-01-05T00:00:00.000Z',
    ]);
  });

  it('restores the three recomputable tables of a full file, and says so on a personal one', async () => {
    const full = await landing();
    const fullReport = await restore(full.service, await exportedFile('full'));
    expect((await full.rows()).netWorthSnapshot).toHaveLength(1);
    expect((await full.rows()).priceHistory).toHaveLength(5);
    expect((await full.rows()).userAchievement).toHaveLength(1);
    // One of them is the pence row, put back with the currency it left with rather than
    // normalised to euros on the way in: the restore writes `p.currency` verbatim and
    // nothing validates it, so a roundtrip loses neither the figure nor its unit.
    expect((await full.rows()).priceHistory.map((p) => p.currency).sort()).toEqual([
      'EUR',
      'EUR',
      'EUR',
      'EUR',
      'GBp',
    ]);
    expect(fullReport.skipped.map((s) => s.what)).toEqual([
      'apiKeys',
      'secondFactor',
      'credentials',
    ]);

    const personal = await landing();
    const report = await restore(personal.service, await exportedFile('personal'));
    expect((await personal.rows()).netWorthSnapshot).toHaveLength(0);
    expect((await personal.rows()).priceHistory).toHaveLength(0);
    expect((await personal.rows()).userAchievement).toHaveLength(0);
    // Absent is not the same as dropped, and the report says which one it was.
    const line = report.skipped.find((s) => s.what === 'snapshots, prices, achievements')!;
    expect(line.count).toBe(0);
    expect(line.reason).toMatch(/personal/i);
  });

  it('lands an account type the create route would refuse, having only asked it to exist', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    // What ACCOUNT_TYPES holds the create route to, and what a hand-edited file carries
    // past it: the restore reads acc.type for truthiness and writes it as it stands.
    expect([...ACCOUNT_TYPES]).not.toContain('per');
    const refused = await new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })
      .transform({ name: 'PER', type: 'per' }, { type: 'body', metatype: CreateAccountDto })
      .then(() => null)
      .catch((e: BadRequestException) => e);
    expect(refused).toBeInstanceOf(BadRequestException);
    file.accounts[0]!.type = 'per';

    await restore(service, file);

    expect((await rows()).account.map((a) => a.type)).toContain('per');
    // And nothing downstream throws on it: the class it cannot name reads as 'other'.
    expect(accountAssetClass('per')).toBe('other');
  });

  it('refuses an account with no type at all, since that is the one thing it checks', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const dropped = file.accounts[0]!.name;
    file.accounts[0]!.type = '';

    await restore(service, file);

    expect((await rows()).account.map((a) => a.name)).not.toContain(dropped);
    expect((await rows()).account).toHaveLength(file.accounts.length - 1);
  });
});

describe('DataIoService.import, twice', () => {
  it('changes nothing the second time', async () => {
    const { service, rows, census } = await landing();
    const file = await exportedFile('full');
    // Written the way the column prints them, scale and all, as a file from another build
    // or a hand's edit can: a restore comparing the text rather than the number would
    // take `6.00000000` for a lot it does not hold yet and write it a second time.
    for (const account of file.accounts) {
      for (const lot of account.trades) {
        lot.quantity = new Decimal(lot.quantity).toFixed(8);
        lot.unitPrice = new Decimal(lot.unitPrice).toFixed(8);
      }
    }
    // Every row as a reader sees it. `updatedAt` aside: the whole-row writes stamp it
    // again with the same values, which is a restore and not a change.
    const state = async () =>
      JSON.stringify(await rows(), (key, value: unknown) =>
        key === 'updatedAt' ? undefined : value,
      );

    const first = await restore(service, file);
    const after = await census();
    const before = await state();

    const second = await restore(service, file);

    expect(await census()).toEqual(after);
    expect(await state()).toBe(before);
    // Every row table reports nothing new. The three whole-column writes on User are
    // done again with the same value, which is a restore, not a duplicate.
    expect({
      ...second.restored,
      profile: 0,
      preferences: 0,
      courseProgress: 0,
      handOver: 0,
    }).toEqual({
      profile: 0,
      preferences: 0,
      courseProgress: 0,
      handOver: 0,
      categories: 0,
      categoryRules: 0,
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
      goals: 0,
      lifeEvents: 0,
    });
    expect(first.restored.trades).toBe(2);
  });

  it('creates a genuine pair of identical lots once, not once per restore', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    // Two lots a broker really can fill on one day: same day, same price, same size.
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    pea.trades.push({ ...pea.trades[0]! });

    await restore(service, file);
    expect((await rows()).trade.filter((t) => t.isin === 'ZZMAPMONDE17')).toHaveLength(2);

    await restore(service, file);
    expect((await rows()).trade.filter((t) => t.isin === 'ZZMAPMONDE17')).toHaveLength(2);
  });

  it('keeps two lines of one fund in one account apart, restored once or twice', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    pea.holdings.push({
      ...pea.holdings[0]!,
      quantity: '5',
      costBasis: '500',
      feesTotal: null,
      entryDate: '2025-06-01T00:00:00.000Z',
    });
    // Sorted, since the rows come back in no order of their own.
    const lines = async () =>
      (await rows()).holding.map((h) => `${String(h.quantity)} @ ${String(h.costBasis)}`).sort();

    const first = await restore(service, file);
    expect(first.restored.holdings).toBe(2);
    expect(await lines()).toEqual(['12.5 @ 1234.56', '5 @ 500']);

    const second = await restore(service, file);
    expect(second.restored.holdings).toBe(0);
    expect(await lines()).toEqual(['12.5 @ 1234.56', '5 @ 500']);

    // A figure corrected in the file updates its own line, and only that one.
    pea.holdings[1]!.quantity = '6';
    await restore(service, file);
    expect(await lines()).toEqual(['12.5 @ 1234.56', '6 @ 500']);
  });

  it('pairs 3 000 lines of one fund in linear time on a second restore, where it took 10 s', async () => {
    const held = [...Array(3_000).keys()].map((i) => ({
      id: `h${i}`,
      assetId: 'fund',
      quantity: new BigNumber(i + 1),
      costBasis: null,
      feesTotal: null,
      entryDate: null,
    }));
    const updated: string[] = [];
    // The one collection of the client this file stands in for: the time measured is the
    // pairing's, and three thousand writes to the in-process database take seconds of their
    // own, which would hide the ten the pairing used to take.
    const Holding = {
      where: (where: { accountId?: string; id?: string }) => ({
        all: async () => held,
        updateAll: async (data: { quantity: BigNumber }) =>
          void updated.push(`${where.id}=${data.quantity.toString()}`),
      }),
    };
    const service = new DataIoService(
      { orm: { public: { Holding } } } as never,
      columnCipher,
      null as never,
    );
    const holdings = held.map((_, i) => ({
      asset: {},
      quantity: String(i + 1.5),
      costBasis: null,
    }));
    const t0 = performance.now();
    await (
      service as never as { restoreHoldings: (...a: unknown[]) => Promise<void> }
    ).restoreHoldings(
      async () => ({ id: 'fund' }),
      'acc',
      { holdings },
      { restored: { holdings: 0 } },
    );
    expect(performance.now() - t0).toBeLessThan(1_000);
    expect(updated.slice(0, 2)).toEqual(['h0=1.5', 'h1=2.5']);
    expect(updated).toHaveLength(3_000);
  });

  /**
   * The other half of what `Trade.source` really carries, the first being in
   * demo/demo-seed.test.ts: the restore is the only writer besides the demo seeding, it
   * writes back whatever label the file names without checking it against anything, and
   * `source` is absent from the fingerprint `restoreTrades` matches lots on. So a label
   * cannot be corrected by re-restoring a relabelled file, and it cannot make a second
   * copy of a lot either.
   */
  it('puts back the label the file names, whatever it is, and never matches on it', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    // A label no writer of this repository produces, and no validator refuses.
    pea.trades[0]!.source = 'releve-2019.pdf';

    await restore(service, file);
    const lot = (await rows()).trade.find((t) => t.isin === 'ZZMAPMONDE17')!;
    expect(lot.source).toBe('releve-2019.pdf');

    // Same lot, a different label: the fingerprint matches all the same, so nothing is
    // written and the row keeps the label it already had.
    pea.trades[0]!.source = 'boursedirect';
    const second = await restore(service, file);
    expect(second.restored.trades).toBe(0);
    expect((await rows()).trade.filter((t) => t.isin === 'ZZMAPMONDE17')).toHaveLength(1);
    expect((await rows()).trade.find((t) => t.isin === 'ZZMAPMONDE17')!.source).toBe(
      'releve-2019.pdf',
    );
  });
});

describe('DataIoService.import, the tombstones', () => {
  it('keeps a restored gravestone burying the line it names', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    // The same file carries a line and the gravestone of that line: the user deleted it
    // after the export named it. The deletion is the later decision and it wins.
    // The gravestone names the row's own fingerprint, which is what the file carries.
    // A hand-entered row's fingerprint hashes nothing, so recomputing one from the
    // content would name a row that never existed.
    const buried = pea.transactions[0]!;
    pea.deletedTransactions.push({
      dedupHash: buried.dedupHash,
      deletedAt: '2024-05-01T10:00:00.000Z',
    });

    const report = await restore(service, file);

    expect((await rows()).transaction).toHaveLength(0);
    expect(report.restored.transactions).toBe(0);
    expect(report.restored.tombstones).toBe(3);
    const line = report.skipped.find((s) => s.reason.match(/tombstone/i))!;
    expect(line).toMatchObject({ what: 'transactions', count: 1 });
  });

  it('never resurrects what the user deleted after the export was taken', async () => {
    const { db, service, rows } = await landing();
    const file = await exportedFile('personal');

    // A first restore lands the line, the reader then deletes it the way the app does.
    await restore(service, file);
    expect((await rows()).transaction).toHaveLength(1);
    const gone = (await rows()).transaction[0]!;
    await db.sql('DELETE FROM "Transaction" WHERE id = $1', [gone.id]);
    await db.seed('DeletedTransaction', [
      {
        id: 'grave',
        accountId: gone.accountId,
        dedupHash: gone.dedupHash,
        deletedAt: new Date('2024-06-01T00:00:00.000Z'),
      },
    ]);

    // Restoring the very same file, which still names the line, must not bring it back.
    const report = await restore(service, file);

    expect((await rows()).transaction).toHaveLength(0);
    expect(report.restored.transactions).toBe(0);
    expect(report.skipped.some((s) => s.reason.match(/tombstone/i))).toBe(true);
  });

  it('says when a file names the same operation twice', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    pea.transactions.push({ ...pea.transactions[0]! });

    const report = await restore(service, file);

    expect((await rows()).transaction).toHaveLength(1);
    const line = report.skipped.find((s) => s.reason.match(/fingerprint/i))!;
    expect(line).toMatchObject({ what: 'transactions', count: 1 });
  });
});

/* ------------------------------------------------- what a round trip lost, */

/**
 * Each test below names one column a round trip has to carry. The list comes from running
 * the real thing against a real PostgreSQL: a garnished account exported, the volume
 * destroyed, the file restored, and the two databases compared column by column, one line
 * of that comparison per test.
 */
describe('DataIoService, the columns a round trip used to lose', () => {
  it('carries the hand-entered money an export used to leave behind', async () => {
    const { service } = await makeService();
    const out = await service.export(MINE, 'personal');
    const pea = out.accounts.find((a) => a.name === 'PEA')!;

    // Ongoing charges of a fund: typed in on the positions page, refetched by nothing.
    expect(pea.holdings[0]!.asset.ter).toBe('0.2');
    // Cumulative fees of a held line: the one column its edit route accepts.
    expect(pea.holdings[0]!.feesTotal).toBe('18.4');
    // Fee and withheld tax of an operation, both money, both absent until now.
    expect(pea.transactions[0]!.fee).toBe('1.5');
    expect(pea.transactions[0]!.tax).toBe('0.3');
    // And every one of them as a string: a Decimal column never travels as a float.
    for (const v of [
      pea.holdings[0]!.asset.ter,
      pea.holdings[0]!.feesTotal,
      pea.transactions[0]!.fee,
      pea.transactions[0]!.tax,
    ]) {
      expect(typeof v).toBe('string');
    }
  });

  it('puts that money back where it was', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    expect(String((await rows()).asset.find((a) => a.name === 'Mappemonde Actions')!.ter)).toBe(
      '0.2',
    );
    expect((await rows()).holding[0]!.feesTotal).toBe('18.4');
    expect((await rows()).transaction[0]!.fee).toBe('1.5');
    expect((await rows()).transaction[0]!.tax).toBe('0.3');
  });

  it('gives an asset already in the database the charge the file states', async () => {
    const { db, service, rows } = await landing();
    // The reader restores onto an account where the fund is already held, TER-less.
    await db.seed('Asset', [
      {
        id: 'asset-existing',
        userId: MINE,
        kind: 'etf',
        isin: 'ZZMAPMONDE17',
        name: 'Mappemonde Actions',
        currency: 'EUR',
        ter: null,
      },
    ]);

    await restore(service, await exportedFile('personal'));

    expect((await rows()).asset.filter((a) => a.isin === 'ZZMAPMONDE17')).toHaveLength(1);
    expect(String((await rows()).asset.find((a) => a.id === 'asset-existing')!.ter)).toBe('0.2');
  });

  it('reads the assets and accounts already there once, however many lines name them', async () => {
    const { db, service, rows } = await landing();
    await db.seed('Account', [
      { id: 'held-house', userId: MINE, name: 'Chalet', type: 'real_estate' },
    ]);
    const file = await exportedFile('personal');
    file.accounts.find((a) => a.name === 'Pret immobilier')!.linkedAccountName = 'Chalet';
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    pea.holdings = Array.from({ length: 30 }, () => pea.holdings[0]!);

    await restore(service, file);

    const reads = (table: string) =>
      sentTo(db, table).filter(
        (text) => text.startsWith('SELECT') && text.includes(`FROM "public"."${table}"`),
      );
    expect([reads('Asset').length, reads('Account').length]).toEqual([1, 1]);
    expect((await rows()).account.find((a) => a.name === 'Pret immobilier')!.linkedAccountId).toBe(
      'held-house',
    );
    expect((await rows()).asset.filter((a) => a.isin === 'ZZMAPMONDE17')).toHaveLength(1);
  });

  it('restores a coin without an id that is not shaped like one, and says so once', async () => {
    const { service, rows } = await landing();
    const crafted = 'bitcoin&vs_currencies=usd&x=' + 'y'.repeat(5000);
    const file = JSON.parse(
      JSON.stringify(await exportedFile('full')).replaceAll('"bitcoin"', JSON.stringify(crafted)),
    ) as DataExport;

    const report = await restore(service, file);

    expect((await rows()).asset.find((a) => a.name === 'Bitcoin')).toMatchObject({
      coingeckoId: null,
    });
    expect(report.skipped.filter((s) => s.what === 'assets')).toEqual([
      expect.objectContaining({ count: 1 }),
    ]);
  });

  it('carries the fingerprint of an operation rather than recomputing it', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    const hash = pea.transactions[0]!.dedupHash;
    expect(hash).toBe('manual:1d9a0c3e-6f52-4f27-8b7b-0a41f2b6d5c1');
    // Nothing to do with what the content hashes to, which is the whole point.
    expect(hash).not.toBe(
      dedupKey({
        date: pea.transactions[0]!.date,
        amount: pea.transactions[0]!.amount,
        label: pea.transactions[0]!.label,
      }),
    );

    await restore(service, file);

    expect((await rows()).transaction[0]!.dedupHash).toBe(hash);
  });

  it('brings back both of two identical hand-entered operations', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const pea = file.accounts.find((a) => a.name === 'PEA')!;
    // Two coffees, same day, same price, same label: legal by design, which is why a
    // hand-entered row's fingerprint is a uuid and not a hash of its content.
    pea.transactions.push({
      ...pea.transactions[0]!,
      dedupHash: 'manual:8c2d7b31-0f4e-4a55-9c11-63d0a7e2f4aa',
    });

    const report = await restore(service, file);

    // Recomputing the fingerprint gave the pair one value, and the unique index on
    // (accountId, dedupHash) kept one of the two. Silently.
    expect((await rows()).transaction).toHaveLength(2);
    expect(report.restored.transactions).toBe(2);
    expect(report.skipped.some((s) => s.reason.match(/fingerprint/i))).toBe(false);
  });

  it('restores the reader’s own categorization rules, and says which it could not', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    // Its category is in neither the file nor the database.
    file.categoryRules.push({ pattern: 'inconnue', categoryName: 'Nulle part', priority: 0 });

    const report = await restore(service, file);

    expect((await rows()).categoryRule).toHaveLength(1);
    expect((await rows()).categoryRule[0]).toMatchObject({
      pattern: 'boulangerie zola',
      priority: 5,
    });
    expect((await rows()).categoryRule[0]!.categoryId).toBe(
      (await rows()).category.find((c) => c.name === 'Livret A')!.id,
    );
    const line = report.skipped.find((s) => s.what === 'categoryRules')!;
    expect(line).toMatchObject({ count: 1 });

    // And a second restore of the same file adds none of them again.
    await restore(service, file);
    expect((await rows()).categoryRule).toHaveLength(1);
  });

  it('stops restoring rules at the cap, and says how many it left out', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    for (let i = 0; i < PERSONAL_RULES_MAX + 10; i++) {
      file.categoryRules.push({ pattern: `motif ${i}`, categoryName: 'Livret A', priority: 0 });
    }
    const report = await restore(service, file);
    expect((await rows()).categoryRule).toHaveLength(PERSONAL_RULES_MAX);
    expect(report.skipped.find((s) => s.what === 'categoryRules')).toMatchObject({ count: 11 });
  });

  it('stops restoring categories at the cap, and says how many it left out', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    const before = (await rows()).category.length;
    const fromFile = file.categories.length;
    for (let i = 0; i < CATEGORIES_MAX; i++) {
      file.categories.push({ name: `restaurée ${i}`, parentName: null, seedKey: null });
    }
    const report = await restore(service, file);
    expect((await rows()).category).toHaveLength(CATEGORIES_MAX);
    const left = report.skipped.find((s) => s.what === 'categories')!;
    expect(left.count).toBe(before + fromFile);
  });

  it('leaves out a rule the rules screen would refuse, and counts it', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.categoryRules = [
      { pattern: 'x'.repeat(201), categoryName: 'Livret A', priority: 0 },
      { pattern: '   ', categoryName: 'Livret A', priority: 0 },
      { pattern: 'trop haut', categoryName: 'Livret A', priority: 2 ** 31 },
      { pattern: 'pas un entier', categoryName: 'Livret A', priority: '3' as never },
      { pattern: '  boulangerie  ', categoryName: 'Livret A', priority: 2 },
    ];
    const report = await restore(service, file);
    expect((await rows()).categoryRule.map((r) => r.pattern)).toEqual(['boulangerie']);
    expect(report.skipped.find((s) => s.what === 'categoryRules')).toMatchObject({ count: 4 });
  });

  it('restores where the reader had got to in the course', async () => {
    const { service, rows } = await landing();
    const report = await restore(service, await exportedFile('personal'));

    expect((await rows()).courseProgress).toHaveLength(1);
    expect((await rows()).courseProgress[0]).toMatchObject({
      userId: MINE,
      read: { 'les-bases': [0, 1] },
      quiz: { 'les-bases': { '0': [1] } },
    });
    expect(report.restored.courseProgress).toBe(1);
  });

  it('holds a restored course to the caps the course route keeps', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.courseProgress = {
      read: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`c${i}`, [0]])),
      quiz: {},
      lessons: { done: ['a'.repeat(500), 'l1'], answers: {}, reviews: {} },
    };
    await restore(service, file);
    const [row] = (await rows()).courseProgress;
    expect(Object.keys(row!.read as object)).toHaveLength(40);
    expect(row!.lessons).toEqual({ done: ['l1'], answers: {}, reviews: {} });
  });

  it('restores the letter to the relatives', async () => {
    const { service, rows } = await landing();
    const report = await restore(service, await exportedFile('personal'));

    expect((await rows()).handOver).toEqual([
      expect.objectContaining({ userId: MINE, papers: 'Classeur bleu.', showAmounts: false }),
    ]);
    expect(report.restored.handOver).toBe(1);
  });

  it('leaves a letter longer than its screen allows as it was, and says so', async () => {
    const { service, rows } = await landing();
    const file = await exportedFile('personal');
    file.handOver!.note = 'x'.repeat(HAND_OVER_FIELD_MAX + 1);
    const report = await restore(service, file);
    expect((await rows()).handOver).toEqual([]);
    expect(report.restored.handOver).toBe(0);
    expect(report.skipped.find((s) => s.what === 'handOver')).toMatchObject({ count: 1 });
  });

  it('names what an export never carries, on every restore, in both languages', async () => {
    const { service } = await landing();
    const file = await exportedFile('full');
    const report = await restore(service, file);

    const line = report.skipped.find((s) => s.what === 'apiKeys')!;
    expect(line.count).toBe(0);
    // The key is the half a reader really loses, and the gesture is a new key rather
    // than a re-entry: the column keeps a hash, so no token comes back from anywhere.
    expect(line.reason).toMatch(/new key has to be created/i);
    // The mapping profiles have no place beside the keys: a remark about a table that no
    // longer exists sends a reader looking for something they never had.
    expect(line.reason).not.toMatch(/mapping/i);
    expect(line.reason).not.toMatch(/entered again/i);

    const { service: other } = await landing();
    const fr = await runWithLocale('fr', () => other.import(MINE, file as never));
    const frLine = fr.skipped.find((s) => s.what === 'apiKeys')!;
    expect(frLine.reason).toMatch(/nouvelle clé/i);
    expect(frLine.reason).not.toMatch(/correspondance/i);
    expect(frLine.reason).not.toMatch(/ressaisir/i);
  });

  it('says the second factor is in neither file, on every restore, in both languages', async () => {
    const file = await exportedFile('full');

    const { service } = await landing();
    const line = (await restore(service, file)).skipped.find((s) => s.what === 'secondFactor')!;
    expect(line.count).toBe(0);
    expect(line.reason).toMatch(/two-factor/i);
    expect(line.reason).toMatch(/recovery codes/i);
    // The sentence has to hold for a sealed file too, which is the one a reader assumes
    // carries everything: the passphrase opens the provider keys and nothing else, so
    // saying "an unencrypted file" here would send them to make one that helps no more.
    expect(line.reason).toMatch(/encrypted file as much as in a plain one/i);

    const { service: other } = await landing();
    const fr = await runWithLocale('fr', () => other.import(MINE, file as never));
    const frLine = fr.skipped.find((s) => s.what === 'secondFactor')!;
    expect(frLine.reason).toMatch(/double authentification/i);
    expect(frLine.reason).toMatch(/codes de secours/i);
  });

  it('leaves the new columns alone in a version 2 file rather than blanking them', async () => {
    const { db, service, rows } = await landing();
    // The shape as it was this morning: the same keys, minus the ones added since.
    const three = await exportedFile('personal');
    const file = {
      ...three,
      schemaVersion: 2,
      courseProgress: undefined,
      categoryRules: undefined,
      // A file of that vintage names its assets nowhere but inside the lines and the
      // lots that reach one, which is what version 4 came to fix.
      assets: undefined,
      accounts: three.accounts.map((a) => ({
        ...a,
        holdings: a.holdings.map((h) => ({
          asset: { ...h.asset, ter: undefined },
          quantity: h.quantity,
          costBasis: h.costBasis,
        })),
        transactions: a.transactions.map((t) => ({
          ...t,
          fee: undefined,
          tax: undefined,
          dedupHash: undefined,
        })),
        trades: a.trades.map((t) => ({
          ...t,
          asset: t.asset ? { ...t.asset, ter: undefined } : null,
        })),
      })),
    };

    const report = await restore(service, file as never);

    expect(report.schemaVersion).toBe(2);
    expect((await rows()).holding[0]!.feesTotal).toBeNull();
    expect(writtenTo(db, 'Holding').filter((w) => w.includes('"feesTotal"'))).toEqual([]);
    expect((await rows()).asset[0]!.ter).toBeNull();
    expect((await rows()).courseProgress).toHaveLength(0);
    // A file that carries no fingerprint gets one computed from the content, which is
    // what the restore did to every row before this format existed.
    expect((await rows()).transaction[0]!.dedupHash).toBe('2024-03-02|-500|versement');
    // And the reason the counts are short is stated rather than left to be noticed.
    expect(report.skipped.find((s) => s.what === 'file')!.reason).toMatch(/version 2/i);
  });

  it('restores a file that still carries the per-operation platform fee, reading past it', async () => {
    const { db, service, rows } = await landing();
    const now = await exportedFile('personal');
    const file = {
      ...now,
      accounts: now.accounts.map(({ platformFeeAnnualPct: _gone, ...a }) => ({
        ...a,
        platformFeeAnnual: '18.00',
        platformFeePerOperation: '2.75',
      })),
    };

    await restore(service, file as never);

    expect((await rows()).account[0]).toMatchObject({ platformFeeAnnual: '18' });
    expect((await rows()).account[0]).not.toHaveProperty('platformFeePerOperation');
    expect((await rows()).account[0]!.platformFeeAnnualPct).toBeNull();
    expect(writtenTo(db, 'Account').filter((w) => w.includes('"platformFeeAnnualPct"'))).toEqual(
      [],
    );
  });
});

/**
 * The docblock over `ImportableExport` enumerates the file versions the restore reads,
 * and it spent the whole of version 3 naming versions 1 and 2 only, which read as "the
 * current export is a version 2 file". An enumeration next to the list it enumerates is
 * the cheapest kind of claim to hold down, so it is held down here rather than trusted
 * to the next reader of `READABLE_VERSIONS`.
 */
describe('the type the restore reads, against the versions it really reads', () => {
  /** The docblock itself, unwrapped into one line so a sentence can be picked out of it. */
  function importableExportDoc(): string {
    const source = readFileSync(join(__dirname, 'export-format.ts'), 'utf8');
    const before = source.slice(0, source.indexOf('export interface ImportableExport'));
    return before
      .slice(before.lastIndexOf('/**'))
      .replace(/^\s*\/?\*+\/?/gm, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  it('names every version the build reads, and not one it refuses', () => {
    const named = [...importableExportDoc().matchAll(/version (\d+)/g)].map((m) => Number(m[1]));
    // Both directions: a version added to READABLE_VERSIONS and left unnamed fails here,
    // and so does a version named in the prose that the build would turn away.
    expect([...new Set(named)].sort()).toEqual([...READABLE_VERSIONS].sort());
  });

  it('says which of them the export writes today, and gets that one right', async () => {
    const written = (await exportedFile('personal')).schemaVersion;
    // The export always writes the newest readable shape; anything else would mean this
    // build cannot restore its own backups.
    expect(written).toBe(Math.max(...READABLE_VERSIONS));
    const sentence = importableExportDoc()
      .split(/(?<=\.) /)
      .find((s) => s.includes('the export writes today'));
    expect(sentence).toBeDefined();
    expect(sentence).toMatch(new RegExp(`version ${written}\\b`));
  });
});

/**
 * The passphrase-sealed backup: the file that carries the secrets, and the plain file
 * that carries none and stays hand-editable.
 *
 * The whole decision is that neither property is traded for the other, so both are
 * asserted here on the same fixture, and the wrong passphrase is asserted too: an
 * envelope that answered plausible rubbish to a bad passphrase would be worse than one
 * that refused. Each seal derives its key with argon2id at the export's own cost, hence 15 s.
 */
describe('DataIoService, the sealed backup', { timeout: 15_000 }, () => {
  const PASSPHRASE = 'moules-frites-a-quai-1867';

  it('leaves a file without a passphrase exactly as it was: readable, and secretless', async () => {
    const { service } = await makeService();
    const plain = await service.exportFile(MINE, 'personal');
    const before = await service.export(MINE, 'personal');

    expect(isEncryptedBackup(plain)).toBe(false);
    // Byte for byte the file this endpoint has always written, save the instant it
    // stamps itself with.
    expect({ ...plain, exportedAt: '' }).toEqual({ ...before, exportedAt: '' });
    expect((plain as DataExport).secrets).toBeUndefined();
    // And it is still what it advertises: JSON a person can open and edit.
    const text = JSON.stringify(plain, null, 2);
    expect(text).toContain('"schemaVersion": 4');
    expect(JSON.parse(text)).toEqual(plain);
  });

  // Neither `btc_address` nor `coingecko` is a provider name this build writes:
  // `CREDENTIAL_PROVIDERS` refuses both, the first because a real wallet address lives on
  // `Account.connectorMeta` and never here, the second because the screen stopped offering
  // a field for it. They are in the fixture to exercise the foreign-provider path a
  // restore has to honour, which is also what carries an older build's rows forward.
  // Reading it as "wallet addresses live in Credential" is the misreading that put a
  // false sentence on the export screen.
  it('carries the stored provider keys when a passphrase is given', async () => {
    const { service } = await makeService();
    const sealed = await service.exportFile(MINE, 'personal', PASSPHRASE);
    if (!isEncryptedBackup(sealed)) throw new Error('expected a sealed file');

    // Nothing readable leaks out of the envelope: the secrets are not in the file as
    // text, and neither is the passphrase.
    const onDisk = JSON.stringify(sealed);
    expect(onDisk).not.toContain('CG-DEMO-9f2a');
    expect(onDisk).not.toContain('bc1qhaddock');
    expect(onDisk).not.toContain(PASSPHRASE);
    // The derivation is slow and salted, and says so in the file so it can be redone.
    expect(sealed.kdf.name).toBe('argon2id');
    expect(sealed.kdf.salt.length).toBeGreaterThan(0);
    expect(sealed.cipher).toBe('aes-256-gcm');

    const opened = (await backupCrypto.open(sealed, PASSPHRASE)) as DataExport;
    expect(opened.secrets!.credentials).toEqual([
      {
        provider: 'btc_address',
        label: 'Grimoire',
        secret: 'bc1qhaddockmoulesfrites0000',
        meta: { hint: '0000' },
      },
      {
        provider: 'coingecko',
        label: 'CoinGecko demo',
        secret: 'CG-DEMO-9f2a',
        meta: { hint: '9f2a' },
      },
    ]);
    // The row this instance can no longer open is counted, not swallowed.
    expect(opened.secrets!.unreadable).toBe(1);
    // And another reader's secret is not in it, which is the point of the userId filter.
    expect(onDisk).not.toContain('NOT-MINE');
  });

  it('two seals of the same data are two different files', async () => {
    const { service } = await makeService();
    const a = await service.exportFile(MINE, 'personal', PASSPHRASE);
    const b = await service.exportFile(MINE, 'personal', PASSPHRASE);
    if (!isEncryptedBackup(a) || !isEncryptedBackup(b)) throw new Error('expected sealed files');
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('restores the secrets out of a sealed file, under this instance own key', async () => {
    const { service } = await makeService();
    const sealed = await service.exportFile(MINE, 'personal', PASSPHRASE);

    const db = await landing();
    const report = await restore(db.service, { ...sealed, passphrase: PASSPHRASE });

    expect(report.encryption).toBe('passphrase');
    expect(report.restored.credentials).toBe(2);
    // Re-encrypted with the key of the instance doing the restoring, which is what
    // makes a backup restorable on a machine that never saw the old one.
    expect((await db.rows()).credential.map((c) => c.provider).sort()).toEqual([
      'btc_address',
      'coingecko',
    ]);
    expect((await db.rows()).credential.find((c) => c.provider === 'coingecko')!.ciphertext).toBe(
      'enc(CG-DEMO-9f2a)',
    );
    // The row the source instance could not read is named rather than missing.
    const lost = report.skipped.find((s) => s.reason.match(/encryption key/))!;
    expect(lost.count).toBe(1);
    // And a second restore of the same file writes nothing new.
    const second = await restore(db.service, { ...sealed, passphrase: PASSPHRASE });
    expect(second.restored.credentials).toBe(0);
    expect((await db.rows()).credential).toHaveLength(2);
  });

  it('says which of the two shapes it received, and what a plain one costs', async () => {
    const db = await landing();
    const report = await restore(db.service, await exportedFile('personal'));

    expect(report.encryption).toBe('none');
    expect((await db.rows()).credential).toHaveLength(0);
    const line = report.skipped.find((s) => s.what === 'credentials')!;
    expect(line.reason).toMatch(/no provider API key/i);
    expect(line.reason).toMatch(/passphrase/i);
    // What it costs is the provider keys and nothing wider. Calling a wallet address one
    // of the secrets a plain file leaves behind would be false, because a plain file
    // carries every one of them: `connectorMeta` travels in `accounts`, which the next
    // test measures on a real export rather than on this wording.
    expect(line.reason).toMatch(/in the clear with your accounts/i);
  });

  it('writes no key out of a plain file that carries one, and says the file carried it', async () => {
    const db = await landing();
    // The one the reader pasted themselves, through PUT /credentials/:provider.
    await db.db.seed('Credential', [
      {
        id: 'cred-own',
        userId: MINE,
        provider: 'moralis',
        label: 'mine',
        ciphertext: 'enc(the-reader-own-key-1111)',
        iv: 'iv',
        authTag: 'tag',
        meta: { hint: '1111' },
      },
    ]);

    const report = await restore(db.service, {
      ...(await exportedFile('personal')),
      secrets: {
        credentials: [
          { provider: 'moralis', secret: 'a-key-from-the-file-2222', meta: { hint: '1111' } },
          { provider: 'not-on-the-allow-list', secret: 'another-one-3333' },
        ],
      },
    });

    expect(report.encryption).toBe('none');
    expect(report.restored.credentials).toBe(0);
    // The key the reader holds is the key they pasted, and no second provider appeared.
    expect((await db.rows()).credential).toHaveLength(1);
    expect((await db.rows()).credential[0]!.ciphertext).toBe('enc(the-reader-own-key-1111)');
    // And the report names what it refused rather than printing a count of 0 beside a
    // sentence saying the file carried no key at all.
    const credentials = report.skipped.filter((s) => s.what === 'credentials');
    expect(credentials).toHaveLength(1);
    expect(credentials[0]!.count).toBe(2);
    expect(credentials[0]!.reason).toMatch(/carries a secrets block/);
  });

  /**
   * The plain file carries the wallet addresses, and no sentence anywhere may say
   * otherwise.
   *
   * They are not a stored secret to begin with: `AccountsService.create` writes
   * `connectorMeta` in the clear (accounts.service.ts:118) and `secret-crypto.service.ts`
   * lists them out of what it encrypts. So `export()` copies the column like any other,
   * and asking for a passphrase adds the `secrets` block on top rather than the
   * addresses. A card that said the plain file did not contain them sent readers to
   * mail themselves a file tying them to a permanent public balance.
   */
  it('carries the wallet addresses in the plain file, passphrase or not', async () => {
    const ADDRESS = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
    const plain = await exportedFile('personal');

    // The column an on-chain wallet's address lives in is exported like any other, and
    // a file with no passphrase has no `secrets` block to put anything anywhere else.
    expect(plain.accounts.every((a) => 'connectorMeta' in a)).toBe(true);
    expect(plain).not.toHaveProperty('secrets');

    // So an address in that column is in the plain file in the clear, and comes back
    // out of it without a passphrase ever being typed.
    const onChain = {
      ...plain,
      accounts: plain.accounts.map((a, i) =>
        i === 0
          ? { ...a, syncMode: 'connector', connectorMeta: { chain: 'BTC', address: ADDRESS } }
          : a,
      ),
    };
    expect(JSON.stringify(onChain)).toContain(ADDRESS);

    const db = await landing();
    await restore(db.service, onChain);
    expect(
      (await db.rows()).account.map(
        (a) => (a.connectorMeta as { address?: string } | null)?.address,
      ),
    ).toContain(ADDRESS);
  });

  it('refuses a wrong passphrase clearly, and writes nothing', async () => {
    const { service } = await makeService();
    const sealed = await service.exportFile(MINE, 'personal', PASSPHRASE);

    const db = await landing();
    await expect(
      restore(db.service, { ...sealed, passphrase: 'moules-frites-a-quai-1868' }),
    ).rejects.toThrow(/Wrong passphrase/i);
    // Not a partial restore: the tag is checked before a byte of plaintext comes back.
    expect((await db.rows()).account).toHaveLength(0);
    expect((await db.rows()).credential).toHaveLength(0);
  });

  it('refuses a sealed file with no passphrase at all rather than half-reading it', async () => {
    const { service } = await makeService();
    const sealed = await service.exportFile(MINE, 'personal', PASSPHRASE);

    const db = await landing();
    await expect(restore(db.service, sealed as never)).rejects.toThrow(/passphrase is needed/i);
    expect((await db.rows()).account).toHaveLength(0);
  });

  it('refuses an envelope whose derivation asks for more than an export writes', async () => {
    const { service } = await makeService();
    const sealed = await service.exportFile(MINE, 'personal', PASSPHRASE);
    if (!isEncryptedBackup(sealed)) throw new Error('expected a sealed file');
    // A file is attacker-supplied input on this path, and argon2 does what it is told.
    const greedy = {
      ...sealed,
      kdf: { ...sealed.kdf, memoryCost: 8_589_934_592 },
      passphrase: PASSPHRASE,
    };

    const db = await landing();
    await expect(restore(db.service, greedy as never)).rejects.toThrow(/costlier derivation/i);
  });

  it('refuses a passphrase too short to be worth deriving from', async () => {
    const { service } = await makeService();
    await expect(
      runWithLocale('en', () => service.exportFile(MINE, 'personal', 'court')),
    ).rejects.toThrow(/10 characters/i);
  });
});

/** Code with its comments taken out, so a comment naming a table is not a use of it. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

/**
 * The table the restore names on every restore, against what a reader can really own.
 *
 * The line names the API keys and nothing beside them. Promising that the import mapping
 * profiles "have to be entered again after a restore" too reads as two losses of the same
 * weight, and only one of them ever existed: a key is created from the browser and lives in
 * ApiKey, while no mapping profile was ever written by anything, so a reader told to enter
 * their mappings again is sent looking for a screen that has never existed.
 *
 * What is left is the half that is real, pinned to the file that fills it: the day some
 * other file starts creating keys, this reddens and the message has to be read again with
 * the knowledge that a second screen now depends on it.
 */
describe('the table an export never carries', () => {
  const writeVerbs =
    'create|createAll|createAndCount|updateFirst|updateAll|updateAndCount|upsert|' +
    'deleteFirst|deleteAll|deleteAndCount';
  const code = sources().map((s) => ({ file: s.file, code: stripComments(s.text) }));
  /** A chain from the model to the verb, within one statement. */
  const touching = (model: string, verbs: string) =>
    code
      .filter((s) => new RegExp(`orm\\.public\\.${model}\\b[^;]*?\\.(${verbs})\\(`).test(s.code))
      .map((s) => s.file)
      .sort();

  it('is filled from one screen and one file', () => {
    // POST /api-keys, listed and revoked from the same screen: a real row, a real loss.
    // The creation is named on its own, since the revocation alone would keep the file
    // in the list while nothing filled the table any more.
    expect(touching('ApiKey', 'create')).toEqual(['api-keys/api-keys.service.ts']);
    expect(touching('ApiKey', writeVerbs)).toEqual(['api-keys/api-keys.service.ts']);
  });
});

/**
 * The three ways this path can lose or bend something, each one measured on a copy of a
 * real database and none of them visible in any count.
 *
 * They are together here because they share one shape: the file comes back short, or wrong,
 * and `restored` says a number that looks right while `skipped` stays empty. A restore that
 * comes back short has to say so.
 */
describe('what a roundtrip used to lose without saying so', () => {
  it('carries an asset nothing holds and nothing traded, in both scopes', async () => {
    const { service } = await makeService();
    for (const scope of ['personal', 'full'] as const) {
      const out = await service.export(MINE, scope);
      expect(out.assets.map((a) => a.name).sort()).toEqual([
        'Bitcoin',
        'Fund sold last year',
        'Mappemonde Actions',
      ]);
      // Scoped by `userId` like everything else: another reader's asset is not in it.
      expect(out.assets.map((a) => a.name)).not.toContain('Someone else');
      const sold = out.assets.find((a) => a.name === 'Fund sold last year')!;
      // The charge is hand-typed and nothing recomputes it. That is the whole loss.
      expect(sold.ter).toBe('1.75');
      expect(sold.isin).toBe('ZZWORLDETF13');
    }
  });

  it('keeps the hour a lot was stamped with, and keeps a day a day', async () => {
    const { service } = await makeService();
    const out = await service.export(MINE, 'personal');

    const noon = out.accounts
      .find((a) => a.name === 'Maison')!
      .trades.find((t) => t.securityName === 'Bitcoin')!;
    expect(noon.date).toBe('2023-11-04T12:00:00.000Z');
    // And the other side of the same rule: a midnight stamp still writes ten characters,
    // which is what keeps the file readable and hand-editable.
    expect(out.accounts.find((a) => a.name === 'PEA')!.trades[0]!.date).toBe('2024-03-02');
  });

  it('puts that lot back at the hour it left with', async () => {
    const { service, rows } = await landing();
    await restore(service, await exportedFile('personal'));

    const btc = (await rows()).trade.find((t) => t.securityName === 'Bitcoin')!;
    expect((btc.date as Date).toISOString()).toBe('2023-11-04T12:00:00.000Z');
  });

  /**
   * Two accounts of the same name, which nothing forbids and one reader really owns
   * twice over: the same regulated product at two banks. The file names an account by
   * its name, so a match on the name alone hands both lines the same row and the second
   * merges into the first with its balances.
   */
  const sameName = () => ({
    schemaVersion: 4,
    scope: 'personal',
    accounts: [
      {
        name: 'Livret A',
        type: 'livret',
        institution: 'Banque du Toucan',
        manualBalances: [{ date: '2024-03-01', balance: '3000.00', currency: 'EUR' }],
      },
      {
        name: 'Livret A',
        type: 'livret',
        institution: 'Banque Colibri',
        manualBalances: [{ date: '2024-03-01', balance: '7000.00', currency: 'EUR' }],
      },
    ],
  });

  it('restores two accounts that share a name, with a balance each', async () => {
    const { service, rows } = await landing();
    const report = await restore(service, sameName() as never);

    expect(report.restored.accounts).toBe(2);
    expect((await rows()).account).toHaveLength(2);
    expect((await rows()).account.map((a) => a.institution).sort()).toEqual([
      'Banque Colibri',
      'Banque du Toucan',
    ]);
    // One balance each, and on the right one: the whole point is that the second account's
    // money does not land on the first.
    for (const [institution, balance] of [
      ['Banque du Toucan', '3000'],
      ['Banque Colibri', '7000'],
    ]) {
      const account = (await rows()).account.find((a) => a.institution === institution)!;
      const held = (await rows()).manualBalance.filter((b) => b.accountId === account.id);
      expect(held).toHaveLength(1);
      expect(String(held[0]!.balance)).toBe(balance);
    }
  });

  const fundedBySecond = (accountLines?: number[]) => ({
    ...sameName(),
    goals: [
      {
        kind: 'project',
        name: 'Vacances',
        targetAmount: '3000.00',
        accountNames: ['Livret A'],
        ...(accountLines ? { accountLines } : {}),
      },
    ],
  });

  it('attaches a reference to the line it names, not to the first of its name', async () => {
    const { service, rows } = await landing();
    const report = await restore(service, fundedBySecond([1]) as never);

    const colibri = (await rows()).account.find((a) => a.institution === 'Banque Colibri')!;
    expect((await rows()).goal[0]!.accountIds).toEqual([colibri.id]);
    expect(report.skipped.find((s) => s.what === 'accounts')).toBeUndefined();
  });

  it('says that a file naming a shared name alone made a reference ambiguous', async () => {
    const { service, rows } = await landing();
    const report = await restore(service, fundedBySecond() as never);

    const toucan = (await rows()).account.find((a) => a.institution === 'Banque du Toucan')!;
    expect((await rows()).goal[0]!.accountIds).toEqual([toucan.id]);
    const line = report.skipped.find((s) => s.what === 'accounts')!;
    expect(line.count).toBe(1);
    expect(line.reason).toMatch(/same name/i);
  });

  it('pairs the same lines with the same rows on a second restore', async () => {
    const { service, rows } = await landing();
    await restore(service, sameName() as never);
    const second = await restore(service, sameName() as never);

    // Not four accounts, and not four balances: a restore run twice is a restore.
    expect((await rows()).account).toHaveLength(2);
    expect((await rows()).manualBalance).toHaveLength(2);
    expect(second.restored.accounts).toBe(0);
    const colibri = (await rows()).account.find((a) => a.institution === 'Banque Colibri')!;
    expect(
      String((await rows()).manualBalance.find((b) => b.accountId === colibri.id)!.balance),
    ).toBe('7000');
  });
});

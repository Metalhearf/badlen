import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { transactionSearchText } from '@badlen/shared';
import { PrismaClient } from '../generated/prisma/client';
import { INVENTORY } from './backup-inventory';
import { DataIoService } from './data-io.service';
import { SecretCryptoService, secretContext } from '../crypto/secret-crypto.service';
import { BackupCryptoService } from '../crypto/backup-crypto.service';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * The backup, proven against a real PostgreSQL rather than against a stand-in.
 *
 * Skipped unless `LIVE_DB_URL` is set, because it needs a database it is allowed to
 * destroy. Everything else in this repo's suites runs against a fake Prisma, which can
 * only ever prove that the code does what the fake was told to expect. This one fills a
 * real cluster, takes real exports, watches the volume be deleted, restores into an
 * empty database and compares the two, column by column.
 *
 * It runs in two phases, because destroying the volume happens between them and no test
 * process should be doing that to itself. From the repository root, with a spare port
 * and a container name of your own:
 *
 *   docker run -d --name badlen-db-roundtrip -e POSTGRES_USER=rt -e POSTGRES_PASSWORD=rt \
 *     -e POSTGRES_DB=rt -p 55432:5432 -v badlen-roundtrip-pgdata:/var/lib/postgresql \
 *     postgres:18-alpine
 *   export LIVE_DB_URL='postgresql://rt:rt@127.0.0.1:55432/rt?schema=public'
 *   cd apps/api
 *   DATABASE_URL=$LIVE_DB_URL pnpm exec prisma migrate deploy
 *   LIVE_PHASE=seed pnpm exec vitest run src/data-io/roundtrip.live.test.ts
 *
 *   docker rm -f badlen-db-roundtrip && docker volume rm badlen-roundtrip-pgdata
 *   # ...then the same `docker run` and the same `migrate deploy` as above, and:
 *   pnpm exec vitest run src/data-io/roundtrip.live.test.ts
 *
 *   docker rm -f badlen-db-roundtrip && docker volume rm badlen-roundtrip-pgdata
 *
 * The second phase is the one that asserts. It fails on any column that came back
 * different, and on any column that came back at all when it should not have. It also
 * restores twice, so it is not idempotent: rerunning it without wiping the volume and
 * reseeding restores onto a database that already holds the result.
 *
 * There are two files to prove, not one, because a backup no longer has a single
 * content: a plain export carries no secret, and a passphrase adds them and seals the
 * whole thing. Both are taken in the seed phase and both are restored in the second, into
 * a reader of their own, so "what a backup contains" is asserted for each shape rather
 * than for whichever one the test happened to take.
 */

const LIVE_DB_URL = process.env.LIVE_DB_URL;
const SEEDING = process.env.LIVE_PHASE === 'seed';
const DUMPS = process.env.LIVE_DUMP_DIR ?? '/tmp/badlen-roundtrip';

/** The passphrase the sealed file is taken under, and opened with again after the wipe. */
const PASSPHRASE = 'correct horse battery staple';

/** The one secret in the fixture, and what the sealed file has to give back. */
const WALLET_ADDRESS = 'bc1qroundtripwalletaddressexample';

/**
 * The instance key, fixed here rather than read from the environment.
 *
 * A restore re-encrypts under the key of the instance it lands on, so a roundtrip that
 * borrowed the developer's key would prove nothing about a restore onto a different
 * machine, which is the case a sealed backup exists for. Both phases use this one, and it
 * is not the key of any instance.
 */
const secretCrypto = new SecretCryptoService({
  getOrThrow: () => Buffer.alloc(32, 7).toString('base64'),
} as never);
const backupCrypto = new BackupCryptoService();

/**
 * The one table no export carries, in any shape. Named here so the diff below can
 * expect it.
 *
 * Credentials are not one of them: they travel inside a sealed file, so their absence is
 * a property of the plain file rather than of the format, and each shape below states its
 * own expectation.
 */
const NEVER_CARRIED = ['apiKeys'] as const;

/** Tables the plain file leaves behind, on top of the one above. */
const PLAIN_LEAVES_BEHIND = [...NEVER_CARRIED, 'credentials'] as const;

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const by = <T>(rows: T[], key: (r: T) => string): T[] =>
  [...rows].sort((a, b) => key(a).localeCompare(key(b)));

/**
 * Everything a user owns, with the two things that legitimately differ between the two
 * databases taken out: the surrogate ids, which are new after a restore, and the clock
 * columns the database writes on the way in. A foreign key is replaced by the name it
 * points at, so a link is compared as a link and not as a pair of cuids.
 */
async function ownedBy(prisma: PrismaClient, userId: string): Promise<Row> {
  const cats = await prisma.category.findMany({ where: { userId } });
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const assets = await prisma.asset.findMany({ where: { userId } });
  const assetName = new Map(assets.map((a) => [a.id, a.name]));
  const accounts = await prisma.account.findMany({
    where: { userId },
    include: {
      holdings: true,
      manualBalances: true,
      transactions: true,
      deletedTransactions: true,
      trades: true,
    },
  });
  const accName = new Map(accounts.map((a) => [a.id, a.name]));
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const course = await prisma.courseProgress.findUnique({ where: { userId } });
  const letter = await prisma.handOver.findUnique({ where: { userId } });

  return {
    user: {
      investorProfile: user?.investorProfile ?? null,
      preferences: user?.preferences ?? null,
      avatarIcon: user?.avatarIcon ?? null,
      avatarColor: user?.avatarColor ?? null,
    },
    courseProgress: course
      ? { read: course.read, quiz: course.quiz, lessons: course.lessons }
      : null,
    handOver: letter
      ? {
          note: letter.note,
          contacts: letter.contacts,
          papers: letter.papers,
          untracked: letter.untracked,
          showAmounts: letter.showAmounts,
        }
      : null,
    categories: by(
      // The seed key is compared like any other column now that it travels in the file:
      // a category the reader renamed comes back knowing which one of the tree it is, and
      // that is what keeps the non-expense exclusion answering after a restore.
      cats.map((c) => ({
        name: c.name,
        parent: c.parentId ? catName.get(c.parentId) : null,
        seedKey: c.seedKey,
      })),
      (c) => `${c.parent}/${c.name}`,
    ),
    categoryRules: by(
      (await prisma.categoryRule.findMany({ where: { userId } })).map((r) => ({
        pattern: r.pattern,
        category: catName.get(r.categoryId),
        priority: r.priority,
      })),
      (r) => r.pattern,
    ),
    goals: by(
      (await prisma.goal.findMany({ where: { userId } })).map((g) => ({
        kind: g.kind,
        name: g.name,
        icon: g.icon,
        targetAmount: str(g.targetAmount),
        monthlyExpenses: str(g.monthlyExpenses),
        monthsCovered: g.monthsCovered,
        horizonMonths: g.horizonMonths,
        contributionAmount: str(g.contributionAmount),
        contributionFrequency: g.contributionFrequency,
        accounts: g.accountIds.map((id) => accName.get(id)).sort(),
      })),
      (g) => `${g.kind}/${g.name}`,
    ),
    lifeEvents: by(
      (await prisma.lifeEvent.findMany({ where: { userId } })).map((e) => ({
        type: e.type,
        note: e.note,
        startsOn: e.startsOn.toISOString(),
        precision: e.precision,
        approximate: e.approximate,
        endsOn: e.endsOn?.toISOString() ?? null,
        endPrecision: e.endPrecision,
        account: e.accountId ? accName.get(e.accountId) : null,
        onCharts: e.onCharts,
      })),
      (e) => `${e.type}/${e.startsOn}`,
    ),
    assets: by(
      assets.map((a) => ({
        kind: a.kind,
        isin: a.isin,
        ticker: a.ticker,
        coingeckoId: a.coingeckoId,
        contract: a.contract,
        name: a.name,
        currency: a.currency,
        ter: str(a.ter),
      })),
      (a) => a.name,
    ),
    accounts: by(
      accounts.map((a) => ({
        name: a.name,
        type: a.type,
        institution: a.institution,
        currency: a.currency,
        iban: a.iban,
        bic: a.bic,
        syncMode: a.syncMode,
        connectorMeta: a.connectorMeta,
        archivedAt: str(a.archivedAt?.toISOString()),
        openedAt: str(a.openedAt?.toISOString()),
        costBasis: str(a.costBasis),
        contributionsEur: str(a.contributionsEur),
        contributionsStatedAt: str(a.contributionsStatedAt?.toISOString()),
        platformFeeAnnual: str(a.platformFeeAnnual),
        platformFeeAnnualPct: str(a.platformFeeAnnualPct),
        taxSocialPct: str(a.taxSocialPct),
        taxIncomePct: str(a.taxIncomePct),
        taxMaturedIncomePct: str(a.taxMaturedIncomePct),
        loanOriginalPrincipal: str(a.loanOriginalPrincipal),
        loanRatePct: str(a.loanRatePct),
        loanTermMonths: a.loanTermMonths,
        linkedAccount: a.linkedAccountId ? accName.get(a.linkedAccountId) : null,
        realEstateKind: a.realEstateKind,
        savingsProduct: a.savingsProduct,
        inLetter: a.inLetter,
        areaSqm: a.areaSqm,
        address: a.address,
        builtYear: a.builtYear,
        details: a.details,
        holdings: by(
          a.holdings.map((h) => ({
            asset: assetName.get(h.assetId),
            quantity: str(h.quantity),
            costBasis: str(h.costBasis),
            feesTotal: str(h.feesTotal),
            // The whole instant, not the day: a backup that came back rounded to
            // midnight would still pass a day-level comparison.
            worthlessAt: h.worthlessAt ? h.worthlessAt.toISOString() : null,
            entryDate: h.entryDate ? h.entryDate.toISOString() : null,
          })),
          (h) => `${h.asset}|${h.entryDate}|${h.quantity}`,
        ),
        manualBalances: by(
          a.manualBalances.map((b) => ({
            date: b.date.toISOString().slice(0, 10),
            balance: str(b.balance),
            currency: b.currency,
            changeKind: b.changeKind,
          })),
          (b) => b.date,
        ),
        transactions: by(
          a.transactions.map((t) => ({
            date: t.date.toISOString().slice(0, 10),
            amount: str(t.amount),
            currency: t.currency,
            label: t.label,
            type: t.type,
            fee: str(t.fee),
            tax: str(t.tax),
            category: t.categoryId ? catName.get(t.categoryId) : null,
            note: t.note,
            source: t.source,
            dedupHash: t.dedupHash,
          })),
          (t) => t.dedupHash,
        ),
        deletedTransactions: by(
          a.deletedTransactions.map((d) => ({
            dedupHash: d.dedupHash,
            deletedAt: d.deletedAt.toISOString(),
          })),
          (d) => d.dedupHash,
        ),
        trades: by(
          a.trades.map((t) => ({
            asset: t.assetId ? assetName.get(t.assetId) : null,
            isin: t.isin,
            securityName: t.securityName,
            date: t.date.toISOString().slice(0, 10),
            side: t.side,
            quantity: str(t.quantity),
            unitPrice: str(t.unitPrice),
            amount: str(t.amount),
            fee: str(t.fee),
            currency: t.currency,
            source: t.source,
          })),
          (t) => `${t.date}|${t.securityName}|${t.amount}`,
        ),
      })),
      (a) => a.name,
    ),
    snapshots: by(
      (await prisma.netWorthSnapshot.findMany({ where: { userId } })).map((n) => ({
        date: n.date.toISOString().slice(0, 10),
        gross: str(n.gross),
        liabilities: str(n.liabilities),
        net: str(n.net),
        breakdown: n.breakdown,
      })),
      (n) => n.date,
    ),
    prices: by(
      (
        await prisma.priceHistory.findMany({ where: { assetId: { in: assets.map((a) => a.id) } } })
      ).map((p) => ({
        asset: assetName.get(p.assetId),
        date: p.date.toISOString().slice(0, 10),
        price: str(p.price),
        currency: p.currency,
      })),
      (p) => `${p.asset}|${p.date}`,
    ),
    achievements: by(
      (await prisma.userAchievement.findMany({ where: { userId } })).map((a) => ({
        key: a.key,
        unlockedAt: a.unlockedAt.toISOString(),
        seenAt: str(a.seenAt?.toISOString()),
      })),
      (a) => a.key,
    ),
    credentials: by(
      (await prisma.credential.findMany({ where: { userId } })).map((c) => ({
        provider: c.provider,
        label: c.label,
        // The secret itself, read through the key of whichever instance holds it: the
        // three columns it is stored in are one value in the file, and a restore writes
        // them again under its own key, so the ciphertext is the one thing that
        // legitimately differs between the two databases.
        secret: secretCrypto.decrypt(c, secretContext.credential(c.userId, c.provider)),
        meta: c.meta,
      })),
      (c) => c.provider,
    ),
    apiKeys: by(
      (await prisma.apiKey.findMany({ where: { userId } })).map((k) => ({
        name: k.name,
        prefix: k.prefix,
        scopes: k.scopes,
      })),
      (k) => k.name,
    ),
  };
}

/**
 * Where each model of `backup-inventory.ts` sits in the projection above, and under which
 * name where `ownedBy` renames a column: a foreign key is compared by what it points at
 * rather than by a cuid, and the secret of a credential is three columns in the database
 * and one value in the file. A model carrying nothing needs no place here.
 */
const PROJECTED: Record<string, string> = {
  User: 'user',
  CourseProgress: 'courseProgress',
  HandOver: 'handOver',
  Goal: 'goals[]',
  LifeEvent: 'lifeEvents[]',
  UserAchievement: 'achievements[]',
  Account: 'accounts[]',
  Asset: 'assets[]',
  Trade: 'accounts[].trades[]',
  Holding: 'accounts[].holdings[]',
  ManualBalance: 'accounts[].manualBalances[]',
  DeletedTransaction: 'accounts[].deletedTransactions[]',
  Transaction: 'accounts[].transactions[]',
  Category: 'categories[]',
  CategoryRule: 'categoryRules[]',
  PriceHistory: 'prices[]',
  NetWorthSnapshot: 'snapshots[]',
  Credential: 'credentials[]',
};

/** `Model.column` -> the key `ownedBy` compares it under, where the two differ. */
const RENAMED: Record<string, string> = {
  'Goal.accountIds': 'accounts',
  'LifeEvent.accountId': 'account',
  'Account.linkedAccountId': 'linkedAccount',
  'Holding.assetId': 'asset',
  'Trade.assetId': 'asset',
  'Transaction.categoryId': 'category',
  'Category.parentId': 'parent',
  'CategoryRule.categoryId': 'category',
  'PriceHistory.assetId': 'asset',
  'Credential.ciphertext': 'secret',
  'Credential.iv': 'secret',
  'Credential.authTag': 'secret',
  'Credential.keyId': 'secret',
};

/**
 * The keys `ownedBy` produced at a model's place, over every row it found there. A model
 * the fixture left empty yields none, and the case below then asks for a row: a column
 * compared across two empty lists is a column nobody compared.
 */
function keysAt(owned: Row, path: string): Set<string> {
  let nodes: unknown[] = [owned];
  for (const step of path.split('.')) {
    nodes = nodes.map((n) => (n as Row)[step.replace('[]', '')]);
    if (step.endsWith('[]')) nodes = nodes.flat();
  }
  return new Set(nodes.filter(Boolean).flatMap((n) => Object.keys(n as Row)));
}

/**
 * A garnished account: every table a reader fills, and in each one the value that would
 * hide a bug if it were left at its default. A hand-entered pair of identical
 * operations, a fund with a TER, a line with fees, a loan pointing at the property it
 * funds, an archived account, a category tree, a gravestone.
 */
async function garnish(prisma: PrismaClient, secrets: SecretCryptoService): Promise<string> {
  const { id: userId } = await prisma.user.create({
    data: {
      email: 'roundtrip@example.test',
      username: 'roundtrip',
      passwordHash: 'not-a-real-hash',
      investorProfile: { birthDate: '1984-04-02', employment: 'salarie', salary: 52000 },
      preferences: { theme: 'dark', language: 'fr', palette: 'ocean', hiddenTiles: ['fees'] },
      avatarIcon: 'Rabbit',
      avatarColor: 'gold',
    },
  });

  // Two categories of the tree the reader has renamed, each still holding the key that
  // says which one it is, and one child of their own that is not in the tree at all.
  // Renamed on purpose: a backup carrying a name alone loses a category whose name no
  // longer matches the tree, which is the one whose identity the file has to carry.
  // Neither leaves the catch-up a shape to read on arrival: `Habitation` holds one child
  // the tree never named and `Transferts` holds none, so without the key in the file
  // both come back as ordinary categories. `Transferts` is the sharper half: it is a
  // family the whole product treats as movement and not as spending, so losing its key
  // makes every euro the reader moved between their own accounts count as spending.
  const housing = await prisma.category.create({
    data: { userId, name: 'Habitation', seedKey: 'logement' },
  });
  const elec = await prisma.category.create({
    data: { userId, name: 'Electricite', parentId: housing.id },
  });
  const alim = await prisma.category.create({ data: { userId, name: 'Alimentation' } });
  await prisma.category.create({
    data: { userId, name: 'Transferts', seedKey: 'mouvements-internes' },
  });
  await prisma.categoryRule.createMany({
    data: [
      { userId, pattern: 'edf', categoryId: elec.id, priority: 7 },
      { userId, pattern: 'boulangerie zola', categoryId: alim.id, priority: 3 },
    ],
  });
  await prisma.courseProgress.create({
    data: {
      userId,
      read: { 'les-bases': [0, 1, 2], fiscalite: [0] },
      quiz: { 'les-bases': { '0': [1, null, 2] } },
      lessons: {
        done: ['regle-des-72'],
        answers: { 'regle-des-72:0': 1 },
        reviews: { 'regle-des-72:0': { step: 1, due: '2026-08-04' } },
      },
    },
  });
  await prisma.handOver.create({
    data: { userId, note: 'Rien ne presse.', papers: 'Classeur bleu.', showAmounts: false },
  });

  const etf = await prisma.asset.create({
    data: {
      userId,
      kind: 'etf',
      isin: 'ZZMAPMONDE17',
      ticker: 'MAPM.ZZ',
      name: 'Mappemonde Actions',
      currency: 'EUR',
      ter: '0.2000',
    },
  });
  const btc = await prisma.asset.create({
    data: {
      userId,
      kind: 'crypto',
      coingeckoId: 'bitcoin',
      ticker: 'BTC',
      name: 'Bitcoin',
      currency: 'EUR',
    },
  });

  const courant = await prisma.account.create({
    data: {
      userId,
      name: 'Compte courant',
      type: 'checking',
      institution: 'Banque Colibri',
      // Typed by the reader off their own statement and derivable from nothing else in
      // the file. Not any bank's: the key is invented and the check digits with it.
      iban: 'FR7630006000011234567890189',
      bic: 'COLBFRP1XXX',
      openedAt: new Date('2015-06-01'),
    },
  });
  const cto = await prisma.account.create({
    data: {
      userId,
      name: 'CTO Parquet Direct',
      type: 'cto',
      institution: 'Parquet Direct',
      costBasis: '18000.00',
      // What the reader declared this platform takes a year: a figure no operation and no
      // order in the file carries, so a restore that dropped it would come back with the
      // fees page saying it was never told. The savings account below states a rate.
      platformFeeAnnual: '31.40',
      // And the rates this reader says their own gains bear, all three corrected away from
      // the shipped defaults so the comparison can tell a carried column from a column the
      // restore filled in from the table. A zero among them on purpose: it is a real answer
      //, a reader whose allowance covers their gains, and a restore that read it as
      // "not stated" would put the default back in its place.
      taxSocialPct: '15.5',
      taxIncomePct: '30',
      taxMaturedIncomePct: '0',
      openedAt: new Date('2019-03-15'),
    },
  });
  const maison = await prisma.account.create({
    data: {
      userId,
      name: 'Maison Nantes',
      type: 'real_estate',
      realEstateKind: 'residence_principale',
      areaSqm: 96,
      address: '12 rue des Olivettes',
      builtYear: 1932,
      details: { dpe: 'D', rooms: 4, garden: true },
      costBasis: '312000.00',
    },
  });
  await prisma.account.create({
    data: {
      userId,
      name: 'Pret immobilier',
      type: 'loan',
      institution: 'Banque Colibri',
      loanOriginalPrincipal: '250000.00',
      loanRatePct: '1.4500',
      loanTermMonths: 240,
      linkedAccountId: maison.id,
      openedAt: new Date('2020-09-01'),
    },
  });
  await prisma.account.create({
    data: {
      userId,
      name: 'Livret ferme',
      type: 'savings',
      // Which regulated product it is, and the versements the reader stated with the day
      // they stated them: three figures no value and no operation can give back, and the
      // ceiling the screens read comes from the first of them.
      savingsProduct: 'livret_a',
      inLetter: false,
      contributionsEur: '19500.00',
      contributionsStatedAt: new Date('2023-11-04T18:22:00.000Z'),
      platformFeeAnnualPct: '0.6250',
      archivedAt: new Date('2024-01-15T10:00:00.000Z'),
      syncMode: 'connector',
      connectorMeta: { address: 'bc1qexample', chain: 'btc' },
    },
  });

  // One goal of each kind, because the two do not fill the same columns: a cushion
  // states monthly expenses and a count of months, a project a horizon. A fixture
  // holding only one of them compares the other's columns across two nulls.
  await prisma.goal.createMany({
    data: [
      {
        userId,
        kind: 'cushion',
        name: 'Matelas',
        targetAmount: '12600.00',
        monthlyExpenses: '2100.00',
        monthsCovered: 6,
        contributionAmount: '150.00',
        contributionFrequency: 'month',
        accountIds: [courant.id],
      },
      {
        userId,
        kind: 'project',
        name: 'Van amenage',
        icon: 'bus',
        targetAmount: '28000.00',
        horizonMonths: 36,
        contributionAmount: '400.00',
        contributionFrequency: 'quarter',
        accountIds: [cto.id],
      },
    ],
  });
  // A period that ended, linked to an account, and a moment stated to the year only, so
  // every column of the event holds a value somewhere.
  await prisma.lifeEvent.createMany({
    data: [
      {
        userId,
        type: 'housing.rental',
        note: 'Studio, Lyon',
        startsOn: new Date('2012-09-01T00:00:00.000Z'),
        precision: 'month',
        endsOn: new Date('2015-10-01T00:00:00.000Z'),
        endPrecision: 'month',
        accountId: courant.id,
        onCharts: false,
      },
      {
        userId,
        type: 'housing.move',
        startsOn: new Date('2010-01-01T00:00:00.000Z'),
        precision: 'year',
        approximate: true,
      },
    ],
  });
  await prisma.manualBalance.createMany({
    data: [
      // The oldest balance ends no interval and carries no kind; the next one does, and
      // what the reader said that step was made of is theirs alone to say.
      { accountId: courant.id, date: new Date('2026-01-31'), balance: '4210.55' },
      {
        accountId: courant.id,
        date: new Date('2026-02-28'),
        balance: '3980.10',
        changeKind: 'transfer',
      },
    ],
  });
  await prisma.holding.createMany({
    data: [
      {
        accountId: cto.id,
        assetId: etf.id,
        quantity: '42.5',
        costBasis: '15200.00',
        feesTotal: '38.40',
      },
      // A second purchase of the same fund on its own line, which the screen allows.
      {
        accountId: cto.id,
        assetId: etf.id,
        quantity: '5',
        costBasis: '500.00',
        entryDate: new Date('2025-06-01T00:00:00.000Z'),
      },
      // A line the reader declared worth nothing. Deleting it would have been the
      // cheaper answer and would have thrown its loss away, so the loss has to
      // survive a backup: quantity, cost and declaration all come back or the whole
      // point of keeping the row is lost.
      {
        accountId: cto.id,
        assetId: btc.id,
        quantity: '0.153',
        costBasis: '4100.00',
        worthlessAt: new Date('2026-07-28T09:12:34.000Z'),
        // Stated by the reader, derivable from nothing, and the thing the rebuilt
        // history of this line begins on: it has to survive the round trip.
        entryDate: new Date('2015-03-15T00:00:00.000Z'),
      },
    ],
  });
  const labelEdf = 'EDF facture janvier';
  // Typed by hand on a line the bank supplied, and recoverable from nothing: the one
  // column on an operation that only this file can put back.
  const noteEdf = 'Regularisation annuelle, appeler le service client avant le 15 fevrier';
  await prisma.transaction.createMany({
    data: [
      {
        accountId: courant.id,
        date: new Date('2026-01-05'),
        amount: '-84.32',
        label: labelEdf,
        type: 'expense',
        fee: '1.20',
        tax: '0.45',
        categoryId: elec.id,
        note: noteEdf,
        // Folded by the shared function, as every write path in the product folds it, so
        // the restore recomputing it has the same value to land on.
        searchText: transactionSearchText(labelEdf, noteEdf),
        source: 'import',
        dedupHash: '2026-01-05|-84.32|edf facture janvier',
      },
      // Two coffees on one day: identical in every column a content hash would read,
      // and both legal. Their fingerprints are what tells them apart.
      {
        accountId: courant.id,
        date: new Date('2026-01-20'),
        amount: '-3.50',
        label: 'Cafe',
        searchText: transactionSearchText('Cafe'),
        type: 'expense',
        source: 'manual',
        dedupHash: 'manual:11111111-1111-1111-1111-111111111111',
      },
      {
        accountId: courant.id,
        date: new Date('2026-01-20'),
        amount: '-3.50',
        label: 'Cafe',
        searchText: transactionSearchText('Cafe'),
        type: 'expense',
        source: 'manual',
        dedupHash: 'manual:22222222-2222-2222-2222-222222222222',
      },
    ],
  });
  await prisma.deletedTransaction.create({
    data: {
      accountId: courant.id,
      dedupHash: 'manual:33333333-3333-3333-3333-333333333333',
      deletedAt: new Date('2026-02-10T08:30:00.000Z'),
    },
  });
  await prisma.trade.createMany({
    data: [
      {
        userId,
        accountId: cto.id,
        assetId: etf.id,
        isin: 'ZZMAPMONDE17',
        securityName: 'Mappemonde Actions',
        date: new Date('2026-02-02'),
        side: 'buy',
        quantity: '10',
        unitPrice: '99.75',
        amount: '997.50',
        fee: '2.50',
        source: 'boursedirect',
      },
      // A line sold in full: no asset left, only the identity of what it was.
      {
        userId,
        accountId: cto.id,
        isin: 'ZZROUNDTRP16',
        securityName: 'TotalEnergies',
        date: new Date('2025-11-20'),
        side: 'sell',
        quantity: '5',
        unitPrice: '61.20',
        amount: '306.00',
        source: 'pp',
      },
    ],
  });
  await prisma.netWorthSnapshot.createMany({
    data: [
      {
        userId,
        date: new Date('2026-02-27'),
        gross: '350000.00',
        liabilities: '210000.00',
        net: '140000.00',
        breakdown: { equity: '19000.00', realEstate: '312000.00' },
      },
      {
        userId,
        date: new Date('2026-02-28'),
        gross: '351000.00',
        liabilities: '209800.00',
        net: '141200.00',
        breakdown: { equity: '19200.00', realEstate: '312000.00' },
      },
    ],
  });
  await prisma.priceHistory.createMany({
    data: [
      { assetId: etf.id, date: new Date('2026-02-27'), price: '101.23' },
      { assetId: etf.id, date: new Date('2026-02-28'), price: '101.90' },
      { assetId: btc.id, date: new Date('2026-02-28'), price: '58000' },
    ],
  });
  await prisma.userAchievement.createMany({
    data: [
      {
        userId,
        key: 'first_account',
        unlockedAt: new Date('2025-01-02T09:00:00.000Z'),
        seenAt: new Date('2025-01-02T09:05:00.000Z'),
      },
      { userId, key: 'theme_switched', unlockedAt: new Date('2025-06-11T20:00:00.000Z') },
    ],
  });

  // The tables the plain file leaves behind, filled so their absence is proven and not
  // merely unobserved.
  //
  // Written through the real cipher rather than as the word "ciphertext", because the
  // sealed export decrypts this column to put its value in the file. A stand-in string
  // would be counted `unreadable` and the sealed file would prove nothing about what it
  // carries.
  //
  // `btc_address` is a foreign provider name, kept here to exercise the path a restore
  // takes for one. It is not where a wallet address lives: `AccountsService.create`
  // writes that in the clear on `Account.connectorMeta`, so both shapes of file already
  // carry it and no passphrase adds it.
  await prisma.credential.create({
    data: {
      userId,
      provider: 'btc_address',
      label: 'Grimoire',
      ...secrets.encrypt(WALLET_ADDRESS, secretContext.credential(userId, 'btc_address')),
      meta: { chain: 'btc' },
    },
  });
  await prisma.apiKey.create({
    data: { userId, name: 'Grafana', keyHash: 'hash', prefix: 'sk_abc', scopes: ['accounts:read'] },
  });

  return userId;
}

describe.skipIf(!LIVE_DB_URL)('the backup, against a real database', () => {
  const open = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: LIVE_DB_URL }) });

  const build = (prisma: PrismaClient) =>
    new DataIoService(prisma as unknown as PrismaService, secretCrypto, backupCrypto);

  it.skipIf(!SEEDING)('fills an account and takes the export', { timeout: 120_000 }, async () => {
    const prisma = open();
    try {
      const service = build(prisma);
      const userId = await garnish(prisma, secretCrypto);
      mkdirSync(DUMPS, { recursive: true });
      // Both shapes of the same account, taken one after the other so the only
      // difference between the two files is the passphrase.
      writeFileSync(
        join(DUMPS, 'export.json'),
        JSON.stringify(await service.exportFile(userId, 'full'), null, 2),
      );
      writeFileSync(
        join(DUMPS, 'sealed.json'),
        JSON.stringify(await service.exportFile(userId, 'full', PASSPHRASE), null, 2),
      );
      writeFileSync(
        join(DUMPS, 'before.json'),
        JSON.stringify(await ownedBy(prisma, userId), null, 2),
      );
    } finally {
      await prisma.$disconnect();
    }
  });

  /**
   * Before the two comparisons below are believed: everything the inventory says a
   * backup carries is a column one of them actually looks at.
   *
   * `backup-coverage.test.ts` holds that inventory against the schema and never opens an
   * export, so a column it files as carried and the exporter stops writing stays green
   * there for ever. Only this file reads an export back, and it reads it through
   * `ownedBy`, a projection typed by hand: a column missing from that projection is a
   * column no guard in the repository compares, which is how ten of them stood on the
   * morning of 2026-10-12. This case is what makes the eleventh red instead.
   */
  it.skipIf(SEEDING)('looks at every column the inventory says a backup carries', () => {
    const before = JSON.parse(readFileSync(join(DUMPS, 'before.json'), 'utf8')) as Row;
    const missing: string[] = [];
    for (const [model, { carried }] of Object.entries(INVENTORY)) {
      const columns = Object.keys(carried);
      if (!columns.length) continue;
      const path = PROJECTED[model];
      expect(path, `${model} has no place in the projection`).toBeTypeOf('string');
      const compared = keysAt(before, path!);
      // Gathered rather than asserted model by model, so one run names every hole.
      for (const column of columns) {
        if (!compared.has(RENAMED[`${model}.${column}`] ?? column)) {
          missing.push(`${model}.${column}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it.skipIf(SEEDING)(
    'brings every column back into an empty database',
    { timeout: 120_000 },
    async () => {
      const prisma = open();
      try {
        const service = build(prisma);
        const file = JSON.parse(readFileSync(join(DUMPS, 'export.json'), 'utf8'));
        const before = JSON.parse(readFileSync(join(DUMPS, 'before.json'), 'utf8')) as Row;

        // The reader signs up again on a fresh instance, then restores.
        const { id: userId } = await prisma.user.create({
          data: {
            email: 'roundtrip@example.test',
            username: 'roundtrip',
            passwordHash: 'not-a-real-hash',
          },
        });
        const report = await service.import(userId, file);
        const after = await ownedBy(prisma, userId);
        expect(report.encryption).toBe('none');

        // Column by column, everything the export carries came back the way it left.
        for (const table of Object.keys(before)) {
          if ((PLAIN_LEAVES_BEHIND as readonly string[]).includes(table)) continue;
          expect(after[table], table).toEqual(before[table]);
        }
        // And the ones it leaves behind came back empty rather than half-filled.
        for (const table of PLAIN_LEAVES_BEHIND) {
          expect(before[table], table).not.toEqual([]);
          expect(after[table], table).toEqual([]);
        }
        // Three sentences, not one: the table no file carries, the second factor no file
        // carries either, and the secrets this file left out for being in the clear.
        expect(report.skipped.map((s) => s.what).sort()).toEqual([
          'apiKeys',
          'credentials',
          'secondFactor',
        ]);

        // The stronger statement: exporting the restored account gives the same file.
        const again = await service.export(userId, 'full');
        expect({ ...again, exportedAt: '' }).toEqual({ ...file, exportedAt: '' });
      } finally {
        await prisma.$disconnect();
      }
    },
  );

  /**
   * The same wipe, restored from the sealed file instead.
   *
   * This is the half the plain file cannot prove: the secrets are in there, they come out
   * readable, and they are re-encrypted under the key of the instance that received them,
   * which here is deliberately not the key that wrote them.
   */
  it.skipIf(SEEDING)(
    'brings the secrets back out of the sealed file',
    { timeout: 120_000 },
    async () => {
      const prisma = open();
      try {
        const service = build(prisma);
        const sealed = JSON.parse(readFileSync(join(DUMPS, 'sealed.json'), 'utf8'));
        const before = JSON.parse(readFileSync(join(DUMPS, 'before.json'), 'utf8')) as Row;

        // Nothing of the payload is legible in the file itself.
        expect(sealed.badlenEncryptedBackup).toBe(1);
        expect(JSON.stringify(sealed)).not.toContain(WALLET_ADDRESS);

        const { id: userId } = await prisma.user.create({
          data: {
            email: 'roundtrip-sealed@example.test',
            username: 'roundtrip-sealed',
            passwordHash: 'not-a-real-hash',
          },
        });
        const report = await service.import(userId, { ...sealed, passphrase: PASSPHRASE });
        const after = await ownedBy(prisma, userId);
        expect(report.encryption).toBe('passphrase');

        for (const table of Object.keys(before)) {
          if ((NEVER_CARRIED as readonly string[]).includes(table)) continue;
          expect(after[table], table).toEqual(before[table]);
        }
        for (const table of NEVER_CARRIED) {
          expect(after[table], table).toEqual([]);
        }
        // The two things no file carries are still named, and the credentials are not:
        // they arrived. A passphrase opens the provider keys and only those, which is
        // exactly why the second factor is named here too.
        expect(report.skipped.map((s) => s.what)).toEqual(['apiKeys', 'secondFactor']);
        expect(report.restored.credentials).toBe(1);

        // The address itself, not merely a row bearing its provider: read back out of the
        // column the restore wrote, through the key the restore encrypted it with.
        const row = await prisma.credential.findFirstOrThrow({
          where: { userId, provider: 'btc_address' },
        });
        expect(secretCrypto.decrypt(row, secretContext.credential(userId, 'btc_address'))).toBe(
          WALLET_ADDRESS,
        );
      } finally {
        await prisma.$disconnect();
      }
    },
  );
});

import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { transactionSearchText } from '@badlen/shared';
import { Prisma, PrismaClient } from '../generated/prisma/client';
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

type Row = Record<string, unknown>;
type Owned = Record<string, Row[]>;

const SCHEMA = readFileSync(join(__dirname, '../../prisma/schema.prisma'), 'utf8');

/** `Model.column` -> its literal `@default`: what a restore that dropped the column would write. */
const DEFAULTS = new Map(
  [...SCHEMA.matchAll(/^model (\w+) \{(.*?)^\}/gms)].flatMap((m) =>
    [...m[2]!.matchAll(/^\s*(\w+)\s.*@default\(([^()]*)\)/gm)].map(
      (d) => [`${m[1]}.${d[1]}`, d[2]!] as const,
    ),
  ),
);

/** Dates the product only ever writes as a day, and the file carries as a day. */
const DAYS = ['LifeEvent.startsOn', 'LifeEvent.endsOn', 'PriceHistory.date'];

/** One secret stored in four columns, and one value in the file and in the comparison. */
const SECRET_COLUMNS = ['ciphertext', 'iv', 'authTag', 'keyId'];

/** Models whose rows no file carries, in any shape: every one of their columns is left out. */
const NEVER_CARRIED = Object.keys(INVENTORY).filter(
  (m) => !Object.keys(INVENTORY[m]!.carried).length && ownedWhere(m, ''),
);

/** What the plain file leaves behind on top: the credentials only a sealed file carries. */
const PLAIN_LEAVES_BEHIND = [...NEVER_CARRIED, 'Credential'];

/** Where a model's rows of one reader are, or null for the instance's own table. */
function ownedWhere(model: string, userId: string): object | null {
  const { carried, leftOut } = INVENTORY[model]!;
  const has = (column: string) => column in carried || column in leftOut;
  if (model === 'User') return { id: userId };
  if (has('userId')) return { userId };
  if (has('accountId')) return { account: { userId } };
  if (has('assetId')) return { asset: { userId } };
  return null;
}

/**
 * Every row a reader owns in every model of the schema, projected onto the columns
 * `backup-inventory.ts` says a backup carries: the column list is the schema's, held there
 * by `backup-coverage.test.ts`, so a column filed as carried is compared without anyone
 * typing it here. Ids are new after a restore, so a foreign key is compared by what it
 * points at, and a row inside an account keeps the account it sits in.
 */
async function ownedBy(prisma: PrismaClient, userId: string): Promise<Owned> {
  const table = prisma as unknown as Record<string, { findMany(q: object): Promise<Row[]> }>;
  const read = (model: string) =>
    table[model[0]!.toLowerCase() + model.slice(1)]!.findMany({
      where: ownedWhere(model, userId),
    });
  const categories = await read('Category');
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const named = new Map<unknown, string>([
    ...(await read('Account')).map((a) => [a.id, `account ${a.name} ${a.institution}`] as const),
    ...(await read('Asset')).map((a) => [a.id, `asset ${a.name}`] as const),
    ...categories.map(
      (c) =>
        [c.id, `category ${c.parentId ? `${catName.get(c.parentId)}/` : ''}${c.name}`] as const,
    ),
  ]);
  const plain = (v: unknown): unknown =>
    v instanceof Date
      ? v.toISOString()
      : Prisma.Decimal.isDecimal(v)
        ? v.toString()
        : Array.isArray(v)
          ? v.map(plain)
          : (named.get(v) ?? v);

  const owned: Owned = {};
  for (const [model, { carried, leftOut }] of Object.entries(INVENTORY)) {
    if (!ownedWhere(model, userId)) continue;
    const columns = [...Object.keys(carried), ...('accountId' in leftOut ? ['accountId'] : [])];
    owned[model] = (await read(model))
      .map((row) => {
        const out: Row = {};
        for (const c of columns) {
          if (!SECRET_COLUMNS.includes(c)) out[c] = plain(row[c]);
        }
        // The secret read through the key of whichever instance holds it: the ciphertext
        // is the one thing a restore legitimately writes anew.
        if (model === 'Credential') {
          out.secret = secretCrypto.decrypt(
            row as never,
            secretContext.credential(userId, row.provider as string),
          );
        }
        return out;
      })
      .sort(byContent);
  }
  return owned;
}

const byContent = (a: Row, b: Row) => JSON.stringify(a).localeCompare(JSON.stringify(b));

/** An account as the plain file brings it back: a bank link rides only in the sealed one. */
const unlinked = (row: Row): Row =>
  (row.connectorMeta as { provider?: string } | null)?.provider === 'enablebanking'
    ? { ...row, syncMode: 'manual', connectorMeta: null }
    : row;

/**
 * Whether a value can tell a carried column from a lost one: a restore that dropped it
 * writes null, an empty value or the schema default, and a date it cut to the day reads
 * midnight.
 */
function proves(model: string, column: string, v: unknown): boolean {
  const json = JSON.stringify(v);
  const fallback = DEFAULTS.get(`${model}.${column}`);
  if (v === null || v === '' || json === '[]' || json === '{}') return false;
  if (json === fallback || JSON.stringify(json) === fallback) return false;
  return !(
    typeof v === 'string' &&
    v.endsWith('T00:00:00.000Z') &&
    !DAYS.includes(`${model}.${column}`)
  );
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
    data: {
      userId,
      note: 'Rien ne presse.',
      contacts: 'Le notaire du village.',
      papers: 'Classeur bleu.',
      untracked: 'Une montre de famille.',
      showAmounts: false,
    },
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
  // A token named by its contract and priced in dollars, which no other asset here is.
  const token = await prisma.asset.create({
    data: {
      userId,
      kind: 'crypto',
      contract: '0x00000000000000000000000000000000000000aa',
      ticker: 'TKN',
      name: 'Jeton Exemple',
      currency: 'USD',
    },
  });

  // Older than the accounts whose names they share, so a reference resolved by name alone
  // lands on them: a goal, an event and a loan below point at the younger of each pair.
  await prisma.account.create({
    data: { userId, name: 'Compte courant', type: 'checking', institution: 'Banque Mesange' },
  });
  await prisma.account.create({
    data: { userId, name: 'Maison Nantes', type: 'real_estate', institution: 'Office notarial' },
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
      currency: 'USD',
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
      // Not midnight: the export writes the day only when that loses nothing.
      openedAt: new Date('2020-09-01T09:30:00.000Z'),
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

  await prisma.account.create({
    data: {
      userId,
      name: 'Compte joint',
      type: 'checking',
      institution: 'Banque Colibri',
      syncMode: 'connector',
      connectorMeta: {
        provider: 'enablebanking',
        sessionId: '00000000-0000-4000-8000-0000000000b1',
        accountUid: '00000000-0000-4000-8000-0000000000b2',
        bank: { name: 'Banque Colibri', country: 'FR' },
      },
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
      {
        accountId: cto.id,
        date: new Date('2026-03-15T16:45:00.000Z'),
        balance: '20310.75',
        currency: 'USD',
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
        entryDate: new Date('2025-06-01T14:05:00.000Z'),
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
      {
        accountId: cto.id,
        date: new Date('2026-02-03T12:00:00.000Z'),
        amount: '-12.40',
        currency: 'USD',
        label: 'Frais de garde',
        searchText: transactionSearchText('Frais de garde'),
        type: 'fee',
        source: 'import',
        dedupHash: '2026-02-03|-12.40|frais de garde',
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
      // A lot an old importer filed at noon, in the currency of the asset it bought.
      {
        userId,
        accountId: cto.id,
        assetId: token.id,
        securityName: 'Jeton Exemple',
        date: new Date('2025-12-01T12:00:00.000Z'),
        side: 'buy',
        quantity: '0.000000000000000001',
        unitPrice: '1234.567890123456789',
        amount: '0.01',
        currency: 'USD',
        source: 'manual',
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
      {
        userId,
        date: new Date('2026-03-01T18:00:00.000Z'),
        gross: '351500.00',
        liabilities: '209600.00',
        net: '141900.00',
        breakdown: { equity: '19700.00', realEstate: '312000.00' },
      },
    ],
  });
  await prisma.priceHistory.createMany({
    data: [
      { assetId: etf.id, date: new Date('2026-02-27'), price: '101.23' },
      { assetId: etf.id, date: new Date('2026-02-28'), price: '101.90' },
      { assetId: btc.id, date: new Date('2026-02-28'), price: '58000' },
      { assetId: token.id, date: new Date('2026-02-28'), price: '1.0425', currency: 'USD' },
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
  await prisma.relay.create({
    data: {
      userId,
      relativeName: 'Camille',
      relativeEmail: 'relay@example.test',
      inviteTokenHash: 'invite-hash',
    },
  });
  await prisma.relayEvent.create({ data: { userId, kind: 'armed' } });
  await prisma.refreshToken.create({
    data: { userId, tokenHash: 'refresh-hash', expiresAt: new Date('2030-01-01T00:00:00.000Z') },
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
   * Before the two comparisons below are believed: the fixture holds, in every column a
   * backup carries, a value that a lost column could not come back as. A column compared
   * across two nulls, two defaults or two midnights is a column nobody compared, so a
   * column added to the schema and filed as carried is red here until the fixture fills it,
   * and red below until the export and the restore both carry it.
   */
  it.skipIf(SEEDING)('fills every column a backup carries with a value a loss would change', () => {
    const before = JSON.parse(readFileSync(join(DUMPS, 'before.json'), 'utf8')) as Owned;
    const unproven: string[] = [];
    for (const [model, { carried }] of Object.entries(INVENTORY)) {
      for (const column of Object.keys(carried)) {
        const key = SECRET_COLUMNS.includes(column) ? 'secret' : column;
        if (!(before[model] ?? []).some((row) => proves(model, column, row[key]))) {
          unproven.push(`${model}.${column}`);
        }
      }
    }
    // Every table no file carries is filled too, so its absence is proven and not merely unobserved.
    for (const model of PLAIN_LEAVES_BEHIND) {
      if (!before[model]?.length) unproven.push(model);
    }
    expect(unproven).toEqual([]);
  });

  it.skipIf(SEEDING)(
    'brings every column back into an empty database',
    { timeout: 120_000 },
    async () => {
      const prisma = open();
      try {
        const service = build(prisma);
        const file = JSON.parse(readFileSync(join(DUMPS, 'export.json'), 'utf8'));
        const before = JSON.parse(readFileSync(join(DUMPS, 'before.json'), 'utf8')) as Owned;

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

        // Column by column, everything the export carries came back the way it left, and
        // the tables it leaves behind came back empty rather than half-filled.
        for (const model of Object.keys(before)) {
          const left = PLAIN_LEAVES_BEHIND.includes(model);
          const rows =
            model === 'Account' ? before[model]!.map(unlinked).sort(byContent) : before[model];
          expect(after[model], model).toEqual(left ? [] : rows);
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
        const before = JSON.parse(readFileSync(join(DUMPS, 'before.json'), 'utf8')) as Owned;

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

        for (const model of Object.keys(before)) {
          const left = NEVER_CARRIED.includes(model);
          expect(after[model], model).toEqual(left ? [] : before[model]);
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

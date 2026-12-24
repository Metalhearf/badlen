/**
 * The third family: a reader's database built to hurt, so the roundtrip has something
 * harder than life to carry.
 *
 * ## Why a generator and not a fixture file
 *
 * The demonstration account proves the bench works, and a copy of a real database proves
 * the bench survives real data. Neither proves anything about the cases a real database
 * happens not to hold: a quantity with eighteen decimals, a balance dated 1900, a label
 * carrying a newline, an account nobody ever entered anything into. A gap only shows on
 * a row that exists, so those rows have to be written on purpose.
 *
 * Every row below is planted for one named reason, and the list it prints is that
 * inventory, so a gap the bench reports can be read back to the case that provoked it.
 *
 * ## Written with Prisma, on purpose
 *
 * The create routes validate, and their validation is precisely what keeps some of
 * these values out of an ordinary database: `@IsIn(ACCOUNT_TYPES)` refuses an unknown
 * type, a DTO refuses a quantity of thirty-eight digits. The path under test is the
 * export and the restore, not the create routes, and both of them read the database
 * rather than a DTO. So the rows go in through the client, exactly as a migration from
 * another product would put them in, and the reader registers over HTTP so the password
 * and the account are the product's own.
 *
 * ## Running it
 *
 *   node tools/edge-fixtures.mjs \
 *     --db 'postgresql://ar:ar@127.0.0.1:55440/ar?schema=public' \
 *     --api http://127.0.0.1:3055/api
 *
 * It prints the reader it made and the exact `roundtrip.mjs` command that measures them.
 *
 * | Flag        | Default                     | What it is                            |
 * | ----------- | --------------------------- | ------------------------------------- |
 * | `--db`      | `DATABASE_URL`, then `.env` | The database to write into.           |
 * | `--api`     | `http://127.0.0.1:3055/api` | The API that registers the reader.    |
 * | `--email`   | `edge-cases@bench.invalid`  | Who the rows belong to.               |
 * | `--replace` | unset                       | Deletes that one reader first, by id. |
 */

import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';

import { transactionSearchText } from '../packages/shared/dist/index.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const API_DIR = join(ROOT, 'apps', 'api');

// The client is apps/api's, and it ships as ES modules only, which a `require` cannot load:
// the path is resolved from apps/api and imported.
const require = createRequire(join(API_DIR, 'package.json'));
const fromApi = (specifier) => import(pathToFileURL(require.resolve(specifier)).href);
const { default: postgres, BigNumber } = await fromApi('@prisma/orm-postgres/runtime');
const { contractFromJson } = await fromApi('@prisma/orm-postgres/static');

/** A numeric column takes a BigNumber and refuses a string. */
const big = (figure) => new BigNumber(figure);

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);

function databaseUrl() {
  const given = arg('db', process.env.DATABASE_URL);
  if (given) return given;
  const env = readFileSync(join(API_DIR, '.env'), 'utf8');
  const line = env.split('\n').find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('No --db, no DATABASE_URL and none in apps/api/.env');
  return line.slice('DATABASE_URL='.length).trim();
}

const DB_URL = databaseUrl();
const API = arg('api', 'http://127.0.0.1:3055/api').replace(/\/$/, '');
const EMAIL = arg('email', 'edge-cases@bench.invalid');
const PASSWORD = 'AllerRetourDuBanc2026!';

if (/:(5432|5173|3001)\//.test(DB_URL)) {
  console.error(`Refusing ${DB_URL}: that is the running instance. Start a postgres of your own.`);
  process.exit(1);
}

/* ------------------------------------------------------------------- the cases */

/**
 * The unusual texts, one per way a string can go wrong between a database, a JSON file
 * and a database again. No NUL byte anywhere: PostgreSQL refuses one in a text column,
 * so a row carrying one is a row no reader can own.
 */
const TEXT = {
  accents: 'Épargne « Café » à l’Ouest, le garçon naïf a payé 12 €',
  // The same letters as `accents` spells them, in the other normal form: e + U+0301
  // rather than U+00E9. Two different strings that look identical on screen.
  combining: 'Café dècalé (NFD)',
  emoji: 'Vacances \u{1F468}‍\u{1F469}‍\u{1F467}‍\u{1F466} \u{1F3DD}️ \u{1F4B8}',
  rtl: 'شراء أسهم / חשבון חיסכון',
  control: 'Deux lignes\nune tabulation\tune barre \\ et des "guillemets" et des \'apostrophes\'',
  injection: '<script>alert("x")</script> & %s $1 {{moustache}} ${dollar} \'; DROP TABLE --',
  cjk: '株式会社テスト / 中文帳戶 / 한국어 계좌',
  symbols: 'Δ ± ≠ ∑ ½ ¾ ‰ € £ ¥ ₿ №',
  long: `Libelle tres long ${'x'.repeat(2000)} fin`,
  blank: '   ',
};

/** The instants a date column is asked to survive, all of them stored as they read. */
const WHEN = {
  veryOld: new Date('1900-01-01T00:00:00.000Z'),
  epoch: new Date('1970-01-01T00:00:00.000Z'),
  offMidnight: new Date('2024-02-29T13:37:42.123Z'), // a leap day, and not midnight
  y2038: new Date('2038-01-19T03:14:08.000Z'),
  lastMillisecond: new Date('2099-12-31T23:59:59.999Z'),
  veryFar: new Date('2999-12-31T00:00:00.000Z'),
};

/** Money at the width its column allows, and at the smallest step it can hold. */
const MONEY = {
  // Decimal(38, 8): thirty digits before the point, eight after.
  hugeQuantity: big('123456789012345678901234.56789012'),
  tiniestPrice: big('0.00000001'),
  // Decimal(38, 18) on a holding's quantity: twenty before the point, eighteen after.
  hugeHolding: big('99999999999999999999.123456789012345678'),
  tiniestHolding: big('0.000000000000000001'),
  // Decimal(38, 2), the widest a signed amount gets.
  hugeAmount: big('999999999999999999999999999999999999.99'),
  negativeCent: big('-0.01'),
  zero: big('0.00'),
  // Decimal(6, 4) on a TER, Decimal(9, 4) on a loan rate: both at their ceiling.
  hugeTer: big('99.9999'),
  hugeRate: big('99999.9999'),
};

const CASES = [];
const planted = (n) => CASES.push(n);

/* -------------------------------------------------------------------- the walk */

async function register() {
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: EMAIL,
      username: EMAIL.split('@')[0]
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 30),
      password: PASSWORD,
    }),
  });
  if (!res.ok) throw new Error(`register -> ${res.status} ${(await res.text()).slice(0, 300)}`);
}

async function main() {
  // The contract the API's own client runs by, opened as apps/api/src/prisma/db.ts opens it.
  const contract = contractFromJson(
    JSON.parse(readFileSync(join(API_DIR, 'src', 'prisma', 'contract.json'), 'utf8')),
  );
  const db = postgres({ contract, url: DB_URL, verifyContractSignature: false });

  const existing = await db.orm.public.User.where({ email: EMAIL }).first();
  if (existing && !flag('replace')) {
    throw new Error(`${EMAIL} already exists. Pass --replace to delete that one reader first.`);
  }
  if (existing) await db.orm.public.User.where({ id: existing.id }).deleteFirst();

  await register();
  const user = await db.orm.public.User.where({ email: EMAIL }).first();
  if (!user) throw new Error('The registration answered but wrote no user.');
  const userId = user.id;

  /* --- the reader themself ------------------------------------------------- */

  await db.orm.public.User.where({ id: userId }).updateFirst({
    firstName: 'Jérôme-Ælfred',
    lastName: TEXT.cjk,
    // Nested, with a null, an empty array, an empty object, an accented key and a
    // number that is not an integer: everything a Json column can be asked to hold.
    investorProfile: {
      birthDate: '1962-02-29',
      employment: 'indépendant',
      dependents: 0,
      homeowner: true,
      salaryEur: 12345.67,
      taxRatePct: 30.5,
      notes: TEXT.control,
      'clé accentuée': [1, 2, null, { imbriqué: [] }],
      vide: {},
    },
    preferences: {
      palette: 'nuit',
      themeMode: 'dark',
      language: 'fr',
      privacy: false,
      hiddenTiles: ['fire', 'goals'],
      dateFormat: 'dd/MM/yyyy',
      nested: { deep: { deeper: { value: null } } },
    },
  });
  planted('User: prénom accentué, nom en CJK, investorProfile et preferences en JSON imbriqué');

  /* --- categories ---------------------------------------------------------- */

  const root = await db.orm.public.Category.create({ userId, name: TEXT.accents });
  const child = await db.orm.public.Category.create({
    userId,
    name: 'Sous-catégorie',
    parentId: root.id,
  });
  // The same name twice, under two different parents: the unique index allows it, and
  // the file names a category by its name alone.
  const otherRoot = await db.orm.public.Category.create({ userId, name: TEXT.emoji });
  await db.orm.public.Category.create({ userId, name: 'Sous-catégorie', parentId: otherRoot.id });
  const orphanCat = await db.orm.public.Category.create({ userId, name: TEXT.rtl });
  planted('Catégories: un nom accentué, un nom en emoji, et « Sous-catégorie » sous deux parents');

  await db.orm.public.CategoryRule.create({
    userId,
    pattern: TEXT.injection,
    categoryId: root.id,
    priority: 42,
  });
  await db.orm.public.CategoryRule.create({
    userId,
    pattern: TEXT.combining,
    categoryId: child.id,
    priority: 0,
  });
  planted('Règles: un motif avec des caractères de balisage, un autre en forme NFD');

  /* --- assets -------------------------------------------------------------- */

  const held = await db.orm.public.Asset.create({
    userId,
    kind: 'etf',
    isin: 'FR0000000001',
    ticker: 'ÉDF.PA',
    name: `ETF ${TEXT.symbols}`,
    currency: 'EUR',
    ter: MONEY.hugeTer,
  });
  // A line with no lot behind it: the holding exists, nothing was ever entered as a buy.
  const noTrade = await db.orm.public.Asset.create({
    userId,
    kind: 'stock',
    isin: null,
    ticker: '',
    name: TEXT.blank,
    currency: 'USD',
  });
  // A support nothing points at at all: no holding, no lot. It is here so a restore that
  // drops it cannot do so in silence.
  const unreferenced = await db.orm.public.Asset.create({
    userId,
    kind: 'crypto',
    coingeckoId: 'bitcoin',
    name: `Support orphelin ${TEXT.rtl}`,
    currency: 'BTC',
    ter: null,
  });
  planted('Supports: un ticker vide, un nom fait d’espaces, un support que rien ne pointe');

  await db.orm.public.PriceHistory.createAndCount([
    { assetId: held.id, date: WHEN.veryOld, price: MONEY.tiniestPrice, currency: 'EUR' },
    { assetId: held.id, date: WHEN.offMidnight, price: big('1234.56789012'), currency: 'EUR' },
    { assetId: held.id, date: WHEN.veryFar, price: MONEY.hugeQuantity, currency: 'EUR' },
    // The same day, two currencies: the unique index is on the three columns together.
    { assetId: unreferenced.id, date: WHEN.epoch, price: big('0.00000002'), currency: 'USD' },
    { assetId: unreferenced.id, date: WHEN.epoch, price: big('0.00000003'), currency: 'EUR' },
  ]);
  planted('Cours: un prix au cent-millionième, un autre à 24 chiffres, deux devises le même jour');

  /* --- accounts ------------------------------------------------------------ */

  const property = await db.orm.public.Account.create({
    userId,
    name: `Maison ${TEXT.accents}`,
    type: 'real_estate',
    institution: null,
    currency: 'EUR',
    openedAt: WHEN.veryOld,
    realEstateKind: 'residence_principale',
    areaSqm: 118,
    address: TEXT.control,
    builtYear: 1903,
    details: { dpe: 'D', pieces: 5, atouts: ['jardin', 'garage'], travaux: null },
  });
  const loan = await db.orm.public.Account.create({
    userId,
    name: 'Prêt adossé',
    type: 'loan',
    institution: '', // empty and not null: two states the schema keeps apart
    currency: 'EUR',
    openedAt: WHEN.offMidnight,
    loanOriginalPrincipal: big('-250000.00'),
    loanRatePct: MONEY.hugeRate,
    loanTermMonths: 300,
    linkedAccountId: property.id,
  });
  planted('Comptes: un immobilier daté de 1900 avec sa fiche JSON, un prêt qui le pointe');
  planted('Compte: un établissement à chaîne vide, distinct d’un établissement absent');

  // Two accounts of the same name, told apart by their establishment alone: the export
  // identifies an account by its name, so a restore that matches on the name alone merges
  // these two.
  const twinA = await db.orm.public.Account.create({
    userId,
    name: 'Livret A',
    type: 'savings',
    institution: 'Banque A',
    currency: 'EUR',
  });
  const twinB = await db.orm.public.Account.create({
    userId,
    name: 'Livret A',
    type: 'savings',
    institution: 'Banque B',
    currency: 'EUR',
  });
  planted('Comptes: deux « Livret A », que seul l’établissement départage');

  // An account nobody ever entered anything into.
  await db.orm.public.Account.create({
    userId,
    name: TEXT.long,
    type: 'other',
    currency: 'JPY',
    archivedAt: WHEN.lastMillisecond,
  });
  planted('Compte: aucune opération, aucun solde, aucune ligne, un libellé de 2 000 caractères');

  // A type no create route accepts, which a restore writes verbatim.
  await db.orm.public.Account.create({
    userId,
    name: TEXT.emoji,
    type: 'un_type_que_le_produit_ne_connait_pas',
    currency: 'CHF',
    syncMode: 'connector',
    connectorMeta: { chain: 'ethereum', address: '0xABCdef0123456789', extra: [null, true] },
    iban: 'FR7600000000001234567890134',
    bic: 'COLIFR0P',
    costBasis: MONEY.zero,
    contributionsEur: big('150000.00'),
    contributionsStatedAt: WHEN.offMidnight,
  });
  planted('Compte: un type hors liste, un IBAN, un BIC, un coût de revient à zéro');

  const brokerage = await db.orm.public.Account.create({
    userId,
    name: 'CTO à tout casser',
    type: 'cto',
    institution: 'Courtier',
    currency: 'EUR',
  });

  /* --- holdings ------------------------------------------------------------ */

  await db.orm.public.Holding.createAndCount([
    {
      accountId: brokerage.id,
      assetId: held.id,
      quantity: MONEY.hugeHolding,
      costBasis: MONEY.hugeAmount,
      feesTotal: MONEY.zero,
      entryDate: WHEN.veryOld,
      worthlessAt: null,
    },
    {
      accountId: brokerage.id,
      assetId: noTrade.id,
      quantity: MONEY.tiniestHolding,
      costBasis: null,
      feesTotal: null,
      entryDate: null,
      worthlessAt: WHEN.offMidnight,
    },
  ]);
  planted('Lignes: une quantité à 18 décimales, une autre au plus petit pas, une ligne sans lot');
  planted('Ligne: déclarée sans valeur à une heure qui n’est pas minuit');

  /* --- trades -------------------------------------------------------------- */

  const trade = (over) => ({
    userId,
    accountId: brokerage.id,
    assetId: held.id,
    isin: 'FR0000000001',
    securityName: `ETF ${TEXT.symbols}`,
    date: WHEN.epoch,
    side: 'buy',
    quantity: big('1.00000000'),
    unitPrice: big('10.00000000'),
    amount: big('10.00'),
    fee: null,
    currency: 'EUR',
    source: 'manual',
    ...over,
  });

  await db.orm.public.Trade.createAndCount([
    trade({
      quantity: MONEY.hugeQuantity,
      unitPrice: MONEY.tiniestPrice,
      amount: MONEY.hugeAmount,
    }),
    // A lot with no price: a free share, a transfer in, a gift.
    trade({ unitPrice: big('0.00000000'), amount: MONEY.zero, date: WHEN.offMidnight }),
    // No asset at all, only the name it had: a line sold out years ago.
    trade({
      assetId: null,
      isin: null,
      securityName: TEXT.rtl,
      side: 'sell',
      quantity: MONEY.tiniestPrice,
      date: WHEN.veryFar,
      fee: MONEY.negativeCent,
      currency: 'USD',
      source: null,
    }),
    // The very same lot twice, to the cent and to the millisecond.
    trade({ date: WHEN.y2038 }),
    trade({ date: WHEN.y2038 }),
  ]);
  planted('Lots: un lot sans prix, un lot sans support, un lot au 30e chiffre, deux lots jumeaux');

  /* --- balances ------------------------------------------------------------ */

  await db.orm.public.ManualBalance.createAndCount([
    {
      accountId: twinA.id,
      date: WHEN.veryOld,
      balance: MONEY.negativeCent,
      currency: 'EUR',
      changeKind: null,
    },
    {
      accountId: twinA.id,
      date: WHEN.offMidnight,
      balance: MONEY.zero,
      currency: 'EUR',
      changeKind: 'earnings',
    },
    {
      accountId: twinA.id,
      date: WHEN.lastMillisecond,
      balance: big('22950.00'),
      currency: 'EUR',
      changeKind: 'transfer',
    },
    { accountId: twinB.id, date: WHEN.veryOld, balance: big('1.00'), currency: 'JPY' },
    { accountId: loan.id, date: WHEN.y2038, balance: big('-249999.99'), currency: 'EUR' },
  ]);
  planted('Soldes: un en 1900, un à la dernière milliseconde de 2099, un négatif, un à zéro');

  /* --- transactions -------------------------------------------------------- */

  let n = 0;
  const op = (over) => {
    const label = over.label ?? 'Opération';
    n += 1;
    return {
      accountId: twinA.id,
      date: WHEN.offMidnight,
      amount: MONEY.negativeCent,
      currency: 'EUR',
      type: null,
      fee: null,
      tax: null,
      categoryId: null,
      note: null,
      source: 'manual',
      ...over,
      label,
      searchText: transactionSearchText(label, over.note ?? null),
      dedupHash: `edge-fixture:${n}`,
    };
  };

  await db.orm.public.Transaction.createAndCount([
    op({ label: TEXT.accents, note: TEXT.combining, categoryId: root.id, type: 'expense' }),
    op({ label: TEXT.emoji, note: TEXT.emoji, categoryId: child.id, amount: MONEY.hugeAmount }),
    op({ label: TEXT.rtl, categoryId: orphanCat.id, currency: 'JPY', date: WHEN.veryOld }),
    op({ label: TEXT.control, note: TEXT.injection, fee: MONEY.zero, tax: MONEY.zero }),
    op({ label: TEXT.injection, categoryId: null, amount: MONEY.zero, source: null }),
    op({ label: TEXT.cjk, date: WHEN.veryFar, type: 'income', amount: big('1234567.89') }),
    op({ label: TEXT.blank, date: WHEN.lastMillisecond, source: 'import' }),
    op({
      label: TEXT.long,
      date: WHEN.epoch,
      fee: big('0.01'),
      tax: big('0.02'),
      categoryId: root.id,
    }),
    op({ accountId: brokerage.id, label: 'Dividende sans catégorie', date: WHEN.y2038 }),
    op({ accountId: loan.id, label: 'Échéance', amount: big('-1250.00'), date: WHEN.offMidnight }),
  ]);
  planted('Opérations: une sans catégorie, une à zéro, une à 36 chiffres, une au centime négatif');
  planted('Opérations: frais et taxe à zéro, distingués de frais et taxe absents');

  await db.orm.public.DeletedTransaction.createAndCount([
    { accountId: twinA.id, dedupHash: 'edge-fixture:tombstone', deletedAt: WHEN.offMidnight },
    { accountId: brokerage.id, dedupHash: TEXT.injection, deletedAt: WHEN.veryOld },
  ]);
  planted('Pierres tombales: deux, dont une dont l’empreinte porte des caractères de balisage');

  /* --- goals, course, achievements, snapshots ------------------------------ */

  await db.orm.public.Goal.create({
    userId,
    kind: 'cushion',
    name: `Matelas ${TEXT.symbols}`,
    icon: null,
    targetAmount: big('18000.00'),
    monthlyExpenses: big('3000.00'),
    monthsCovered: 6,
    accountIds: [brokerage.id],
  });
  await db.orm.public.Goal.create({
    userId,
    kind: 'project',
    name: TEXT.emoji,
    icon: 'palmtree',
    targetAmount: MONEY.hugeAmount,
    horizonMonths: 240,
    contributionAmount: big('0.01'),
    contributionFrequency: 'quarter',
    accountIds: [property.id, loan.id],
  });
  planted('Objectifs: un matelas et un projet, financés par des comptes aux noms distincts');

  await db.orm.public.CourseProgress.create({
    userId,
    read: { 'chapitre-un': [0, 1, 2], 'chapitre-é': [] },
    quiz: { 'chapitre-un': { 0: [1, null, 2], 3: [] } },
  });
  await db.orm.public.UserAchievement.createAndCount([
    { userId, key: 'first-account', unlockedAt: WHEN.veryOld, seenAt: null },
    { userId, key: 'thème-choisi', unlockedAt: WHEN.offMidnight, seenAt: WHEN.lastMillisecond },
  ]);
  await db.orm.public.NetWorthSnapshot.createAndCount([
    {
      userId,
      date: WHEN.veryOld,
      gross: MONEY.zero,
      liabilities: MONEY.zero,
      net: MONEY.zero,
      breakdown: null,
    },
    {
      userId,
      date: WHEN.offMidnight,
      gross: MONEY.hugeAmount,
      liabilities: big('-0.01'),
      net: big('999999999999999999999999999999999999.98'),
      breakdown: { parClasse: { actions: 1.5, 'immobilier é': null }, parCompte: [] },
    },
  ]);
  planted('Progression, succès et instantanés: JSON imbriqués, un instantané sans ventilation');

  console.log(`\nreader: ${EMAIL} / ${PASSWORD}`);
  console.log(`\n${CASES.length} cas plantes:`);
  for (const [i, c] of CASES.entries()) console.log(`  ${String(i + 1).padStart(2)}. ${c}`);
  console.log('\nMesurez-les avec:\n');
  console.log(
    `  node tools/roundtrip.mjs --db '${DB_URL}' --api ${API} \\\n` +
      `    --user ${EMAIL} --password '${PASSWORD}' --scope full --label limites`,
  );

  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

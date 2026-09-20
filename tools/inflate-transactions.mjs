/**
 * Fills an account with a plausible run of operations, so a page can be measured at a
 * volume nobody owns yet.
 *
 * ## Why this exists
 *
 * The question it serves is "at how many rows does the operations list stop being
 * pleasant", and the seeded demonstration account holds 414 of them. The recipe that
 * used to answer it was thirteen SQL copies of those 414, each shifted back thirty days,
 * which produces the right row count and the wrong page: thirteen rows carry the same
 * label, the same amount and the same category, so a search matches in multiples of
 * thirteen, a filter selects in multiples of thirteen, and every string the browser
 * draws is one of forty-three. A list is measured for what it draws, so what it draws
 * has to look like a statement.
 *
 * So this generates instead of copying. The shape it aims at is the one a real reader's
 * database has: a spine of monthly commitments (the salary, the rent, the loan, the
 * subscriptions) that repeats every month by design, and around it a spread of one-off
 * spending drawn from a merchant list, each with its own amount band, its own category
 * and, one time in eight, a note in the reader's own words. Amounts land on the cents a
 * price actually has, dates avoid nothing but the future, and the whole run is dense
 * from the first day to today so that the top of a date-descending list is as varied as
 * its bottom.
 *
 * It never deletes: it counts what the account already has and adds the difference, so
 * asking for 20 000 twice is the second time a no-op.
 *
 * ## What stays true of the rows it writes
 *
 * - `searchText` is built by `transactionSearchText` from `@badlen/shared`, the one
 *   function every write path in the product uses. A row this writes is therefore found
 *   by the same search that finds a hand-entered one; folding it here by hand would
 *   measure a search against rows the product could never have stored.
 * - `dedupHash` is unique per account, which the schema enforces, so it carries the
 *   generator's own name and index and collides with nothing an import wrote.
 * - `source` is `'import'`, since that is what a run of five figures worth of operations
 *   would be in life, and the export is the only thing that reads the column.
 *
 * ## Running it
 *
 *   DATABASE_URL=postgresql://... TARGET=20000 node tools/inflate-transactions.mjs
 *
 * `DATABASE_URL` is read from `apps/api/.env` when the environment does not carry one,
 * which is where a worktree's own port is already written down. The running instance's
 * port is refused rather than warned about: this writes, and it must never write there.
 *
 * | Variable       | Default            | What it is                                    |
 * | -------------- | ------------------ | --------------------------------------------- |
 * | `DATABASE_URL` | `apps/api/.env`    | The database to fill.                         |
 * | `TARGET`       | `20000`            | How many operations the account should hold.  |
 * | `EMAIL`        | `demo@badlen.app`  | Whose account.                                |
 * | `YEARS`        | `12`               | How far back the run reaches from today.      |
 * | `SEED`         | `1`                | The PRNG seed, so two runs agree row for row. |
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
// By path and not by package name: the repository root declares no dependency on the
// workspace packages, so `@badlen/shared` does not resolve from `tools/`. Build it first
// (`pnpm --filter @badlen/shared build`) or this file is not there.
import { transactionSearchText } from '../packages/shared/dist/index.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API_DIR = join(ROOT, 'apps', 'api');

const TARGET = Number(process.env.TARGET ?? 20000);
const EMAIL = process.env.EMAIL ?? 'demo@badlen.app';
const YEARS = Number(process.env.YEARS ?? 12);
const SEED = Number(process.env.SEED ?? 1);

/** The connection string, from the environment or from where the API keeps its own. */
function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = readFileSync(join(API_DIR, '.env'), 'utf8');
  const line = env.split('\n').find((l) => l.startsWith('DATABASE_URL='));
  if (!line) throw new Error('No DATABASE_URL in the environment or in apps/api/.env');
  return line.slice('DATABASE_URL='.length).trim();
}

const DB_URL = databaseUrl();
if (/:(5432|5173|3001)\//.test(DB_URL)) {
  console.error(`Refusing ${DB_URL}: that is the running instance. Start a postgres of your own.`);
  process.exit(1);
}

/** mulberry32, so a bench that reruns compares two runs of the same rows. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The merchant list, with the band each one's amounts fall in and the category name it
 * belongs under. The names are the seeded taxonomy's, so a generated row lands in a
 * category the reader already has rather than inventing one; a name the account does not
 * carry leaves the row uncategorized, which is also what a statement looks like.
 */
const MERCHANTS = [
  ['Hyper Cabas Express', 12, 145, 'Alimentation'],
  ['Monoprix', 8, 95, 'Alimentation'],
  ['Intermarché', 15, 130, 'Alimentation'],
  ['Biocoop', 18, 88, 'Alimentation'],
  ['Boulangerie Léa', 2, 14, 'Alimentation'],
  ['Boucherie Saint-Michel', 11, 46, 'Alimentation'],
  ['Franprix', 6, 52, 'Alimentation'],
  ['Le Comptoir du Marché', 22, 78, 'Restaurants et bars'],
  ['Pizzeria Da Vinci', 16, 54, 'Restaurants et bars'],
  ['Sushi Kanpaï', 24, 92, 'Restaurants et bars'],
  ['Café de la Poste', 3, 19, 'Restaurants et bars'],
  ['Brasserie des Halles', 28, 110, 'Restaurants et bars'],
  ['Total Énergies', 35, 96, 'Carburant'],
  ['Esso Autoroute A6', 42, 105, 'Carburant'],
  ['SNCF Connect', 19, 187, 'Transports longue distance'],
  ['RATP Navigo', 86, 88, 'Transports quotidiens'],
  ['Uber', 9, 47, 'Taxis'],
  ['Vélib Métropole', 3, 9, 'Transports quotidiens'],
  ['Parking Vinci', 4, 32, 'Parking'],
  ['Pharmacie Centrale', 7, 68, 'Pharmacie et laboratoire'],
  ['Dr Marchand', 25, 70, 'Médecin et frais médicaux'],
  ['Laboratoire Cerba', 18, 96, 'Pharmacie et laboratoire'],
  ['Optique Bellevue', 45, 320, 'Optique et audition'],
  ['Decathlon', 15, 190, 'Équipement sportif'],
  ['Fnac', 12, 240, 'Livres, disques et jouets'],
  ['Cinéma UGC', 9, 32, 'Sorties culturelles'],
  ['Amazon', 8, 265, 'Électronique et informatique'],
  ['Leroy Merlin', 21, 410, 'Bricolage et jardinage'],
  ['Ikea', 30, 520, 'Mobilier et électroménager'],
  ['Castorama', 14, 275, 'Bricolage et jardinage'],
  ['Darty', 45, 690, 'Mobilier et électroménager'],
  ['Zara', 20, 165, 'Vêtements et accessoires'],
  ['Uniqlo', 18, 140, 'Vêtements et accessoires'],
  ['Chaussures Bertin', 35, 180, 'Vêtements et accessoires'],
  ['La Poste', 2, 28, 'Vie quotidienne'],
  ['Pressing du Centre', 8, 42, 'Pressing et laverie'],
  ['Coiffure Atelier 12', 22, 75, 'Bien-être et soins'],
  ['Librairie Molière', 7, 58, 'Livres, disques et jouets'],
  ['Fleuriste Aux Quatre Saisons', 12, 65, 'Cadeaux'],
  ['Retrait DAB', 20, 200, "Retrait d'espèces"],
];

/** What comes back every month whatever the reader does, as a statement's spine. */
const RECURRING = [
  ['Virement salaire', 3120, 3480, 'Salaire', +1, 2],
  ['Loyer studio', -880, -880, 'Loyer et charges', -1, 3],
  ['Prêt immobilier', -1145, -1145, 'Emprunt immobilier', -1, 5],
  ['EDF prélèvement', -78, -142, 'Énergie', -1, 8],
  ['Veolia Eau', -28, -46, 'Eau', -1, 12],
  ['Free Mobile', -19.99, -19.99, 'Téléphonie', -1, 14],
  ['Orange Livebox', -42.99, -42.99, 'Internet et télévision', -1, 14],
  ['Netflix', -13.49, -17.99, 'Contenus en ligne', -1, 17],
  ['Spotify', -11.99, -11.99, 'Contenus en ligne', -1, 17],
  ['Assurance habitation', -21.4, -24.9, 'Assurance habitation', -1, 20],
  ['Mutuelle Harmonie', -64.3, -78.5, 'Complémentaire santé', -1, 20],
  ['Versement PEA', -300, -300, 'Épargne financière', -1, 25],
];

/** The notes a reader actually writes: short, and about why rather than what. */
const NOTES = [
  'à rembourser par Camille',
  'cadeau anniversaire',
  'facture à récupérer',
  'note de frais mission Lyon',
  'remboursé en espèces',
  'vérifier le montant',
  'partagé en trois',
  'garantie deux ans',
  'commande groupée bureau',
  'acompte, solde le mois prochain',
];

function money(rand, min, max) {
  if (min === max) return min;
  const v = min + rand() * (max - min);
  // Prices end on a real cent, and often on a round one.
  const r = rand();
  if (r < 0.22) return Math.round(v);
  if (r < 0.42) return Math.round(v * 2) / 2;
  return Math.round(v * 100) / 100;
}

async function main() {
  const require = createRequire(join(API_DIR, 'package.json'));
  const { PrismaPg } = require('@prisma/adapter-pg');
  const clientPath = join(API_DIR, 'dist', 'generated', 'prisma', 'client.js');
  const { PrismaClient } = require(clientPath);
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL }) });

  const user = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (!user) throw new Error(`No user ${EMAIL} in ${DB_URL}`);

  const accounts = await prisma.account.findMany({
    where: { userId: user.id, archivedAt: null },
    select: { id: true, name: true, type: true },
  });
  // Day-to-day operations belong on the current account and nowhere else: a run of
  // groceries filed against a Livret A would be a volume nobody has. The seeded 414 sit
  // there too, so the generated rows join a list rather than starting a second one.
  const cash = accounts.filter((a) => ['checking', 'cash'].includes(a.type));
  const targets = cash.length ? cash : accounts;
  if (!targets.length) throw new Error(`No account to fill on ${EMAIL}`);

  const categories = await prisma.category.findMany({
    where: { userId: user.id },
    select: { id: true, name: true },
  });
  const byName = new Map(categories.map((c) => [c.name, c.id]));

  const accountIds = targets.map((a) => a.id);
  const have = await prisma.transaction.count({ where: { accountId: { in: accountIds } } });
  const missing = TARGET - have;
  console.log(
    `${EMAIL}: ${have} operations on ${targets.length} account(s), target ${TARGET}` +
      (missing > 0 ? `, generating ${missing}` : ', nothing to do'),
  );
  if (missing <= 0) {
    await prisma.$disconnect();
    return;
  }

  const rand = rng(SEED);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const months = Math.max(1, Math.round(YEARS * 12));
  // The spine first: it is what a month has whatever else happens in it.
  const rows = [];
  const monthly = Math.max(0, Math.floor(missing / months));
  const recurringPerMonth = Math.min(RECURRING.length, monthly);
  for (let m = 0; m < months && rows.length < missing; m += 1) {
    const base = new Date(today.getFullYear(), today.getMonth() - m, 1);
    for (let i = 0; i < recurringPerMonth && rows.length < missing; i += 1) {
      const [label, min, max, cat, sign, day] = RECURRING[i];
      const date = new Date(base.getFullYear(), base.getMonth(), day);
      if (date > today) continue;
      const amount = money(rand, Math.abs(min), Math.abs(max)) * sign;
      rows.push({ label, amount, date, cat, note: null });
    }
    const variable = monthly - recurringPerMonth;
    for (let i = 0; i < variable && rows.length < missing; i += 1) {
      const [label, min, max, cat] = MERCHANTS[Math.floor(rand() * MERCHANTS.length)];
      const day = 1 + Math.floor(rand() * 28);
      const date = new Date(base.getFullYear(), base.getMonth(), day);
      if (date > today) continue;
      const note = rand() < 0.12 ? NOTES[Math.floor(rand() * NOTES.length)] : null;
      rows.push({ label, amount: -money(rand, min, max), date, cat, note });
    }
  }
  // Whatever the integer division left over, spread across the window.
  while (rows.length < missing) {
    const [label, min, max, cat] = MERCHANTS[Math.floor(rand() * MERCHANTS.length)];
    const back = Math.floor(rand() * months * 30);
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    rows.push({ label, amount: -money(rand, min, max), date, cat, note: null });
  }

  const stamp = `inflate-${SEED}`;
  const data = rows.map((r, i) => ({
    accountId: accountIds[i % accountIds.length],
    date: r.date,
    amount: r.amount.toFixed(2),
    currency: 'EUR',
    label: r.label,
    note: r.note,
    // One row in six carries no category, which is what a statement looks like after an
    // import: the automatic rules do not reach everything and nobody files the rest by
    // hand. It is also the cell the list draws differently, so a page of fully filed rows
    // would be measured on markup a reader does not have.
    categoryId: i % 6 === 3 ? null : (byName.get(r.cat) ?? null),
    searchText: transactionSearchText(r.label, r.note),
    source: 'import',
    dedupHash: `${stamp}:${i}`,
  }));

  const CHUNK = 2000;
  for (let i = 0; i < data.length; i += CHUNK) {
    await prisma.transaction.createMany({ data: data.slice(i, i + CHUNK) });
    process.stdout.write(`\r  ${Math.min(i + CHUNK, data.length)}/${data.length}`);
  }
  process.stdout.write('\n');

  const now = await prisma.transaction.count({ where: { accountId: { in: accountIds } } });
  const span = await prisma.transaction.aggregate({
    where: { accountId: { in: accountIds } },
    _min: { date: true },
    _max: { date: true },
  });
  const uncategorized = await prisma.transaction.count({
    where: { accountId: { in: accountIds }, categoryId: null },
  });
  const labels = await prisma.transaction.findMany({
    where: { accountId: { in: accountIds } },
    select: { label: true },
    distinct: ['label'],
  });
  console.log(
    `${now} operations, ${labels.length} distinct labels, ${uncategorized} uncategorized, ` +
      `${span._min.date.toISOString().slice(0, 10)} to ${span._max.date.toISOString().slice(0, 10)}, ` +
      `${(now / months).toFixed(1)} per month`,
  );
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

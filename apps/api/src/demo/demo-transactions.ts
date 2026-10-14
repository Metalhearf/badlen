import { round2 } from '@badlen/shared';
import {
  BALANCE_DAY,
  LDDS_DEPOSIT,
  LIVRET_A_DEPOSIT,
  PEA_MONTHLY,
  spread,
  type DemoModel,
} from './demo-model';

/**
 * One operation of the demonstration ledger, before it is an account's row.
 *
 * It carries the two seed keys of the category it is filed under rather than a category
 * id, because the two callers resolve that differently: `demo-seed.service.ts` looks the
 * id up in the tree it has just seeded for the visitor, and `tools/demo-series.mjs` reads
 * the name straight off `default-taxonomy.ts` to draw the front page's budget panel. The
 * ledger itself -- its amounts, its days and what is filed where -- is written once, here.
 */
export interface DemoTransaction {
  date: Date;
  /** Signed: positive is money in. */
  amount: number;
  label: string;
  /** The seed key of the family it is filed under. */
  parent: string;
  /** The seed key of the child, where the operation names one. */
  child?: string;
}

/** Months of checking-account transactions to write. */
const TX_MONTHS = 18;

/**
 * How far an ordinary expense moves from one month to the next, as a share of itself.
 *
 * A quarter is where the budget screen stops recognising a recurring charge
 * (`AMOUNT_TOLERANCE_RATIO`, in `budget/recurring.ts`), and these two multiply, so their
 * product is what has to stay under it: 1,15 x 1,05 is 1,2075. See `seedTransactions`
 * for the whole of that reasoning.
 */
const ORDINARY_REACH = 0.15;
/** How much dearer or cheaper a whole month is than an ordinary one. */
const MONTH_PRESSURE = 0.05;
/**
 * How far a day slides inside its month, at most.
 *
 * Two, and the shortest month is what fixes it: a row sliding two days each way across a
 * February is still 24 days from the month before it, above the `CYCLE_MIN_DAYS` of 23
 * under which the budget screen stops reading two charges as one cycle.
 */
const DAY_SLIDE = 2;
/**
 * How much more the heating costs in January than in an average month.
 *
 * The one standing bill of this ledger that carries a season rather than a jitter, and
 * the one deliberately let out of the recurring card: a third of swing is well past the
 * detector's quarter, which is exactly what `budget/recurring.ts` says it costs itself --
 * "the metered bills that really do swing". A demonstration showing every charge as
 * detectable would teach the reader something false about their own statement.
 */
const ENERGY_SEASON = 0.3;
/**
 * What this household's net salary has been, oldest step first: from what age in months
 * it applied, and the figure paid from then on. Read the way `peaOrderAt` reads its own.
 *
 * Two figures and not one, because eighteen months on the same wage to the euro is a
 * household nobody has ever been. Neither is round and neither moves inside its period:
 * a salary really is the same amount every month until the day it is not.
 */
const SALARY_STEPS: [number, number][] = [
  [TX_MONTHS, 2_574.63],
  [7, 2_648.91],
];
/** The rent the studio brings in, the figure on the lease. */
const RENT_RECEIVED = 480;
/**
 * The standing charges, at the figure each is really billed at.
 *
 * Exact month after month, which is what they are, and not one of them round, which is
 * also what they are: a mobile plan is 31,99 and an insurance premium is whatever the
 * schedule divided by twelve. Stated here rather than inline so the one property they
 * share -- never varying -- is visible as a decision.
 */
const SUBSCRIPTIONS = {
  streaming: 34.99,
  mobile: 31.99,
  box: 39.99,
  home: 25.9,
  health: 67.8,
  transport: 61.5,
  gym: 31.9,
};

/**
 * Eighteen months of the checking account, plus what comes round less often.
 *
 * ## Why nothing here is round, and why some of it still is
 *
 * A ledger of round figures on fixed days is the one thing a reader recognises as
 * invented, and it was also drawing the current account as a slow wave: a salary on the
 * same day, the same spending to the euro and savings to the cent is a month that is
 * the month before it. Measured on the demonstration as it stood, the budget screen's
 * recurring card held fourteen rows and every one of them was the same round amount
 * twelve months running.
 *
 * So each row says which of two kinds it is, and the difference is the real one:
 *
 *  - what really is identical every month stays exact and merely stops being round. An
 *    instalment is the cent the schedule charges rather than that figure rounded, a
 *    subscription is 34,99 and not 35, a standing order is the amount the reader set.
 *  - what is never twice the same moves: the groceries, the fuel, the restaurant, the
 *    chemist, the school canteen. Those carry `vary`, and the month they fall in
 *    carries `pressure`, so a month is dearer than its neighbours as a whole rather
 *    than one row at a time -- which is what a dear month really is.
 *
 * Both are deterministic, seeded by the age of the month and the day it lands on
 * (`spread`), so the same anchor rebuilds the same statement to the cent and a
 * re-anchor moves no figure a test holds.
 *
 * ## What bounds the variation
 *
 * Not taste. The budget screen detects a recurring charge by keeping a run whose
 * amounts stay within `AMOUNT_TOLERANCE_RATIO` (a quarter) of their median and whose
 * charges fall `CYCLE_MIN_DAYS` to `CYCLE_MAX_DAYS` apart (`budget/recurring.ts`). A
 * demonstration whose rows moved freely would draw that card empty, which is a feature
 * destroyed to make a list look better. Hence `ORDINARY_REACH` and `MONTH_PRESSURE`,
 * whose product stays under the quarter, and `DAY_SLIDE` of two days, which leaves the
 * shortest possible gap between two months at 24 days.
 *
 * The energy bill is the one row let out of that: it carries a season instead of a
 * jitter, is a third dearer in January than in July, and therefore falls off the
 * recurring card. That is the right answer rather than a cost, and `recurring.ts` says
 * so in its own words -- the detector "knowingly costs the metered bills that really do
 * swing". A demonstration that showed every charge as detectable would be teaching the
 * reader something false about their own statement.
 *
 * ## Why the newest month stops today
 *
 * Because a month that has not finished has not been spent. Written as eighteen whole
 * months, the ledger booked the current one to its twenty-ninth day whatever day it was
 * read on, so a visitor opening the demonstration on the 9th found a cinema ticket
 * dated the 26th and a budget already closed. `line` drops a row the anchor has not
 * reached, and the newest month is therefore partial, which is the state every real
 * budget screen is read in.
 */
export function demoTransactions(m: DemoModel, now: Date): DemoTransaction[] {
  const tx: DemoTransaction[] = [];
  const line = (
    age: number,
    day: number,
    amount: number,
    label: string,
    parent: string,
    child?: string,
  ) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, day));
    // The anchor's own day, and not the end of its month. See the note above.
    if (date.getTime() > now.getTime()) return;
    tx.push({ date, amount: round2(amount), label, parent, child });
  };
  /** One value in [-1, 1) for a row, from the month it is in and the day it lands on. */
  const grain = (age: number, day: number, salt: number) =>
    spread(age * 1_000_003 + day * 7_919 + salt) * 2 - 1;
  /** How much dearer or cheaper this whole month is than an ordinary one. */
  const pressure = (age: number) => 1 + MONTH_PRESSURE * grain(age, 0, 977);
  /** An amount nobody could have decided in advance: the month's weather and the row's. */
  const vary = (age: number, day: number, base: number, reach = ORDINARY_REACH) =>
    round2(base * pressure(age) * (1 + reach * grain(age, day, 31)));
  /**
   * The day a row really landed on, inside its own month.
   *
   * A standing order, an instalment and a salary keep their day, because that is what
   * those are. Everything else slides, and the slide is clamped to the month it is in:
   * a 31st asked for in February is a March row, and a month band drawn from a date is
   * then one row short at one end and one too many at the other.
   */
  const slid = (age: number, day: number) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age + 1, 0));
    const moved = day + Math.round(DAY_SLIDE * grain(age, day, 613));
    return Math.min(month.getUTCDate(), Math.max(1, moved));
  };
  /** What the salary paid on a given month: a net wage, and the raise it has had. */
  const salaryAt = (age: number) => {
    let amount = SALARY_STEPS[0]![1];
    for (const [from, value] of SALARY_STEPS) if (age <= from) amount = value;
    return amount;
  };
  /**
   * What the heating costs that month against an ordinary one: a cosine on the calendar
   * month, highest in January and lowest in July, averaging exactly one over a year.
   */
  const season = (age: number) => {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, 1));
    return 1 + ENERGY_SEASON * Math.cos((2 * Math.PI * month.getUTCMonth()) / 12);
  };

  // Filed down to the sub-category wherever the operation names one, so the
  // demonstration exercises the two levels rather than describing them: the
  // breakdown, the budget and the donut all have to fold these back up.
  for (let age = 0; age < TX_MONTHS; age++) {
    line(age, 2, salaryAt(age), 'Virement salaire', 'revenus', 'salaire');
    line(age, 3, RENT_RECEIVED, 'Loyer studio', 'revenus-du-patrimoine', 'loyers-percus');
    // The instalments are the ones the amortization schedules actually charge, to the
    // cent rather than rounded: the loan's own screens quote that figure, and a ledger
    // rounding it made the two disagree by a few euros every month.
    line(age, 4, -round2(m.house.payment), 'Prêt immobilier', 'logement', 'emprunt-immobilier');
    line(age, 5, -round2(m.studio.payment), 'Prêt studio', 'logement', 'emprunt-immobilier');
    line(age, 6, -PEA_MONTHLY, 'Versement PEA', 'epargne-et-placements', 'placements-boursiers');
    const courses = slid(age, 12);
    line(age, courses, -vary(age, courses, 417), 'Courses Hyper Cabas', 'vie-quotidienne', 'alimentation'); // prettier-ignore
    const resto = slid(age, 18);
    line(age, resto, -vary(age, resto, 93), 'Restaurant', 'loisirs-et-sorties', 'restaurants-et-bars'); // prettier-ignore
    line(age, 20, -SUBSCRIPTIONS.streaming, 'Abonnement streaming', 'numerique', 'contenus-en-ligne'); // prettier-ignore
    const fuel = slid(age, 22);
    line(age, fuel, -vary(age, fuel, 74), 'Carburant', 'auto-et-moto', 'carburant');
    // The household's standing order, leaving the checking account. The LDDS row has a
    // counterpart on the livret's own movement list, a step of the same amount answered
    // "transfer" by the model that computed it; the Livret A row has none, because that
    // account is the buffer every lump sum of this portfolio comes out of and nobody
    // wrote down what the household did with the difference. Both are still written: the
    // LDDS one was missing once, and a hundred euros a month arrived on that livret out
    // of no account at all.
    line(
      age,
      BALANCE_DAY,
      -LIVRET_A_DEPOSIT,
      'Virement Livret A',
      'epargne-et-placements',
      'epargne-bancaire',
    );
    line(
      age,
      BALANCE_DAY,
      -LDDS_DEPOSIT,
      'Virement LDDS',
      'epargne-et-placements',
      'epargne-bancaire',
    );
    if (age % 3 === 0) {
      const chemist = slid(age, 15);
      line(age, chemist, -vary(age, chemist, 57), 'Pharmacie', 'sante', 'pharmacie-et-laboratoire'); // prettier-ignore
    }
    // The bills a household with a home, a car and two children really pays every
    // month. They are here for the reader rather than for the totals: without them
    // the donut is four slices wide and a visitor learns nothing from it.
    line(age, 7, -round2(93 * season(age)), 'Facture Volt de France', 'logement', 'energie');
    line(age, 8, -SUBSCRIPTIONS.mobile, 'Forfait mobile', 'abonnements-et-telephonie', 'telephonie'); // prettier-ignore
    line(age, 9, -SUBSCRIPTIONS.box, 'Box internet', 'abonnements-et-telephonie', 'internet-et-television'); // prettier-ignore
    line(age, 10, -SUBSCRIPTIONS.home, 'Assurance habitation', 'logement', 'assurance-habitation');
    line(age, 11, -SUBSCRIPTIONS.health, 'Mutuelle santé', 'sante', 'complementaire-sante');
    line(age, 13, -SUBSCRIPTIONS.transport, 'Abonnement transports', 'voyages-et-transports', 'transports-quotidiens'); // prettier-ignore
    // What a canteen bills depends on the days the children were there, so it is the
    // one standing bill of this list that is never twice the same.
    line(age, 16, -vary(age, 16, 118), 'Cantine et périscolaire', 'education-et-famille', 'garde-d-enfants'); // prettier-ignore
    line(age, 19, -SUBSCRIPTIONS.gym, 'Salle de sport', 'loisirs-et-sorties', 'club-et-association'); // prettier-ignore
    // A withdrawal is a means of payment, not a nature of spending, so it lands
    // under `Mouvements internes` and the donut has to leave it out.
    const cash = slid(age, 14);
    line(age, cash, -vary(age, cash, 58, 0.3), 'Retrait espèces', 'mouvements-internes', 'retrait-d-especes'); // prettier-ignore
    // What comes round on its own cycle rather than every month.
    if (age % 3 === 1) line(age, slid(age, 21), -vary(age, 21, 56), "Facture d'eau", 'logement', 'eau'); // prettier-ignore
    if (age % 3 === 2)
      line(age, slid(age, 23), vary(age, 23, 41), 'Remboursement mutuelle', 'remboursements', 'remboursement-de-sante'); // prettier-ignore
    if (age % 3 === 0)
      line(age, 25, vary(age, 25, 37), 'Intérêts crowdlending', 'revenus-du-patrimoine', 'interets'); // prettier-ignore
    if (age % 2 === 0) line(age, slid(age, 26), -vary(age, 26, 27), 'Cinéma', 'loisirs-et-sorties', 'sorties-culturelles'); // prettier-ignore
    if (age % 2 === 1) line(age, slid(age, 27), -vary(age, 27, 33), 'Coiffeur', 'vie-quotidienne', 'bien-etre-et-soins'); // prettier-ignore
    if (age % 6 === 2) line(age, slid(age, 28), -vary(age, 28, 44), 'Jeu vidéo', 'numerique', 'jeux-video'); // prettier-ignore
    if (age % 6 === 5)
      line(age, slid(age, 28), -vary(age, 28, 94), 'Vêtements', 'vie-quotidienne', 'vetements-et-accessoires'); // prettier-ignore
    if (age % 4 === 1)
      line(age, slid(age, 17), -vary(age, 17, 31), 'Librairie', 'vie-quotidienne', 'livres-disques-et-jouets'); // prettier-ignore
    if (age % 4 === 3)
      line(age, slid(age, 17), -vary(age, 17, 54), 'Jardinerie', 'vie-quotidienne', 'bricolage-et-jardinage'); // prettier-ignore
  }
  line(6, 8, -912.4, 'Voyage', 'voyages-et-transports', 'agence-de-voyages');
  line(3, 14, -637.52, 'Assurance auto', 'auto-et-moto', 'assurance');
  line(10, 9, -518.9, 'Électroménager', 'vie-quotidienne', 'mobilier-et-electromenager');
  // The once-a-year and once-in-a-while operations, the ones that give the
  // breakdown a shape a flat monthly average never shows.
  line(4, 15, -1_183.0, 'Taxe foncière', 'impots-et-taxes', 'taxe-fonciere');
  line(16, 15, -1_147.0, 'Taxe foncière', 'impots-et-taxes', 'taxe-fonciere');
  line(8, 11, -847.3, 'Travaux salle de bain', 'logement', 'travaux-et-entretien');
  line(13, 29, -287.65, 'Révision voiture', 'auto-et-moto', 'entretien-et-reparation');
  line(14, 29, -90.0, 'Amende stationnement', 'auto-et-moto', 'contraventions');
  line(15, 29, -519.0, 'Ordinateur portable', 'vie-quotidienne', 'electronique-et-informatique');
  line(7, 29, -176.4, 'Cadeaux famille', 'cadeaux-et-solidarite', 'cadeaux');
  line(2, 29, -60.0, 'Don association', 'cadeaux-et-solidarite', 'dons');
  line(
    11,
    29,
    -17.9,
    'Frais de tenue de compte',
    'services-financiers-et-professionnels',
    'frais-bancaires',
  );
  /*
   * The two holes a month dug and a later month filled back in, which is the one shape
   * this ledger had none of: every exceptional row above is spent and never recovered,
   * and a statement a reader recognises has both. Each pair is an amount out and a
   * smaller amount back some months later, under the category the money really came
   * back through -- which is also the two rows the movement list exists to let a reader
   * tell apart, since neither is a mistake and neither is ordinary.
   */
  line(9, 23, -1_246.8, 'Soins dentaires', 'sante', 'medecin-et-frais-medicaux');
  line(7, 12, 964.2, 'Remboursement soins dentaires', 'remboursements', 'remboursement-de-sante'); // prettier-ignore
  // The one parent the tree gives no children, so it is filed on the parent itself.
  line(6, 29, -412.2, 'Déplacement professionnel', 'frais-professionnels');
  line(5, 29, 388.6, 'Note de frais', 'remboursements', 'remboursement-de-frais');
  // Once a year and not once in eighteen months: a household that is paid a bonus is
  // paid it again, and a ledger holding one of them made the year it fell in the only
  // year of the demonstration that balanced.
  line(1, 28, 912.0, 'Prime annuelle', 'revenus', 'primes-et-bonus');
  line(13, 28, 874.0, 'Prime annuelle', 'revenus', 'primes-et-bonus');
  return tx;
}

import { round2, type Locale } from '@badlen/shared';
import {
  BALANCE_DAY,
  LDDS_DEPOSIT,
  LIVRET_A_DEPOSIT,
  PEA_MONTHLY,
  spread,
  type DemoModel,
} from './demo-model';

/** A name the demonstration writes into a database, in each language it can be seeded in. */
export type DemoLabel = Record<Locale, string>;

/**
 * One operation of the demonstration ledger. It carries seed keys rather than a category
 * id: `demo-seed.service.ts` resolves them in the tree it seeded, and
 * `tools/demo-series.mjs` reads names off `default-taxonomy.ts` for the front page.
 */
export interface DemoTransaction {
  date: Date;
  /** Signed: positive is money in. */
  amount: number;
  label: DemoLabel;
  /** The seed key of the family it is filed under. */
  parent: string;
  /** The seed key of the child, where the operation names one. */
  child?: string;
}

/**
 * What the demonstration calls each of its operations, in both languages: the ledger is
 * written in the language the account is seeded in, like the category tree. A record per
 * entry, so a new `Locale` is a type error rather than a half-translated ledger. `Livret A`,
 * `LDDS`, `PEA` and the invented traders stay names.
 */
const LABEL = {
  salary: { fr: 'Virement salaire', en: 'Salary transfer' },
  studioRent: { fr: 'Loyer studio', en: 'Studio rent' },
  homeLoan: { fr: 'Prêt immobilier', en: 'Home loan' },
  studioLoan: { fr: 'Prêt studio', en: 'Studio loan' },
  peaDeposit: { fr: 'Versement PEA', en: 'PEA contribution' },
  groceries: { fr: 'Courses Hyper Cabas', en: 'Hyper Cabas groceries' },
  restaurant: { fr: 'Restaurant', en: 'Restaurant' },
  streaming: { fr: 'Abonnement streaming', en: 'Streaming subscription' },
  fuel: { fr: 'Carburant', en: 'Fuel' },
  livretATransfer: { fr: 'Virement Livret A', en: 'Livret A transfer' },
  lddsTransfer: { fr: 'Virement LDDS', en: 'LDDS transfer' },
  pharmacy: { fr: 'Pharmacie', en: 'Pharmacy' },
  energy: { fr: 'Facture Volt de France', en: 'Volt de France bill' },
  mobile: { fr: 'Forfait mobile', en: 'Mobile plan' },
  internet: { fr: 'Box internet', en: 'Internet subscription' },
  homeInsurance: { fr: 'Assurance habitation', en: 'Home insurance' },
  healthInsurance: { fr: 'Mutuelle santé', en: 'Health insurance' },
  transitPass: { fr: 'Abonnement transports', en: 'Transit pass' },
  canteen: { fr: 'Cantine et périscolaire', en: 'Canteen and after-school' },
  gym: { fr: 'Salle de sport', en: 'Gym membership' },
  cash: { fr: 'Retrait espèces', en: 'Cash withdrawal' },
  water: { fr: "Facture d'eau", en: 'Water bill' },
  healthRefund: { fr: 'Remboursement mutuelle', en: 'Health insurance refund' },
  crowdInterest: { fr: 'Intérêts crowdlending', en: 'Crowdlending interest' },
  cinema: { fr: 'Cinéma', en: 'Cinema' },
  hairdresser: { fr: 'Coiffeur', en: 'Hairdresser' },
  videoGame: { fr: 'Jeu vidéo', en: 'Video game' },
  clothes: { fr: 'Vêtements', en: 'Clothing' },
  bookshop: { fr: 'Librairie', en: 'Bookshop' },
  gardenCentre: { fr: 'Jardinerie', en: 'Garden centre' },
  holiday: { fr: 'Voyage', en: 'Holiday booking' },
  carInsurance: { fr: 'Assurance auto', en: 'Car insurance' },
  appliance: { fr: 'Électroménager', en: 'Home appliance' },
  propertyTax: { fr: 'Taxe foncière', en: 'Property tax' },
  bathroomWorks: { fr: 'Travaux salle de bain', en: 'Bathroom works' },
  carService: { fr: 'Révision voiture', en: 'Car service' },
  parkingFine: { fr: 'Amende stationnement', en: 'Parking fine' },
  laptop: { fr: 'Ordinateur portable', en: 'Laptop' },
  familyGifts: { fr: 'Cadeaux famille', en: 'Family gifts' },
  donation: { fr: 'Don association', en: 'Charity donation' },
  accountFee: { fr: 'Frais de tenue de compte', en: 'Account maintenance fee' },
  dentalCare: { fr: 'Soins dentaires', en: 'Dental care' },
  dentalRefund: { fr: 'Remboursement soins dentaires', en: 'Dental care refund' },
  businessTrip: { fr: 'Déplacement professionnel', en: 'Business trip' },
  expenseClaim: { fr: 'Note de frais', en: 'Expense claim' },
  annualBonus: { fr: 'Prime annuelle', en: 'Annual bonus' },
} satisfies Record<string, DemoLabel>;

/** Months of checking-account transactions to write. */
const TX_MONTHS = 18;

/**
 * How far an ordinary expense moves from one month to the next, as a share of itself.
 * Times `MONTH_PRESSURE` it must stay under the quarter at which the budget screen stops
 * recognising a recurring charge (`AMOUNT_TOLERANCE_RATIO`): 1,15 x 1,05 is 1,2075.
 */
const ORDINARY_REACH = 0.15;
/** How much dearer or cheaper a whole month is than an ordinary one. */
const MONTH_PRESSURE = 0.05;
/**
 * How far a day slides inside its month, at most: two days each way across a February
 * still leaves 24 days between charges, inside the detector's `SLIP_DAYS` of a month.
 */
const DAY_SLIDE = 2;
/**
 * How much more the heating costs in January than in an average month: past the
 * detector's quarter on purpose, so this metered bill falls off the recurring card as a
 * real one would.
 */
const ENERGY_SEASON = 0.3;
/**
 * The household's net salary, oldest step first: from what age in months it applied,
 * and the figure paid from then on (read like `peaOrderAt`).
 */
const SALARY_STEPS: [number, number][] = [
  [TX_MONTHS, 2_574.63],
  [7, 2_648.91],
];
/** The rent the studio brings in, the figure on the lease. */
const RENT_RECEIVED = 480;
/** The standing charges, exact every month and billed at real, unround figures. */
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
 * What is identical every month stays exact, merely not round (an instalment to the cent,
 * a 34,99 subscription). What never repeats carries `vary`, and its month `pressure`, so a
 * dear month is dear as a whole. Both are deterministic (`spread`), so the same anchor
 * rebuilds the same statement to the cent.
 *
 * The variation is bounded by the budget screen's recurring detector
 * (`budget/recurring.ts`): see `ORDINARY_REACH`, `MONTH_PRESSURE` and `DAY_SLIDE`.
 *
 * The newest month stops at the anchor's day (`line`): a month not finished has not been
 * spent, and a visitor on the 9th must not find a ticket dated the 26th.
 */
export function demoTransactions(m: DemoModel, now: Date): DemoTransaction[] {
  const tx: DemoTransaction[] = [];
  const line = (
    age: number,
    day: number,
    amount: number,
    label: DemoLabel,
    parent: string,
    child?: string,
  ) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, day));
    // The anchor's own day, not the end of its month.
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
   * The day a row really landed on, inside its own month. Standing orders, instalments and
   * salaries keep their day; the rest slides, clamped to its month so a band drawn from a
   * date keeps its rows.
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
  /** The calendar month, 0 for January, `age` months back. */
  const monthAt = (age: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - age, 1)).getUTCMonth();
  /** Heating against an ordinary month: a cosine, highest in January, averaging one. */
  const season = (age: number) => 1 + ENERGY_SEASON * Math.cos((2 * Math.PI * monthAt(age)) / 12);

  // Filed down to the sub-category, so the breakdown, budget and donut must fold them up.
  for (let age = 0; age < TX_MONTHS; age++) {
    /**
     * A purchase made now and then, in the months `ages` names. The newest two are five
     * months apart, a gap no cycle keeps, so the recurring card never takes one for a bill.
     */
    const occasional = (
      ages: number[],
      day: number,
      base: number,
      label: DemoLabel,
      parent: string,
      child: string,
    ) => {
      if (ages.includes(age))
        line(age, slid(age, day), -vary(age, day, base), label, parent, child);
    };
    line(age, 2, salaryAt(age), LABEL.salary, 'revenus', 'salaire');
    line(age, 3, RENT_RECEIVED, LABEL.studioRent, 'revenus-du-patrimoine', 'loyers-percus');
    // The instalments the schedules charge, to the cent, so the loan screens agree.
    line(age, 4, -round2(m.house.payment), LABEL.homeLoan, 'logement', 'emprunt-immobilier');
    line(age, 5, -round2(m.studio.payment), LABEL.studioLoan, 'logement', 'emprunt-immobilier');
    line(age, 6, -PEA_MONTHLY, LABEL.peaDeposit, 'epargne-et-placements', 'placements-boursiers');
    // Several trips a month, as a household makes them: one a month is how a supermarket
    // passes for a subscription on the recurring card.
    for (const day of [4, 11, 18, 26]) {
      const trip = slid(age, day);
      line(age, trip, -vary(age, trip, 417 / 4), LABEL.groceries, 'vie-quotidienne', 'alimentation'); // prettier-ignore
    }
    for (const day of [9, 24]) {
      const resto = slid(age, day);
      line(age, resto, -vary(age, resto, 93 / 2), LABEL.restaurant, 'loisirs-et-sorties', 'restaurants-et-bars'); // prettier-ignore
    }
    line(age, 20, -SUBSCRIPTIONS.streaming, LABEL.streaming, 'numerique', 'contenus-en-ligne'); // prettier-ignore
    for (const day of [8, 22]) {
      const fuel = slid(age, day);
      line(age, fuel, -vary(age, fuel, 74 / 2), LABEL.fuel, 'auto-et-moto', 'carburant');
    }
    // The standing orders. The LDDS one has a "transfer" step on the livret's own list;
    // the Livret A is the buffer lump sums come out of, so its row has no counterpart.
    line(
      age,
      BALANCE_DAY,
      -LIVRET_A_DEPOSIT,
      LABEL.livretATransfer,
      'epargne-et-placements',
      'epargne-bancaire',
    );
    line(
      age,
      BALANCE_DAY,
      -LDDS_DEPOSIT,
      LABEL.lddsTransfer,
      'epargne-et-placements',
      'epargne-bancaire',
    );
    occasional([2, 7, 9, 13, 16], 15, 57, LABEL.pharmacy, 'sante', 'pharmacie-et-laboratoire');
    // The bills a household with a home, a car and two children pays, so the donut has
    // more than four slices.
    line(age, 7, -round2(93 * season(age)), LABEL.energy, 'logement', 'energie');
    line(age, 8, -SUBSCRIPTIONS.mobile, LABEL.mobile, 'abonnements-et-telephonie', 'telephonie'); // prettier-ignore
    line(age, 9, -SUBSCRIPTIONS.box, LABEL.internet, 'abonnements-et-telephonie', 'internet-et-television'); // prettier-ignore
    line(age, 10, -SUBSCRIPTIONS.home, LABEL.homeInsurance, 'logement', 'assurance-habitation');
    line(age, 11, -SUBSCRIPTIONS.health, LABEL.healthInsurance, 'sante', 'complementaire-sante');
    line(age, 13, -SUBSCRIPTIONS.transport, LABEL.transitPass, 'voyages-et-transports', 'transports-quotidiens'); // prettier-ignore
    // A canteen bills the days the children were there, and none in July and August.
    if (![6, 7].includes(monthAt(age)))
      line(age, 16, -vary(age, 16, 118), LABEL.canteen, 'education-et-famille', 'garde-d-enfants'); // prettier-ignore
    line(age, 19, -SUBSCRIPTIONS.gym, LABEL.gym, 'loisirs-et-sorties', 'club-et-association'); // prettier-ignore
    // A means of payment, not a nature of spending: `Mouvements internes`, out of the donut.
    const cash = slid(age, 14);
    line(age, cash, -vary(age, cash, 58, 0.3), LABEL.cash, 'mouvements-internes', 'retrait-d-especes'); // prettier-ignore
    // What comes round on its own cycle rather than every month.
    if (age % 3 === 1) line(age, slid(age, 21), -vary(age, 21, 56), LABEL.water, 'logement', 'eau'); // prettier-ignore
    if (age % 3 === 2)
      line(age, slid(age, 23), vary(age, 23, 41), LABEL.healthRefund, 'remboursements', 'remboursement-de-sante'); // prettier-ignore
    if (age % 3 === 0)
      line(age, 25, vary(age, 25, 37), LABEL.crowdInterest, 'revenus-du-patrimoine', 'interets'); // prettier-ignore
    occasional([1, 6, 7, 9, 12, 14, 15, 17], 26, 27, LABEL.cinema, 'loisirs-et-sorties', 'sorties-culturelles'); // prettier-ignore
    occasional([2, 7, 8, 10, 13, 15], 27, 33, LABEL.hairdresser, 'vie-quotidienne', 'bien-etre-et-soins'); // prettier-ignore
    occasional([3, 8, 14], 28, 44, LABEL.videoGame, 'numerique', 'jeux-video');
    occasional([4, 9, 11, 16], 28, 94, LABEL.clothes, 'vie-quotidienne', 'vetements-et-accessoires'); // prettier-ignore
    occasional([1, 6, 10, 13, 17], 17, 31, LABEL.bookshop, 'vie-quotidienne', 'livres-disques-et-jouets'); // prettier-ignore
    occasional([3, 8, 12, 15], 17, 54, LABEL.gardenCentre, 'vie-quotidienne', 'bricolage-et-jardinage'); // prettier-ignore
  }
  line(6, 8, -912.4, LABEL.holiday, 'voyages-et-transports', 'agence-de-voyages');
  line(3, 14, -637.52, LABEL.carInsurance, 'auto-et-moto', 'assurance');
  line(10, 9, -518.9, LABEL.appliance, 'vie-quotidienne', 'mobilier-et-electromenager');
  // The once-a-year and once-in-a-while operations, which give the breakdown its shape.
  line(4, 15, -1_183.0, LABEL.propertyTax, 'impots-et-taxes', 'taxe-fonciere');
  line(16, 15, -1_147.0, LABEL.propertyTax, 'impots-et-taxes', 'taxe-fonciere');
  line(8, 11, -847.3, LABEL.bathroomWorks, 'logement', 'travaux-et-entretien');
  line(13, 29, -287.65, LABEL.carService, 'auto-et-moto', 'entretien-et-reparation');
  line(14, 29, -90.0, LABEL.parkingFine, 'auto-et-moto', 'contraventions');
  line(15, 29, -519.0, LABEL.laptop, 'vie-quotidienne', 'electronique-et-informatique');
  line(7, 29, -176.4, LABEL.familyGifts, 'cadeaux-et-solidarite', 'cadeaux');
  line(2, 29, -60.0, LABEL.donation, 'cadeaux-et-solidarite', 'dons');
  line(11, 29, -17.9, LABEL.accountFee, 'services-financiers-et-professionnels', 'frais-bancaires');
  // Two holes a later month filled back in: an amount out and a smaller one back, under
  // the category the money really came back through.
  line(9, 23, -1_246.8, LABEL.dentalCare, 'sante', 'medecin-et-frais-medicaux');
  line(7, 12, 964.2, LABEL.dentalRefund, 'remboursements', 'remboursement-de-sante'); // prettier-ignore
  // The one parent the tree gives no children, so it is filed on the parent itself.
  line(6, 29, -412.2, LABEL.businessTrip, 'frais-professionnels');
  line(5, 29, 388.6, LABEL.expenseClaim, 'remboursements', 'remboursement-de-frais');
  // Once a year: a ledger with one bonus made its year the only one that balanced.
  line(1, 28, 912.0, LABEL.annualBonus, 'revenus', 'primes-et-bonus');
  line(13, 28, 874.0, LABEL.annualBonus, 'revenus', 'primes-et-bonus');
  return tx;
}

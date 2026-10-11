/**
 * The gallery: every screen the application's menu opens, in the menu's own order.
 *
 * It exists because the front page shows six screens and the menu holds about twice as
 * many, and the four it leaves out -- Advice, Goals, Evolution, Fees -- are the four that
 * make the product more than a ledger. The walk on the front page is an argument and has
 * to stay one; six rows is as long as an argument can be before it becomes a catalogue.
 * So the catalogue is here, at its own address, and the front page links to it.
 *
 * ## Why both languages sit on one line
 *
 * `copy.ts` and `privacy.ts` are two tables each, one per language, behind one interface.
 * That shape is right for a page of prose, where the two halves share nothing but their
 * order. It is wrong for a table of nineteen rows that share an image, a documentation
 * address and a position: written twice, those three drift, and nothing would say so --
 * `tour` in `copy.ts` already zips its captions to its images by index, which is exactly
 * the kind of joint this avoids.
 *
 * So the shape here is `src/screens.ts`'s instead, for its reason: a missing French
 * sentence is a missing property on the line next to the one that has it, and
 * `Record<Lang, string>` makes it a type error rather than an English sentence a French
 * reader meets.
 *
 * ## Whole windows, including the ones with room to spare
 *
 * Every picture is a whole window with the sidebar and the top bar inside it, and some of
 * them -- Goals, Settings -- are half empty at 1440x960. That is the screen, and the page
 * whose job is to say what the application looks like is the one page that must not crop
 * it: the shell is how a reader places what they are being shown. `WINDOWS` in
 * `src/screens.ts` holds them; the frames next to it belong to the documentation, where a
 * column of text cannot carry a window.
 *
 * ## What is not here
 *
 * The add hub, the settings tabs other than Appearance, a chapter of the course opened
 * for reading, and the sign-in screen. None of them is an entry of the menu, and the
 * claim this page makes is the menu's: a reader counting the rows against their own
 * sidebar has to find the same list. `tools/showcase.mjs` takes frames of most of them
 * for the documentation, which is where a reader who wants that detail is sent.
 */
import type { WindowName } from '../../screens';
import type { Lang } from './copy';

/** The one link a section leads out to, with the arrow the page appends to it. */
interface Jump {
  label: string;
  href: string;
}

/** One screen: its picture, the page that documents it, and its words in both languages. */
interface Shot {
  /** The image, under the name `tools/showcase.mjs` writes it. */
  name: WindowName;
  /**
   * The documentation page that describes this screen, as `<section>/<page>`.
   *
   * One string for both halves, because addresses do not translate here --
   * `docs/TRANSLATION.md` -- so the locale segment is the whole difference and the page
   * puts it on. Two screens pointing at one page is ordinary: a category and the wealth
   * screen above it are both described by `your-wealth/accounts`.
   */
  doc?: string;
  /** The product's own name for the screen, as the menu or the heading spells it. */
  screen: Record<Lang, string>;
  /** What the picture holds, for a reader who cannot see it. Never the file's name. */
  shows: Record<Lang, string>;
  /** What the screen answers, in one sentence, for every reader. */
  says: Record<Lang, string>;
}

/** One stretch of the menu, and the screens under it. */
interface Group {
  title: Record<Lang, string>;
  lead: Record<Lang, string>;
  shots: Shot[];
}

/**
 * Where each half of this page is served.
 *
 * `screens` in both, for the reason `privacy` is `privacy` in both: addresses on this
 * site stay English and the locale segment is the whole difference. `Site.astro` builds
 * the canonical address and the `hreflang` pair out of this, and `GalleryPage.astro`
 * hands the other half to the language switch so a reader who changes language stays on
 * the gallery instead of being sent home.
 */
export const galleryPaths: Record<Lang, string> = { en: '/screens/', fr: '/fr/screens/' };

/**
 * The walk, in the order of the application's own sidebar (`apps/web/.../navigation.ts`).
 *
 * The order is not a taste: a reader comparing this page with the menu in front of them
 * should meet the screens in the same order and under the same words. The last two groups
 * are the two the menu does not list -- the progress ring is its own way in, and the
 * settings are behind the account -- and they are last for that reason.
 */
export const GALLERY: Group[] = [
  {
    title: { en: 'Where you stand', fr: 'Où vous en êtes' },
    lead: {
      en: 'The four screens of the first block of the menu: what you are worth today, what to do about it, what you are aiming at, and what this month is doing.',
      fr: 'Les quatre écrans du premier bloc du menu : ce que vous valez aujourd’hui, quoi en faire, ce que vous visez, et ce que fait ce mois-ci.',
    },
    shots: [
      {
        name: 'dashboard',
        doc: 'your-wealth/dashboard',
        screen: { en: 'Overview', fr: 'Synthèse' },
        shows: {
          en: 'the net-worth card over its curve, the split by category beside it, and a grid of key figures under both',
          fr: 'la carte du patrimoine net au-dessus de sa courbe, la répartition par catégorie à côté, et une grille de chiffres clés sous les deux',
        },
        says: {
          en: 'Net worth over time, read over ten windows from the last 24 hours to everything you hold history for, with the split across categories beside it.',
          fr: 'Le patrimoine net dans le temps, lu sur dix fenêtres des dernières 24 h à tout l’historique que vous détenez, avec la répartition par catégorie à côté.',
        },
      },
      {
        name: 'conseils',
        doc: 'your-wealth/advice',
        screen: { en: 'Advice', fr: 'Conseils' },
        shows: {
          en: 'a health score out of a hundred over a row of severity filters, then one card per finding',
          fr: 'un score de santé sur cent au-dessus d’une rangée de filtres de gravité, puis une carte par constat',
        },
        says: {
          en: 'Rules read against your own portfolio: a line grown too dominant, a tax maturity coming up, what holding it all has cost so far. Each card opens the account it is about.',
          fr: 'Des règles lues sur votre propre portefeuille : une ligne devenue trop dominante, une maturité fiscale qui approche, ce que tout détenir a coûté jusqu’ici. Chaque carte ouvre le compte dont elle parle.',
        },
      },
      {
        name: 'objectifs',
        doc: 'planning/goals',
        screen: { en: 'Goals', fr: 'Objectifs' },
        shows: {
          en: 'the safety cushion as a filled bar over its months of cover, then one row per project with its target and its date',
          fr: 'le matelas de sécurité en barre remplie au-dessus de ses mois de couverture, puis une ligne par projet avec sa cible et son échéance',
        },
        says: {
          en: 'The safety cushion read in months of expenses, then the projects under it: a target, a date, the account funding it, and the month that rhythm would reach it.',
          fr: 'Le matelas de sécurité lu en mois de dépenses, puis les projets en dessous : une cible, une échéance, le compte qui finance, et le mois où ce rythme l’atteindrait.',
        },
      },
      {
        name: 'budget',
        doc: 'planning/budget',
        screen: { en: 'Budget', fr: 'Budget' },
        shows: {
          en: 'the month drawn as a flow, from what came in to each thing it went to',
          fr: 'le mois dessiné comme un flux, de ce qui est entré vers chaque poste où il est allé',
        },
        says: {
          en: 'What came in and where it went, over 1, 3, 6 or 12 months, on a perimeter of accounts you choose, with the recurring charges it finds on its own.',
          fr: 'Ce qui est entré et où c’est allé, sur 1, 3, 6 ou 12 mois, sur un périmètre de comptes que vous choisissez, avec les dépenses récurrentes qu’il repère tout seul.',
        },
      },
    ],
  },
  {
    title: { en: 'What you hold', fr: 'Ce que vous détenez' },
    lead: {
      en: 'One entry in the menu, three tabs behind it, a page per category and a sheet behind every account.',
      fr: 'Une entrée dans le menu, trois onglets derrière elle, une page par catégorie et une fiche derrière chaque compte.',
    },
    shots: [
      {
        name: 'patrimoine',
        doc: 'your-wealth/accounts',
        screen: { en: 'Wealth', fr: 'Patrimoine' },
        shows: {
          en: 'a card per category with its total, its number of accounts and its share, and the debts listed apart under them',
          fr: 'une carte par catégorie avec son total, son nombre de comptes et sa part, et les dettes listées à part en dessous',
        },
        says: {
          en: 'Ten categories, each with its total and what it weighs. A debt is listed apart and counts towards none of the shares above it.',
          fr: 'Dix catégories, chacune avec son total et son poids. Une dette est listée à part et ne compte dans aucune des parts au-dessus d’elle.',
        },
      },
      {
        name: 'operations',
        doc: 'your-wealth/transactions',
        screen: { en: 'Your operations', fr: 'Vos opérations' },
        shows: {
          en: 'the ledger of money in and out, with its filters above it',
          fr: 'le registre des entrées et des sorties d’argent, avec ses filtres au-dessus',
        },
        says: {
          en: 'The second tab of that screen: one ledger for every movement, whichever account it belongs to, under six filters that read back as chips.',
          fr: 'Le deuxième onglet de cet écran : un seul registre pour tous les mouvements, quel que soit le compte, sous six filtres qui se relisent en étiquettes.',
        },
      },
      {
        name: 'lignes',
        doc: 'your-wealth/holdings',
        screen: { en: 'Your lines', fr: 'Vos lignes' },
        shows: {
          en: 'three figures of gain over a table of holdings, each row with its share, its value and a sparkline',
          fr: 'trois chiffres de plus-value au-dessus d’un tableau de lignes, chacune avec sa part, sa valeur et une courbe miniature',
        },
        says: {
          en: 'The third tab: every security and every coin held, whichever account holds it, with the unrealised gain separated from the realised one.',
          fr: 'Le troisième onglet : chaque titre et chaque crypto détenus, quel que soit le compte, avec la plus-value latente séparée de la réalisée.',
        },
      },
      {
        name: 'immobilier',
        doc: 'your-wealth/accounts',
        screen: { en: 'A category', fr: 'Une catégorie' },
        shows: {
          en: 'the property category: its curve, its breakdown by account, and the value, the balance owed and the equity under them',
          fr: 'la catégorie immobilier : sa courbe, sa répartition par compte, et la valeur, le capital restant dû et la part nette en dessous',
        },
        says: {
          en: 'Each category opens on a page of its own. Property is the one that shows the shape best: what it is worth, what is still owed on it, and what that leaves.',
          fr: 'Chaque catégorie s’ouvre sur sa propre page. L’immobilier est celle qui en montre le mieux la forme : ce qu’il vaut, ce qu’il reste à devoir, et ce que cela laisse.',
        },
      },
      {
        name: 'compte',
        doc: 'your-wealth/account-settings',
        screen: { en: 'An account', fr: 'Un compte' },
        shows: {
          en: 'one equity plan: its curve, its breakdown by line, and tabs for its lines, its movements, its tax and its settings',
          fr: 'un PEA : sa courbe, sa répartition par ligne, et des onglets pour ses lignes, ses mouvements, sa fiscalité et ses réglages',
        },
        says: {
          en: 'And each account a sheet of its own, with the cash pocket as a line like the rest, and a Settings tab holding what only you can state.',
          fr: 'Et chaque compte sa propre fiche, avec la poche d’espèces en ligne comme les autres, et un onglet Réglages où se trouve ce que vous seul pouvez saisir.',
        },
      },
    ],
  },
  {
    title: { en: 'What it is doing', fr: 'Ce que cela fait' },
    lead: {
      en: 'The Analysis block of the menu: where the figures have been, what they cost to hold, and where the current rhythm lands them.',
      fr: 'Le bloc Analyse du menu : où les chiffres sont passés, ce qu’ils coûtent à détenir, et où le rythme actuel les mène.',
    },
    shots: [
      {
        name: 'evolution',
        doc: 'planning/evolution',
        screen: { en: 'Evolution', fr: 'Évolution' },
        shows: {
          en: 'the whole history of net worth as a stacked area by category, with the change over the period stated above it',
          fr: 'tout l’historique du patrimoine net en aires empilées par catégorie, avec la variation sur la période énoncée au-dessus',
        },
        says: {
          en: 'The whole net worth over its whole history: how it was split, how that split drifted month by month, and the worst drop from a peak along the way.',
          fr: 'Tout le patrimoine net sur toute son histoire : comment il était réparti, comment cette répartition a dérivé mois après mois, et la pire baisse depuis un sommet en chemin.',
        },
      },
      {
        name: 'performance',
        doc: 'planning/performance',
        screen: { en: 'Performance', fr: 'Performance' },
        shows: {
          en: 'the two readings side by side, the invested portfolio in percent and the whole estate in euros',
          fr: 'les deux lectures côte à côte, le portefeuille investi en pourcentage et le patrimoine entier en euros',
        },
        says: {
          en: 'Two readings that answer two different questions: the invested portfolio as a rate, with IRR, TWR, volatility and a world index to sit beside, and the whole estate in euros.',
          fr: 'Deux lectures qui répondent à deux questions différentes : le portefeuille investi en taux, avec TRI, TWR, volatilité et un indice mondial à côté, et le patrimoine entier en euros.',
        },
      },
      {
        name: 'frais',
        doc: 'planning/fees',
        screen: { en: 'Fees', fr: 'Frais' },
        shows: {
          en: 'the fees already paid, then the ongoing-charge table with one editable box per fund',
          fr: 'les frais déjà payés, puis le tableau des frais courants avec une case modifiable par fonds',
        },
        says: {
          en: 'What the portfolio costs to hold: the fees already paid, the ongoing charges of each fund and the platform rates you state yourself, saved without any button.',
          fr: 'Ce que le portefeuille coûte à détenir : les frais déjà payés, les frais courants de chaque fonds et les tarifs de plateforme que vous saisissez, enregistrés sans aucun bouton.',
        },
      },
      {
        name: 'projections',
        doc: 'planning/projections',
        screen: { en: 'Projections', fr: 'Projections' },
        shows: {
          en: 'the projection curve with the milestones drawn across it as dotted lines',
          fr: 'la courbe de projection avec les jalons tracés au travers en pointillés',
        },
        says: {
          en: 'What you hold, compounded forward at a rate you set, against the milestones it dates, with a financial-independence figure stated at the end of it.',
          fr: 'Ce que vous détenez, capitalisé à un taux que vous fixez, face aux jalons qu’il date, avec un chiffre d’indépendance financière énoncé à la fin.',
        },
      },
    ],
  },
  {
    title: { en: 'Beside the figures', fr: 'À côté des chiffres' },
    lead: {
      en: 'A course, eleven calculators, the achievements the ring at the top of the menu tracks, and the settings behind your own account.',
      fr: 'Un cours, onze calculatrices, les succès que suit l’anneau en haut du menu, et les réglages derrière votre compte.',
    },
    shots: [
      {
        name: 'apprendre',
        doc: 'planning/learn',
        screen: { en: 'Learn', fr: 'Apprendre' },
        shows: {
          en: 'the chapters of the course, each with its summary and how far through it you are',
          fr: 'les chapitres du cours, chacun avec son résumé et votre avancement dedans',
        },
        says: {
          en: 'A finance course in eight chapters with quizzes, a glossary and a savings pyramid. It is part of the product rather than a manual, and three screens read their thresholds from it.',
          fr: 'Un cours de finance en huit chapitres avec des quiz, un glossaire et une pyramide de l’épargne. Il fait partie du produit plutôt que de la notice, et trois écrans y lisent leurs seuils.',
        },
      },
      {
        name: 'outils',
        doc: 'planning/simulators',
        screen: { en: 'Simulators', fr: 'Simulateurs' },
        shows: {
          en: 'the eleven calculators as a row of tabs, with compound interest open under them',
          fr: 'les onze calculatrices en rangée d’onglets, avec les intérêts composés ouverts en dessous',
        },
        says: {
          en: 'Eleven calculators that touch none of your figures: compound interest, a Monte-Carlo run, a gross-to-net salary, a loan payment, a monthly budget drawn as an editable Sankey.',
          fr: 'Onze calculatrices qui ne touchent à aucun de vos chiffres : intérêts composés, tirage Monte-Carlo, salaire brut en net, mensualité de prêt, budget mensuel dessiné en Sankey modifiable.',
        },
      },
      {
        name: 'progression',
        doc: 'first-steps/progress',
        screen: { en: 'Progress', fr: 'Progression' },
        shows: {
          en: 'the four tiers of achievements, the first one open on its list of steps and what completing it changes',
          fr: 'les quatre paliers de succès, le premier ouvert sur sa liste d’étapes et ce que le terminer change',
        },
        says: {
          en: 'Twenty-four light achievements in four tiers, reached from the ring above the menu. Nothing is locked behind them: they are a tour of the application one step at a time.',
          fr: 'Vingt-quatre succès légers en quatre paliers, atteints depuis l’anneau au-dessus du menu. Rien n’est verrouillé derrière eux : c’est un tour de l’application une étape à la fois.',
        },
      },
      {
        name: 'apparence',
        doc: 'settings-and-security/appearance',
        screen: { en: 'Settings', fr: 'Réglages' },
        shows: {
          en: 'the settings rail with Appearance open: the palette and its preview, light or dark, the language, the date format and the period a page opens on',
          fr: 'le rail des réglages avec Apparence ouvert : la palette et son aperçu, clair ou sombre, la langue, le format de date et la période sur laquelle une page s’ouvre',
        },
        says: {
          en: 'Twelve palettes, each in light and dark, the language, the date format and the window a page opens on. The other tabs of this rail hold your details, your categories, security, access and your data.',
          fr: 'Douze palettes, chacune en clair et en sombre, la langue, le format de date et la fenêtre sur laquelle une page s’ouvre. Les autres onglets de ce rail portent vos informations, vos catégories, la sécurité, les accès et vos données.',
        },
      },
    ],
  },
  {
    title: { en: 'On a phone', fr: 'Sur un téléphone' },
    lead: {
      en: 'The same application, in a hand. The menu folds into a drawer and the cards stack; nothing is left out of the narrow drawing.',
      fr: 'La même application, dans une main. Le menu se replie en tiroir et les cartes s’empilent ; rien n’est retiré du dessin étroit.',
    },
    shots: [
      {
        name: 'mobile-dashboard',
        screen: { en: 'Overview, on a phone', fr: 'Synthèse, sur un téléphone' },
        shows: {
          en: 'the overview on a 414-pixel screen, the net-worth card and its curve filling the width',
          fr: 'la synthèse sur un écran de 414 pixels, la carte du patrimoine net et sa courbe sur toute la largeur',
        },
        says: {
          en: 'The overview as a phone draws it.',
          fr: 'La synthèse telle qu’un téléphone la dessine.',
        },
      },
      {
        name: 'mobile-patrimoine',
        screen: { en: 'Wealth, on a phone', fr: 'Patrimoine, sur un téléphone' },
        shows: {
          en: 'the category cards stacked in one column on a 414-pixel screen',
          fr: 'les cartes de catégorie empilées en une colonne sur un écran de 414 pixels',
        },
        says: {
          en: 'And the categories, stacked into the one column there is room for.',
          fr: 'Et les catégories, empilées dans la seule colonne où il y a la place.',
        },
      },
    ],
  },
];

/** Everything the page says in its own voice, rather than about one screen. */
interface GalleryCopy {
  meta: { title: string; description: string };
  title: string;
  lead: string;
  /** The second line: where the pictures come from. */
  taken: string;
  /** The words under each picture, leading to the page that describes that screen. */
  read: string;
  /**
   * That same link's accessible name, which carries the screen.
   *
   * Seventeen links reading `What this screen does` are one name to anything that lists
   * them: a screen reader's link rotor, a keyboard walking the page, a search of the
   * page's links. The visible words stay short and stay inside the name, which is what
   * `Label in Name` asks for; what is added is the only thing that tells them apart.
   */
  readOf: (screen: string) => string;
  /** What the page closes on, and the two ways out of it. */
  tail: string;
  ways: [Jump, Jump];
  /** The alternative text of a picture, spelled by the language. */
  alt: (screen: string, shows: string) => string;
}

export const gallery: Record<Lang, GalleryCopy> = {
  en: {
    meta: {
      title: 'Every screen the menu opens | Badlen',
      description:
        'Every screen Badlen’s own menu opens, in the menu’s order: what each one shows and ' +
        'what it answers, photographed on the demonstration account.',
    },
    title: 'Every screen the menu opens',
    lead:
      "The front page walks six of them. Here they all are, in the menu's own order, so you " +
      'can read this page against the sidebar you would have, with the settings, the ' +
      'achievements and a phone at the end.',
    taken:
      'Photographed on the demonstration account, which you can open yourself: its figures ' +
      'are synthetic and its sixteen years of history are what fill the curves.',
    read: 'What this screen does',
    readOf: (screen) => `What this screen does: ${screen}`,
    tail: 'Every screen above runs on your own machine, from two containers, against a database you hold.',
    ways: [
      { label: 'Get started', href: '/docs/install/requirements/' },
      { label: 'Documentation', href: '/docs/introduction/' },
    ],
    alt: (screen, shows) => `The ${screen} screen: ${shows}.`,
  },
  fr: {
    meta: {
      title: 'Tous les écrans du menu | Badlen',
      description:
        'Tous les écrans que le menu de Badlen ouvre, dans son ordre : ce que chacun ' +
        'montre et ce à quoi il répond, photographiés sur le compte de démonstration.',
    },
    title: 'Tous les écrans du menu',
    lead:
      'La page d’accueil en parcourt six. Les voici tous, dans l’ordre du menu, pour que ' +
      'vous puissiez lire cette page face à la barre latérale que vous auriez, avec les ' +
      'réglages, les succès et un téléphone à la fin.',
    taken:
      'Photographiés sur le compte de démonstration, que vous pouvez ouvrir vous-même : ' +
      'ses chiffres sont synthétiques et ses seize ans d’historique sont ce qui remplit les ' +
      'courbes.',
    read: 'Ce que fait cet écran',
    readOf: (screen) => `Ce que fait cet écran : ${screen}`,
    tail: 'Chacun de ces écrans tourne sur votre machine, depuis deux conteneurs, face à une base de données qui est à vous.',
    ways: [
      { label: 'Commencer', href: '/fr/docs/install/requirements/' },
      { label: 'Documentation', href: '/fr/docs/introduction/' },
    ],
    alt: (screen, shows) => `L’écran ${screen} : ${shows}.`,
  },
};

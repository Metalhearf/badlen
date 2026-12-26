/**
 * Every sentence of the front page, in both languages, in one file.
 *
 * The page exists twice -- English at `/`, French at `/fr/` -- and it is drawn once. What
 * differs between the two is the words and the addresses they point at, and that is all
 * that lives here; `Hero.astro` and `HomePage.astro` hold the markup and read a `Copy`
 * out of this table. Two `.astro` files per language would be the other way, and they
 * would be two layouts drifting apart on the first edit that touched only one of them.
 *
 * `Copy` is an interface rather than a shape inferred from the English, so a French entry
 * that is missing or misspelled is a type error rather than a hole a reader finds. That is
 * the only guard there is: nothing in the toolchain reads prose, so a sentence that is
 * wrong is wrong in silence, and a sentence that is absent has to be made loud.
 *
 * `docs/TRANSLATION.md` governs the French the way it governs the 54 documentation pages.
 * Every screen name below is the word the application's own French interface puts on that
 * screen -- `Synthese` for the menu entry at `/`, `Patrimoine`, `Performance`,
 * `Projections`, `Budget`, `Simulateurs`, `Apprendre`, `Conseils`, `Objectifs`,
 * `Evolution`, `Frais`, `Reglages`, `Acces`, `Masquer les montants` -- read from
 * `apps/web/src/i18n/locales/fr/` and not invented here. French typography applies: the no-break space before `:` and `%` is the character
 * U+00A0, written into the string, and it looks like an ordinary space in an editor.
 *
 * Addresses do not translate, and the documentation links carry the `/fr/` segment that is
 * the whole difference between a French page and its English twin.
 *
 * `Piece` is what a sentence is made of when it carries a word the page draws differently:
 * a plain string, a `code` run, a `strong` run, a `key` run, or a `link` run. The strings carry their
 * own spaces, so a language that puts no space before its full stop can leave one out --
 * French writes "la surface /api/v1." and English "the /api/v1 surface.", and a template
 * that injected the space between the parts could not spell both.
 */

import { TAGLINE } from '@badlen/brand/share';

export type Lang = 'en' | 'fr';

/** A run of a sentence: plain words, a code span, an emphasised word, a key term, or a linked word. */
export type Piece =
  | string
  | { code: string }
  | { strong: string }
  /** A word the eye should catch while skimming: one step brighter, never bold. A paragraph
   *  that reads fine without one gets none, and none gets more than three. */
  | { key: string }
  /**
   * A word in the flow of a sentence that leads somewhere, rather than a `Jump` drawn as a
   * line of its own. `name` is what a reader listing the page's links hears in place of
   * the word, for the links whose word alone does not say where it leads; it opens with
   * that word, so what is heard still matches what is read.
   */
  | { link: string; href: string; name?: string };

/** A link drawn as a line of its own, with the arrow the page appends to it. */
interface Jump {
  label: string;
  href: string;
}

/** One screen of the walk. */
interface Stop {
  /** The screen's name, as the application's own interface writes it. */
  screen: string;
  /** What that screen settles, in two sentences at most. */
  says: string;
}

/** One of the four ways a figure arrives. */
interface Way {
  kicker: string;
  head: string;
  body: Piece[][];
}

export interface Copy {
  /** The `lang` attribute of the document, and the `hreflang` of this half. */
  htmlLang: Lang;
  /** The address this half is served at. */
  home: string;
  meta: { title: string; shareTitle: string; description: string };
  /** The other half: where it is, and what it calls itself on the switch. */
  other: { lang: Lang; href: string; code: string; label: string };
  /**
   * The bar across the top of the page. Two links and two switches, and the two names
   * that are read out rather than drawn: the mark loses its word below the narrow step
   * and the group of links has no heading over it to be named by.
   */
  bar: {
    /** The first tab stop of every page of this half: it jumps past the bar to `#content`. */
    skip: string;
    /** The accessible name of the link on the mark. */
    home: string;
    /** What the pair of links is called, for a reader listing the page's navigations. */
    nav: string;
    demo: Jump;
    docs: Jump;
    source: Jump;
    /** The accessible names of the repository pill: with the count read at build time, and without it. */
    star: { counted: (stars: string) => string; plain: string; word: string };
    /**
     * The accessible name of the day/night switch. It carries a glyph and no word, and it
     * names the night drawing rather than the switch: the button carries `aria-pressed`,
     * which is what says whether that drawing is on.
     */
    theme: string;
    /** The accessible name of the palette picker beside it. Same: a glyph, no word. */
    skin: string;
    /** The accessible name of the button that holds the four on a phone. */
    menu: string;
  };
  /**
   * The error page of this half, which is a page rather than a sentence on one.
   *
   * It carries a title of its own because it is served at every address this half does
   * not have, and the browser tab is the one place a reader can tell the showcase's
   * error page from the documentation's: both are `Page not found`, and only one of them
   * ends in `Badlen Docs`.
   *
   * `ways` is a pair and not a list: a reader who has landed nowhere is given the front
   * page of their language and its documentation, drawn as the two buttons of the first
   * screen are, and a third way out would be a menu.
   *
   * The second one names the introduction and not the documentation's root, a redirect to it.
   * That is the rule the bar and the footer already follow: a reader sent to a redirect
   * from a page that is already an error waits on two responses to reach one page.
   */
  notFound: {
    meta: { title: string; description: string };
    badge: string;
    title: string;
    lead: string;
    ways: [Jump, Jump];
  };
  hero: {
    badge: string;
    /** What the product is, under the name on the share card. */
    category: string;
    title: string;
    lead: Piece[];
    install: Jump;
    /** The second button, and the sentence under the buttons that says what the demo is. */
    demo: Jump;
    demoNote: string;
  };
  /**
   * The panel of the product in the first screen, which is the application's wealth card
   * drawn by `NetWorthPanel.astro` rather than photographed.
   *
   * Every word here is the application's own, read out of `apps/web/src/i18n/locales/`:
   * the panel is the product, and a page that renamed its headings would be showing
   * something else. The figures are not here at all -- they are in `demo-series.json`,
   * already formatted in both languages by the product's own formatters.
   */
  panel: {
    /** The heading over the figure: which quantity the card is reading. */
    reading: string;
    /** The two drawings of one wealth, each naming the chart it is the label of, and the
     *  toggle between them (`group`), in the application's own words. */
    view: { group: string; line: string; stack: string };
    /** What the two figures under the amount are a change over; the panel appends the
     *  window's own name to it, there being no chip here to show which window it is. */
    change: string;
  };
  /**
   * What the tab stop over a live panel's chart announces, which is also the whole of
   * what the keyboard needs told: the arrows are the only keys the reading answers to,
   * and the sentences differ by the step -- one chart is a year of days, one four decades
   * of years, and the flow diagram has neither axis, only its own nodes and ribbons.
   */
  hover: { day: string; year: string; flow: string };
  /**
   * The walk, and the way to the screens it stops short of.
   *
   * The application's menu carries about twice as many screens as there are frames here.
   * Photographing every one would make the longest section of the page twice as long, and
   * a walk that long stops being a walk and becomes a catalogue; so the walk stays six and
   * the catalogue is a page of the documentation, which `tail` leads to. It still
   * names the four the frames leave out -- the four a reader would most want to have seen
   * -- because a name and a sentence cost a line where a frame costs a row, and a reader
   * who stops reading here should still learn that those four exist.
   */
  tour: {
    title: string;
    stops: Stop[];
    /** What the frames leave out, named rather than drawn. */
    tail: Piece[];
  };
  aside: {
    title: string;
    body: Piece[][];
  };
  ways: {
    title: string;
    lead: string;
    items: Way[];
    tail: string;
    jump: Jump;
  };
  /**
   * What a bank can read, said once: a current account through the reader's own application,
   * and nothing else, which leaves the other balances to the four ways above.
   *
   * It listed five for a while, in two kinds, with a lead over each kind: a page that
   * sells a product was spending its last section cataloguing what the product is not.
   * The five are still written, in `how-it-works/limits.mdx`, and the bank argument carries its
   * citations in `how-it-works/reading-a-bank.md`. Here there is the one a
   * reader arrives with, and the one that follows from it -- most balances are stated, which
   * the limits page argues as a property of the product rather than as a shortfall.
   *
   * `jump` leads to that page whole and not to an anchor inside it. An anchor answers the
   * paragraph above it and closes the subject; a reader deciding whether to install needs
   * the page that also tells them about the one currency and the four ways operations get in,
   * and those are decisions about their every month. The bank reason keeps its anchor, in
   * the flow of the sentence that names it.
   */
  limits: {
    title: string;
    body: Piece[][];
    jump: Jump;
  };
  /**
   * The last thing on the page, between the limits and the footer: the argument closed
   * with the question it has been building to, and the way to answer it.
   *
   * Its call is its own and not the first screen's. The screen opens on a reader who has
   * read nothing yet and sends them to the introduction; this one asks a reader who has
   * read the limits whether they are ready to install, and a button under that question
   * that led anywhere but the installation was asking one thing and offering another.
   * The second button is still `bar.source`.
   */
  close: { title: string; lead: string; install: Jump };
  /**
   * The foot of the page: titled groups of links, and one line under them.
   *
   * The groups are what a reader is here for -- try it, understand it, or look at the
   * project -- and the title over each is a real heading, so a reader listing the page's
   * headings reaches the foot the same way a reader scrolling does. The mark beside them
   * writes no sentence of its own: it is the product's name and `hero.category` under it.
   *
   * `note` is one sentence and the only place on this page that names the licence; the
   * group that lists the project no longer repeats it. It is a sentence rather than a
   * composed claim exactly so it can be swapped for another one.
   */
  footer: {
    groups: { title: string; links: Jump[] }[];
    note: Piece[];
  };
}

const en: Copy = {
  htmlLang: 'en',
  home: '/',
  meta: {
    title: 'Badlen: Self-hosted personal wealth manager',
    shareTitle: 'Badlen keeps your whole estate on your own machine',
    description:
      'A self-hosted personal wealth manager. Accounts, investments, property and loans, ' +
      'with their history and their performance, a budget and projections.',
  },
  other: { lang: 'fr', href: '/fr/', code: 'FR', label: 'Français' },
  bar: {
    skip: 'Skip to content',
    home: 'Badlen, home',
    nav: 'Site links',
    demo: { label: 'Demo', href: 'https://demo.badlen.fr' },
    docs: { label: 'Docs', href: 'https://docs.badlen.fr/introduction/' },
    source: { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
    star: {
      counted: (stars) => `Badlen on GitHub: ${stars} stars`,
      plain: 'Star Badlen on GitHub',
      word: 'Star',
    },
    theme: 'Night drawing of this page',
    skin: 'Palette of the panel below, among the ones the application ships',
    menu: 'More: GitHub, language, night, palette',
  },
  notFound: {
    meta: {
      title: 'Page not found | Badlen',
      description: 'This address does not exist on badlen.fr.',
    },
    badge: 'Error 404',
    title: 'This address does not exist.',
    lead:
      'Nothing is served here. The page may have moved, or the address may have been ' +
      'mistyped. Two places are worth starting again from.',
    ways: [
      { label: 'Back to Badlen', href: '/' },
      { label: 'Docs', href: 'https://docs.badlen.fr/introduction/' },
    ],
  },
  hero: {
    badge: 'Self-hosted · Open source',
    ...TAGLINE.en,
    lead: [
      'Current and savings accounts, ',
      { key: 'equity plans' },
      ' and securities accounts, ',
      { key: 'life insurance' },
      ', crypto, crowdlending, property and the loans against it. ',
      { key: 'Badlen' },
      ' is a self-hosted personal wealth manager: it values what it can, keeps the history ' +
        'of the whole estate and lays it out at a single glance, on a machine of your own ' +
        'with nothing else to install.',
    ],
    install: { label: 'Get started', href: 'https://docs.badlen.fr/introduction/' },
    demo: { label: 'Try the demo', href: 'https://demo.badlen.fr' },
    demoNote:
      'The demo is the whole application in your browser, on sample data. Nothing leaves your device.',
  },
  panel: {
    reading: 'Net worth',
    view: {
      group: 'Chart reading',
      line: 'Total as a curve',
      stack: 'Composition by category',
    },
    change: 'Change over',
  },
  hover: {
    day: 'Amounts day by day. Use the left and right arrow keys.',
    year: 'Amounts year by year. Use the left and right arrow keys.',
    flow: 'Amounts flow by flow. Use the left and right arrow keys.',
  },
  tour: {
    title: 'Screen by screen',
    stops: [
      {
        screen: 'Overview',
        says:
          'Net worth over time, the split across categories and the recent movement. The curve ' +
          'is read over ten windows, from the last 24 hours to everything you hold history for.',
      },
      {
        screen: 'Wealth',
        says:
          'A category per family of holdings, each opening a tab of accounts and a tab of ' +
          'movements. Each account then opens a sheet of its own.',
      },
      {
        screen: 'Performance',
        says:
          'Two readings that answer different questions: the whole estate in euros, and the ' +
          'invested portfolio as a percentage.',
      },
      {
        screen: 'Projections',
        says:
          'What you hold, compounded against milestones you set, with a financial-independence ' +
          'figure stated at the end.',
      },
      {
        screen: 'Budget',
        says:
          'The month read against 1, 3, 6 or 12-month windows, over a perimeter of accounts you ' +
          'choose.',
      },
      {
        screen: 'Simulators',
        says:
          'Eleven calculators, from compound interest and a Monte-Carlo run to a gross to ' +
          'net salary, a loan payment and a monthly budget drawn as an editable Sankey.',
      },
    ],
    tail: [
      'The rest of the menu reads those same figures its own way: ',
      { strong: 'Advice' },
      ' turns them into cards to act on, ',
      { strong: 'Goals' },
      ' measures them against the safety cushion and the goals you set, ',
      { strong: 'Evolution' },
      ' draws allocation drift and portfolio change, and ',
      { strong: 'Fees' },
      ' collects what each platform and each product costs you. ',
      { link: 'The gallery', href: 'https://docs.badlen.fr/screens/' },
      ' shows every screen the menu opens, and ',
      { link: 'the introduction', href: 'https://docs.badlen.fr/introduction/' },
      ' goes through them in words.',
    ],
  },
  aside: {
    title: 'And a course beside the figures',
    body: [
      [
        { strong: 'Learn' },
        ' is a finance course in eight chapters with quizzes, a glossary of concepts and a ' +
          'wealth pyramid. It is part of the product: three screens read their thresholds ' +
          'from it. A ring at the top of the sidebar tracks twenty-seven light achievements, ' +
          'in four tiers, which take you round the application one step at a time.',
      ],
      [
        'One button, ',
        { strong: 'Hide amounts' },
        ', blanks every figure in the whole application. It is the only privacy switch ' +
          'in the product.',
      ],
    ],
  },
  ways: {
    title: 'How the figures get in',
    lead:
      'A current account can be read at its bank, once you set that up. The rest does not ' +
      'mean typing everything either.',
    items: [
      {
        kicker: 'Your assistant',
        head: 'Ask, instead of typing',
        body: [
          [
            'Badlen ships an ',
            { key: 'MCP server' },
            ', and any MCP client registers it: Claude Code and ' +
              'Claude Desktop are two. Point your client at the statement your bank gave you ' +
              'and ask for it to go in: it reads the file where it already sits, pulls the ' +
              'operations out, shows you what is new against what the account already holds, ' +
              'then writes the batch. A statement sent twice lands once.',
          ],
          [
            'Badlen ',
            { key: 'calls no model' },
            ' and stores no model key. The reading happens on your machine, ' +
              'under the model you already pay for or run, and nothing of the file reaches the ' +
              'database except the operations. A client driving a model you run yourself, ' +
              'through Ollama for instance, reaches the same tools, though teaching it to read ' +
              'a statement well is advanced work.',
          ],
          [
            'It is the one way here that asks for more than the ordinary install: the server ' +
              'is a Node script your client starts outside Docker, so the machine that client ' +
              'runs on wants Node, pnpm and a clone of the repository.',
          ],
        ],
      },
      {
        kicker: 'A key you issue',
        head: 'Or drive it yourself',
        body: [
          [
            { strong: 'Settings → Access' },
            ' issues scoped keys, and ',
            { code: '/api/v1' },
            ' is what they open: accounts, balances, holdings and batches of operations, with ' +
              'a dry run that writes nothing and tells you what the real one would do.',
          ],
          [
            'The MCP server is one client of that surface. A script of your own is another, and ' +
              'it is the same route and the same key.',
          ],
        ],
      },
      {
        kicker: 'By hand',
        head: 'One figure, one date',
        body: [
          [
            'An account, a balance on the day it moved, an operation in its register. It needs ' +
              'nothing installed and no key issued.',
          ],
          [
            'For a savings book, a life insurance contract or a flat this is ',
            { key: 'not a fallback' },
            ': no ' +
              'quote and no chain values those, so the figure you state is the only one there is.',
          ],
        ],
      },
      {
        kicker: 'Without you',
        head: 'The part that fills itself',
        body: [
          [
            'A security entered by its ISIN is quoted from outside sources, and a ',
            { key: 'nightly run' },
            ' ' +
              "refreshes every quote and records the day's net worth. The value of a portfolio " +
              'is not a figure anybody has to restate each month.',
          ],
          [
            'A crypto wallet declared by its ',
            { key: 'public address' },
            ' asks the chain what it holds. It ' +
              'asks you for no credential, because a public address is not one.',
          ],
          [
            'A current account can be read at ',
            { key: 'its bank' },
            ', up to four times a day, through an application you create for yourself at ' +
              'Enable Banking, a registered reading service. It is off until you turn it on, ' +
              'and Enable Banking lists ',
            {
              link: 'the banks it reaches',
              href: 'https://enablebanking.com/open-banking-apis',
              name: 'The banks Enable Banking reaches, on its own site',
            },
            '.',
          ],
        ],
      },
    ],
    tail:
      'And a Badlen export goes back in whole, which is how an instance moves to another ' +
      'machine.',
    jump: {
      label: 'How a statement comes in',
      href: 'https://docs.badlen.fr/getting-data-in/with-your-assistant/',
    },
  },
  limits: {
    title: 'And now what it does not do',
    body: [
      [
        'Badlen reads a bank in one place only: ',
        {
          link: 'a current account, through an application of your own',
          href: 'https://docs.badlen.fr/getting-data-in/from-your-bank/',
          name: 'Reading a current account from its bank, in the documentation',
        },
        '. The official interface of a bank in the European Union answers only registered ' +
          'entities, so the reading goes through a service that holds that registration, with ' +
          'a key that stays on your machine. Savings books, brokerage accounts and life ' +
          'insurance are not offered through that channel, and get in the other ways above.',
      ],
      [
        'What follows from it is that ',
        { strong: 'most balances are what you state' },
        '. That is by design: your savings, your investments and your property are worth what ' +
          'you or a quote say, Badlen never asks for your bank password, and nothing of it has ' +
          'to leave the machine. Where that ends is written out limit by limit, each one with ' +
          'its reason.',
      ],
    ],
    jump: { label: 'Read the limits in full', href: 'https://docs.badlen.fr/how-it-works/limits/' },
  },
  close: {
    title: 'Ready to install it?',
    lead: 'One machine, Docker, and your figures never leave it.',
    install: { label: 'Install Badlen', href: 'https://docs.badlen.fr/install/requirements/' },
  },
  footer: {
    groups: [
      {
        title: 'Try it',
        links: [
          { label: 'Get started', href: 'https://docs.badlen.fr/introduction/' },
          { label: 'Install', href: 'https://docs.badlen.fr/install/requirements/' },
          { label: 'Demo', href: 'https://demo.badlen.fr' },
        ],
      },
      {
        title: 'Understand',
        links: [
          { label: 'Docs', href: 'https://docs.badlen.fr/introduction/' },
          { label: 'Roadmap', href: 'https://docs.badlen.fr/start-here/roadmap/' },
        ],
      },
      {
        title: 'The project',
        links: [
          { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
          {
            label: 'Discussions',
            href: 'https://github.com/Metalhearf/badlen/discussions',
          },
          { label: 'Press kit', href: '/press-kit/' },
          { label: 'Privacy', href: '/privacy/' },
          { label: 'Legal notice', href: '/legal/' },
        ],
      },
    ],
    note: [
      'Open source under the ',
      {
        link: 'GNU AGPL-3.0',
        href: 'https://github.com/Metalhearf/badlen/blob/main/LICENSE',
      },
      '. Your figures stay with you.',
    ],
  },
};

const fr: Copy = {
  htmlLang: 'fr',
  home: '/fr/',
  meta: {
    title: 'Badlen : Gestionnaire de patrimoine auto-hébergé',
    shareTitle: 'Badlen garde tout votre patrimoine sur votre machine',
    description:
      'Un gestionnaire de patrimoine personnel auto-hébergé. Comptes, placements, ' +
      'immobilier et emprunts, avec historique, performance, budget et projections.',
  },
  other: { lang: 'en', href: '/', code: 'EN', label: 'English' },
  bar: {
    skip: 'Aller au contenu',
    home: 'Badlen, accueil',
    nav: 'Liens du site',
    demo: { label: 'Démo', href: 'https://demo.badlen.fr' },
    docs: { label: 'Docs', href: 'https://docs.badlen.fr/fr/introduction/' },
    source: { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
    star: {
      counted: (stars) => `Badlen sur GitHub : ${stars} étoiles`,
      plain: 'Mettre une étoile à Badlen sur GitHub',
      word: 'Star',
    },
    theme: 'Dessin de nuit de cette page',
    skin: 'Palette du panneau ci-dessous, parmi celles que propose l’application',
    menu: 'Plus : GitHub, langue, nuit, palette',
  },
  notFound: {
    meta: {
      title: 'Page introuvable | Badlen',
      description: 'Cette adresse n’existe pas sur badlen.fr.',
    },
    badge: 'Erreur 404',
    title: 'Cette adresse n’existe pas.',
    lead:
      'Rien n’est servi ici. La page a pu changer d’adresse, ou l’adresse a pu être mal ' +
      'saisie. Deux endroits valent la peine d’y reprendre.',
    ways: [
      { label: 'Retour à Badlen', href: '/fr/' },
      { label: 'Docs', href: 'https://docs.badlen.fr/fr/introduction/' },
    ],
  },
  hero: {
    badge: 'Auto-hébergé · Open source',
    ...TAGLINE.fr,
    lead: [
      'Comptes courants et comptes d’épargne, ',
      { key: 'PEA' },
      ' et compte-titres, ',
      { key: 'assurance-vie' },
      ', crypto, crowdlending, immobilier et les emprunts qui le financent. ',
      { key: 'Badlen' },
      ' est un gestionnaire de patrimoine auto-hébergé : il valorise ce qu’il peut, garde ' +
        'l’historique de l’ensemble et l’offre d’un seul regard, sur votre machine, sans ' +
        'rien d’autre à installer.',
    ],
    install: { label: 'Commencer', href: 'https://docs.badlen.fr/fr/introduction/' },
    demo: { label: 'Essayer la démo', href: 'https://demo.badlen.fr' },
    demoNote:
      'La démo, c’est l’application complète dans votre navigateur, sur des données d’exemple. Rien ne quitte votre appareil.',
  },
  panel: {
    reading: 'Patrimoine net',
    view: {
      group: 'Lecture du graphique',
      line: 'Courbe du total',
      stack: 'Composition par catégorie',
    },
    change: 'Variation sur',
  },
  hover: {
    day: 'Les montants jour par jour. Utilisez les flèches gauche et droite.',
    year: 'Les montants année par année. Utilisez les flèches gauche et droite.',
    flow: 'Les montants flux par flux. Utilisez les flèches gauche et droite.',
  },
  tour: {
    title: 'Écran par écran',
    stops: [
      {
        screen: 'Synthèse',
        says:
          'Le patrimoine net dans le temps, sa répartition par catégorie et les mouvements ' +
          'récents. La courbe se lit sur dix fenêtres, des dernières 24h à tout l’historique ' +
          'que vous détenez.',
      },
      {
        screen: 'Patrimoine',
        says:
          'Une catégorie par famille de placements, chacune ouvrant un onglet Comptes et un ' +
          'onglet Mouvements. Chaque compte ouvre ensuite sa propre fiche.',
      },
      {
        screen: 'Performance',
        says:
          'Deux lectures qui répondent à deux questions différentes : le patrimoine entier en ' +
          'euros, et le portefeuille investi en pourcentage.',
      },
      {
        screen: 'Projections',
        says:
          'Ce que vous détenez, capitalisé face aux jalons que vous posez, avec un chiffre ' +
          'd’indépendance financière énoncé à la fin.',
      },
      {
        screen: 'Budget',
        says:
          'Le mois lu sur des fenêtres de 1, 3, 6 ou 12 mois, sur un périmètre de comptes que ' +
          'vous choisissez.',
      },
      {
        screen: 'Simulateurs',
        says:
          'Onze calculateurs, des intérêts composés et d’un tirage Monte-Carlo à un salaire ' +
          'brut en net, à une mensualité de prêt et à un budget mensuel dessiné en Sankey ' +
          'modifiable.',
      },
    ],
    tail: [
      'Le reste du menu lit ces mêmes chiffres à sa façon : ',
      { strong: 'Conseils' },
      ' les transforme en cartes à suivre, ',
      { strong: 'Objectifs' },
      ' les mesure face au matelas de sécurité et aux objectifs que vous fixez, ',
      { strong: 'Évolution' },
      ' dessine la dérive d’allocation et l’évolution du portefeuille, et ',
      { strong: 'Frais' },
      ' rassemble ce que chaque plateforme et chaque produit vous coûtent. ',
      { link: 'La galerie', href: 'https://docs.badlen.fr/fr/screens/' },
      ' montre tous les écrans du menu, et ',
      { link: 'l’introduction', href: 'https://docs.badlen.fr/fr/introduction/' },
      ' les parcourt en mots.',
    ],
  },
  aside: {
    title: 'Et un cours à côté des chiffres',
    body: [
      [
        { strong: 'Apprendre' },
        ' est un cours de finance en huit chapitres, avec des quiz, un glossaire de concepts ' +
          'et une pyramide du patrimoine. Il fait partie du produit : trois écrans y lisent ' +
          'leurs seuils. Un anneau en haut de la barre latérale suit vingt-sept ' +
          'accomplissements légers, en quatre paliers, qui font faire le tour de ' +
          'l’application une étape à la fois.',
      ],
      [
        'Un seul bouton, ',
        { strong: 'Masquer les montants' },
        ', efface tous les chiffres de l’application. C’est le seul interrupteur de ' +
          'confidentialité du produit.',
      ],
    ],
  },
  ways: {
    title: 'Comment les chiffres entrent',
    lead:
      'Un compte courant peut se lire chez sa banque, si vous le mettez en place. Le reste ' +
      'ne veut pas dire tout saisir à la main pour autant.',
    items: [
      {
        kicker: 'Votre assistant',
        head: 'Demander, plutôt que saisir',
        body: [
          [
            'Badlen fournit un ',
            { key: 'serveur MCP' },
            ', et n’importe quel client MCP le déclare : Claude ' +
              'Code et Claude Desktop en sont deux. Pointez votre client sur le relevé que ' +
              'votre banque vous a donné et demandez-lui de le faire entrer : il lit le ' +
              'fichier là où il se trouve déjà, en extrait les opérations, vous montre ce qui ' +
              'est nouveau par rapport à ce que le compte contient déjà, puis écrit l’envoi. ' +
              'Un relevé envoyé deux fois n’entre qu’une.',
          ],
          [
            'Badlen ',
            { key: 'n’appelle aucun modèle' },
            ' et ne stocke aucune clé de modèle. La lecture se ' +
              'fait sur votre machine, avec le modèle que vous payez ou faites déjà tourner, ' +
              'et rien du fichier n’atteint la base de données en dehors des opérations. Un ' +
              'client qui pilote un modèle que vous faites tourner vous-même, par Ollama par ' +
              'exemple, atteint les mêmes outils, même si l’amener à bien lire un relevé est ' +
              'un usage avancé.',
          ],
          [
            'C’est la seule voie d’ici qui demande plus que l’installation ordinaire : le ' +
              'serveur est un script Node que votre client démarre hors de Docker, si bien ' +
              'que la machine où tourne ce client veut Node, pnpm et un clone du dépôt.',
          ],
        ],
      },
      {
        kicker: 'Une clé que vous émettez',
        head: 'Ou le piloter vous-même',
        body: [
          [
            { strong: 'Réglages → Accès' },
            ' émet des clés à portée limitée, et ',
            { code: '/api/v1' },
            ' est ce qu’elles ouvrent : comptes, soldes, lignes et l’envoi d’opérations, avec un ' +
              'essai à blanc qui n’écrit rien et vous dit ce que le vrai ferait.',
          ],
          [
            'Le serveur MCP est un client de cette surface. Un script à vous en est un autre, ' +
              'et c’est la même route et la même clé.',
          ],
        ],
      },
      {
        kicker: 'À la main',
        head: 'Un chiffre, une date',
        body: [
          [
            'Un compte, un solde au jour où il a bougé, une opération dans son registre. Cela ' +
              'ne demande rien à installer ni aucune clé à émettre.',
          ],
          [
            'Pour un livret, un contrat d’assurance-vie ou un appartement, ce n’est ',
            { key: 'pas un pis-aller' },
            ' : aucun cours et aucune chaîne ne les valorise, donc le chiffre que ' +
              'vous énoncez est le seul qui existe.',
          ],
        ],
      },
      {
        kicker: 'Sans vous',
        head: 'La part qui se remplit seule',
        body: [
          [
            'Un titre saisi par son ISIN est coté depuis des sources extérieures, et un ',
            { key: 'passage nocturne' },
            ' rafraîchit tous les cours et enregistre le patrimoine net du jour. La ' +
              'valeur d’un portefeuille n’est pas un chiffre que quelqu’un doive réénoncer ' +
              'chaque mois.',
          ],
          [
            'Un portefeuille crypto déclaré par son ',
            { key: 'adresse publique' },
            ' demande à la chaîne ce ' +
              'qu’il contient. Il ne vous demande aucun identifiant, parce qu’une adresse ' +
              'publique n’en est pas un.',
          ],
          [
            'Un compte courant peut se lire chez ',
            { key: 'sa banque' },
            ', jusqu’à quatre fois par jour, par une application que vous créez vous-même chez ' +
              'Enable Banking, un service de lecture agréé. Cette lecture est éteinte tant que ' +
              'vous ne l’allumez pas, et Enable Banking tient ',
            {
              link: 'la liste des banques qu’il atteint',
              href: 'https://enablebanking.com/open-banking-apis',
              name: 'Les banques qu’Enable Banking atteint, sur son propre site',
            },
            '.',
          ],
        ],
      },
    ],
    tail:
      'Et un export Badlen rentre en entier, ce qui est la façon dont une instance déménage ' +
      'vers une autre machine.',
    jump: {
      label: 'Comment un relevé entre',
      href: 'https://docs.badlen.fr/fr/getting-data-in/with-your-assistant/',
    },
  },
  limits: {
    title: 'Et maintenant ce qu’il ne fait pas',
    body: [
      [
        'Badlen ne lit une banque qu’à un seul endroit : ',
        {
          link: 'un compte courant, par une application à vous',
          href: 'https://docs.badlen.fr/fr/getting-data-in/from-your-bank/',
          name: 'Lire un compte courant chez sa banque, dans la documentation',
        },
        '. L’interface officielle d’une banque de l’Union européenne ne répond qu’aux ' +
          'entités enregistrées : la lecture passe donc par un service qui détient cet ' +
          'enregistrement, avec une clé qui reste sur votre machine. Les livrets, les ' +
          'comptes-titres et l’assurance vie ne sont pas ouverts sur ce canal, et entrent par ' +
          'les autres voies ci-dessus.',
      ],
      [
        'Il en découle que ',
        { strong: 'la plupart des soldes se saisissent' },
        '. C’est voulu : votre épargne, vos placements et votre immobilier valent ce que vous ' +
          'ou un cours en dites, Badlen ne vous demande jamais le mot de passe de votre banque, ' +
          'et rien n’a besoin de quitter la machine. Où cela s’arrête est écrit limite par ' +
          'limite, chacune avec sa raison.',
      ],
    ],
    jump: {
      label: 'Lire les limites en entier',
      href: 'https://docs.badlen.fr/fr/how-it-works/limits/',
    },
  },
  close: {
    title: 'Prêt à l’installer ?',
    lead: 'Une machine, Docker, et vos chiffres n’en sortent pas.',
    install: { label: 'Installer Badlen', href: 'https://docs.badlen.fr/fr/install/requirements/' },
  },
  footer: {
    groups: [
      {
        title: 'Essayer',
        links: [
          { label: 'Commencer', href: 'https://docs.badlen.fr/fr/introduction/' },
          { label: 'Installer', href: 'https://docs.badlen.fr/fr/install/requirements/' },
          { label: 'Démo', href: 'https://demo.badlen.fr' },
        ],
      },
      {
        title: 'Comprendre',
        links: [
          { label: 'Docs', href: 'https://docs.badlen.fr/fr/introduction/' },
          { label: 'Roadmap', href: 'https://docs.badlen.fr/fr/start-here/roadmap/' },
        ],
      },
      {
        title: 'Le projet',
        links: [
          { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
          {
            label: 'Discussions',
            href: 'https://github.com/Metalhearf/badlen/discussions',
          },
          { label: 'Kit presse', href: '/fr/press-kit/' },
          { label: 'Confidentialité', href: '/fr/privacy/' },
          { label: 'Mentions légales', href: '/fr/legal/' },
        ],
      },
    ],
    note: [
      'Open source, sous la ',
      {
        link: 'GNU AGPL-3.0',
        href: 'https://github.com/Metalhearf/badlen/blob/main/LICENSE',
      },
      '. Vos chiffres restent chez vous.',
    ],
  },
};

export const copy: Record<Lang, Copy> = { en, fr };

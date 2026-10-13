/**
 * Every sentence of the front page, in both languages, in one file.
 *
 * The page exists twice -- English at `/`, French at `/fr/` -- and it is drawn once. What
 * differs between the two is the words and the addresses they point at, and that is all
 * that lives here; `Hero.astro` and `VerrePage.astro` hold the markup and read a `Copy`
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
 * a plain string, a `code` run, a `strong` run, or a `link` run. The strings carry their
 * own spaces, so a language that puts no space before its full stop can leave one out --
 * French writes "la surface /api/v1." and English "the /api/v1 surface.", and a template
 * that injected the space between the parts could not spell both.
 */

export type Lang = 'en' | 'fr';

/** A run of a sentence: plain words, a code span, an emphasised word, or a linked word. */
export type Piece =
  | string
  | { code: string }
  | { strong: string }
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
  /** What the frame beside it shows, for the alternative text of that frame. */
  shows: string;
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
  meta: { title: string; description: string };
  /** The other half: where it is, and what it calls itself on the switch. */
  other: { lang: Lang; href: string; code: string; label: string };
  /**
   * The bar across the top of the page. Two links and two switches, and the two names
   * that are read out rather than drawn: the mark loses its word below the narrow step
   * and the group of links has no heading over it to be named by.
   */
  bar: {
    /** The accessible name of the link on the mark. */
    home: string;
    /** What the pair of links is called, for a reader listing the page's navigations. */
    nav: string;
    docs: Jump;
    /**
     * The documentation link's label on the narrowest screens, where the long word costs
     * more room than the bar has. One string for both languages, the way the site's own
     * title is: `Docs` is the same word in French, and `astro.config.mjs` already titles
     * the 114 documentation pages with it.
     */
    docsShort: string;
    source: Jump;
    /**
     * The accessible name of the day/night switch. It carries a glyph and no word, and it
     * names the night drawing rather than the switch: the button carries `aria-pressed`,
     * which is what says whether that drawing is on.
     */
    theme: string;
    /** The accessible name of the palette picker beside it. Same: a glyph, no word. */
    skin: string;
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
   * The second one names the introduction and not `/docs/`, which is a redirect to it.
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
    title: string;
    lead: string;
    install: Jump;
    /** The second button: where the screens are, on this same page. */
    screens: Jump;
    facts: string[];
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
    /** The two drawings of one wealth, and what the pair of them is called. */
    view: { label: string; line: string; stack: string };
    /** What the two figures under the amount are a change over. */
    change: string;
  };
  /**
   * What the tab stop over a live panel's chart announces, which is also the whole of
   * what the keyboard needs told: the arrows are the only keys the reading answers to,
   * and the two sentences differ by the step, since one chart is a year of days and the
   * other four decades of years.
   */
  hover: { day: string; year: string };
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
    /** The alternative text of a frame in the walk, spelled by the language. */
    alt: (stop: Stop) => string;
    stops: Stop[];
    /** What the frames leave out, named rather than drawn. */
    tail: Piece[];
  };
  aside: {
    title: string;
    body: Piece[][];
    altChapters: string;
    altMobile: string;
  };
  ways: {
    title: string;
    lead: string;
    items: Way[];
    tail: string;
    jump: Jump;
  };
  /**
   * The one thing it does not do, said once, and the way to the other four.
   *
   * It listed five for a while, in two kinds, with a lead over each kind: a page that
   * sells a product was spending its last section cataloguing what the product is not.
   * The five are still written, in `start-here/limits.md`: that is where a reader who
   * wants the argument goes and where it can carry its citations. Here there is the one a
   * reader arrives with, and the one that follows from it -- balances are stated, which
   * the limits page argues as a property of the product rather than as a shortfall.
   *
   * `jump` leads to that page whole and not to an anchor inside it. An anchor answers the
   * paragraph above it and closes the subject; a reader deciding whether to install needs
   * the page that also tells them about the one currency and the statement nobody imports,
   * and those are decisions about their every month. The bank reason keeps its anchor, in
   * the flow of the sentence that names it.
   */
  limits: {
    title: string;
    body: Piece[][];
    jump: Jump;
  };
  footer: {
    licence: string;
    body: Piece[];
    links: Jump[];
  };
}

const en: Copy = {
  htmlLang: 'en',
  home: '/',
  meta: {
    title: 'Badlen keeps your whole estate on your own machine',
    description:
      'A self-hosted personal wealth manager. Accounts, holdings, history, performance and ' +
      'projections, on one machine of your own.',
  },
  other: { lang: 'fr', href: '/fr/', code: 'FR', label: 'Français' },
  bar: {
    home: 'Badlen, home',
    nav: 'Site links',
    docs: { label: 'Documentation', href: '/docs/introduction/' },
    docsShort: 'Docs',
    source: { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
    theme: 'Night drawing of this page',
    skin: 'Palette of the panel below, among the ones the application ships',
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
      { label: 'Documentation', href: '/docs/introduction/' },
    ],
  },
  hero: {
    badge: 'Self-hosted · AGPL-3.0',
    title: 'Everything your household owns, on one screen you host yourself.',
    lead:
      'Current and savings accounts, equity plans and securities accounts, life insurance, ' +
      'crypto, crowdlending, property and the loans against it. Badlen values what it can, ' +
      'keeps the history of the whole, and runs with nothing else to install.',
    install: { label: 'Get started', href: '/docs/install/requirements/' },
    screens: { label: 'See the screens', href: '#tour' },
    facts: ['100% on your machine', 'Open source, no subscription', 'Assets and debts'],
  },
  panel: {
    reading: 'Net worth',
    view: {
      label: 'Chart reading',
      line: 'Total as a curve',
      stack: 'Composition by category',
    },
    change: 'Change over the period',
  },
  hover: {
    day: 'Amounts day by day. Use the left and right arrow keys.',
    year: 'Amounts year by year. Use the left and right arrow keys.',
  },
  tour: {
    title: 'Screen by screen',
    alt: (s) => `The ${s.screen} screen: ${s.shows}.`,
    stops: [
      {
        screen: 'Overview',
        shows: 'the net-worth card: the figure, its curve by category and the ten windows',
        says:
          'Net worth over time, the split across categories and the recent movement. The curve ' +
          'is read over ten windows, from the last 24 hours to everything you hold history for.',
      },
      {
        screen: 'Wealth',
        shows: 'four of the category cards, each with its total, its accounts and its share',
        says:
          'A category per family of holdings, each opening a tab of accounts and a tab of ' +
          'movements. Each account then opens a sheet of its own.',
      },
      {
        screen: 'Performance',
        shows: 'the two readings side by side: the portfolio in percent, the estate in euros',
        says:
          'Two readings that answer different questions: the whole estate in euros, and the ' +
          'invested portfolio as a percentage.',
      },
      {
        screen: 'Projections',
        shows: 'the projection curve, with the milestones drawn as dotted lines across it',
        says:
          'What you hold, compounded against milestones you set, with a financial-independence ' +
          'figure stated at the end.',
      },
      {
        screen: 'Budget',
        shows: 'the month drawn as a flow, from what came in to each thing it went to',
        says:
          'The month read against 1, 3, 6 or 12-month windows, over a perimeter of accounts you ' +
          'choose.',
      },
      {
        screen: 'Simulators',
        shows: 'the eleven calculators, with compound interest open',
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
      { link: 'The gallery', href: '/docs/screens/' },
      ' shows every screen the menu opens, and ',
      { link: 'the introduction', href: '/docs/introduction/' },
      ' goes through them in words.',
    ],
  },
  aside: {
    title: 'And a course beside the figures',
    body: [
      [
        { strong: 'Learn' },
        ' is a finance course in eight chapters with quizzes, a glossary of concepts and a ' +
          'wealth pyramid. It is part of the product rather than a manual, and three screens ' +
          'read their thresholds from it. A ring at the top of the sidebar tracks twenty-four ' +
          'light achievements, in four tiers: nothing to catch you out, just a tour of the ' +
          'application one step at a time.',
      ],
      [
        'One button, ',
        { strong: 'Hide amounts' },
        ', blanks every figure in the whole application. It is the privacy switch of the ' +
          'product, and this is its only switch.',
      ],
    ],
    altChapters: 'Four chapters of the Learn course, each with its summary and its progress.',
    altMobile: 'The overview on a phone.',
  },
  ways: {
    title: 'How the figures get in',
    lead:
      'Nothing here signs in to a bank, and the section under this one opens on exactly that. ' +
      'It does not follow that everything is typed.',
    items: [
      {
        kicker: 'Your assistant',
        head: 'Ask, instead of typing',
        body: [
          [
            'Badlen ships an MCP server for Claude Code and Claude Desktop. Point your own ' +
              'Claude at the statement your bank gave you and ask for it to go in: it reads the ' +
              'file where it already sits, pulls the operations out, shows you what is new ' +
              'against what the account already holds, then writes the batch. A statement sent ' +
              'twice lands once.',
          ],
          [
            'Badlen calls no model and stores no model key. The reading happens on your machine, ' +
              'on your own subscription, and nothing of the file reaches the database except the ' +
              'operations.',
          ],
          [
            'It is the one way here that asks for more than the ordinary install: the server ' +
              'is a Node script your client starts outside Docker, so the machine your Claude ' +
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
            'For a savings book, a life insurance contract or a flat this is not a fallback: no ' +
              'quote and no chain values those, so the figure you state is the only one there is.',
          ],
        ],
      },
      {
        kicker: 'Without you',
        head: 'The part that fills itself',
        body: [
          [
            'A security entered by its ISIN is quoted from outside sources, and a nightly run ' +
              "refreshes every quote and records the day's net worth. The value of a portfolio " +
              'is not a figure anybody has to restate each month.',
          ],
          [
            'A crypto wallet declared by its public address asks the chain what it holds. It ' +
              'asks you for no credential, because a public address is not one.',
          ],
        ],
      },
    ],
    tail:
      'And a Badlen export goes back in whole, which is how an instance moves to another ' +
      'machine.',
    jump: { label: 'How a statement comes in', href: '/docs/automation/mcp-server/' },
  },
  limits: {
    title: 'And now what it does not do',
    body: [
      [
        'Badlen connects to no bank, and ',
        {
          link: 'that is the law',
          href: '/docs/start-here/limits/#no-bank-sync',
          name: 'That is the law, on the page that says why there is no bank sync',
        },
        ' rather than a corner left unfinished. Reading a payment account in the European ' +
          'Union is reserved to registered entities, identified to the bank by a certificate ' +
          'carrying their registration number, and no free program you install on your own ' +
          'machine holds one. The figures get in the four ways above instead.',
      ],
      [
        'What follows from it is that ',
        { strong: 'balances are what you type' },
        '. That is the product and not a hole in it: the estate Badlen reads is the one its ' +
          'owner states, which is why it holds no bank credential of yours and why nothing of ' +
          'it has to leave the machine. Where that ends is written out limit by limit, each ' +
          'one with its reason.',
      ],
    ],
    jump: { label: 'Read the limits in full', href: '/docs/start-here/limits/' },
  },
  footer: {
    licence: 'AGPL-3.0',
    body: [
      ', a free software licence, and actively maintained. It keeps the code readable: you ' +
        'can read what the software does with your figures, and so can anyone who receives a ' +
        'modified version.',
    ],
    links: [
      { label: 'The screens', href: '/docs/screens/' },
      { label: 'Install guide', href: '/docs/install/requirements/' },
      { label: 'Documentation', href: '/docs/introduction/' },
      { label: 'Source on GitHub', href: 'https://github.com/Metalhearf/badlen' },
      { label: 'Privacy', href: '/privacy/' },
    ],
  },
};

const fr: Copy = {
  htmlLang: 'fr',
  home: '/fr/',
  meta: {
    title: 'Badlen garde tout votre patrimoine sur votre machine',
    description:
      'Un gestionnaire de patrimoine personnel auto-hébergé. Comptes, lignes, historique, ' +
      'performance et projections, sur une seule machine à vous.',
  },
  other: { lang: 'en', href: '/', code: 'EN', label: 'English' },
  bar: {
    home: 'Badlen, accueil',
    nav: 'Liens du site',
    docs: { label: 'Documentation', href: '/fr/docs/introduction/' },
    docsShort: 'Docs',
    source: { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
    theme: 'Dessin de nuit de cette page',
    skin: 'Palette du panneau ci-dessous, parmi celles que propose l’application',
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
      { label: 'Documentation', href: '/fr/docs/introduction/' },
    ],
  },
  hero: {
    badge: 'Auto-hébergé · AGPL-3.0',
    title: 'Tout ce que votre foyer possède, sur un écran que vous hébergez.',
    lead:
      'Comptes courants et comptes d’épargne, PEA et compte-titres, assurance-vie, crypto, ' +
      'crowdlending, immobilier et les emprunts qui le financent. Badlen valorise ce qu’il ' +
      'peut, garde l’historique de l’ensemble, et tourne sans rien d’autre à installer.',
    install: { label: 'Commencer', href: '/fr/docs/install/requirements/' },
    screens: { label: 'Voir les écrans', href: '#tour' },
    facts: ['100 % sur votre machine', 'Logiciel libre, aucun abonnement', 'Actifs et dettes'],
  },
  panel: {
    reading: 'Patrimoine net',
    view: {
      label: 'Lecture du graphique',
      line: 'Courbe du total',
      stack: 'Composition par catégorie',
    },
    change: 'Variation sur la période',
  },
  hover: {
    day: 'Les montants jour par jour. Utilisez les flèches gauche et droite.',
    year: 'Les montants année par année. Utilisez les flèches gauche et droite.',
  },
  tour: {
    title: 'Écran par écran',
    alt: (s) => `L’écran ${s.screen} : ${s.shows}.`,
    stops: [
      {
        screen: 'Synthèse',
        shows:
          'la carte du patrimoine net, avec le chiffre, sa courbe par catégorie et les dix ' +
          'fenêtres',
        says:
          'Le patrimoine net dans le temps, sa répartition par catégorie et les mouvements ' +
          'récents. La courbe se lit sur dix fenêtres, des dernières 24h à tout l’historique ' +
          'que vous détenez.',
      },
      {
        screen: 'Patrimoine',
        shows: 'quatre cartes de catégorie, chacune avec son total, ses comptes et sa répartition',
        says:
          'Une catégorie par famille de placements, chacune ouvrant un onglet Comptes et un ' +
          'onglet Mouvements. Chaque compte ouvre ensuite sa propre fiche.',
      },
      {
        screen: 'Performance',
        shows:
          'les deux lectures côte à côte, le portefeuille en pourcentage et le patrimoine en ' +
          'euros',
        says:
          'Deux lectures qui répondent à deux questions différentes : le patrimoine entier en ' +
          'euros, et le portefeuille investi en pourcentage.',
      },
      {
        screen: 'Projections',
        shows: 'la courbe de projection, les jalons tracés en pointillés au travers',
        says:
          'Ce que vous détenez, capitalisé face aux jalons que vous posez, avec un chiffre ' +
          'd’indépendance financière énoncé à la fin.',
      },
      {
        screen: 'Budget',
        shows:
          'le mois dessiné comme un flux, de ce qui est entré vers chaque poste où il est allé',
        says:
          'Le mois lu sur des fenêtres de 1, 3, 6 ou 12 mois, sur un périmètre de comptes que ' +
          'vous choisissez.',
      },
      {
        screen: 'Simulateurs',
        shows: 'les onze calculateurs, celui des intérêts composés ouvert',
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
      { link: 'La galerie', href: '/fr/docs/screens/' },
      ' montre tous les écrans du menu, et ',
      { link: 'l’introduction', href: '/fr/docs/introduction/' },
      ' les parcourt en mots.',
    ],
  },
  aside: {
    title: 'Et un cours à côté des chiffres',
    body: [
      [
        { strong: 'Apprendre' },
        ' est un cours de finance en huit chapitres, avec des quiz, un glossaire de concepts ' +
          'et une pyramide du patrimoine. Il fait partie du produit plutôt qu’il n’en est le ' +
          'manuel, et trois écrans y lisent leurs seuils. Un anneau en haut de la barre ' +
          'latérale suit vingt-quatre accomplissements légers, en quatre paliers : rien de ' +
          'piégeux, juste un tour de l’application une étape à la fois.',
      ],
      [
        'Un seul bouton, ',
        { strong: 'Masquer les montants' },
        ', efface tous les chiffres de l’application. C’est l’interrupteur de confidentialité ' +
          'du produit, et c’est son seul interrupteur.',
      ],
    ],
    altChapters: 'Quatre chapitres du cours Apprendre, chacun avec son résumé et sa progression.',
    altMobile: 'La Synthèse sur un téléphone.',
  },
  ways: {
    title: 'Comment les chiffres entrent',
    lead:
      'Rien ici ne se connecte à une banque, et la section qui suit s’ouvre exactement ' +
      'là-dessus. Il n’en découle pas que tout se saisit à la main.',
    items: [
      {
        kicker: 'Votre assistant',
        head: 'Demander, plutôt que saisir',
        body: [
          [
            'Badlen fournit un serveur MCP pour Claude Code et Claude Desktop. Pointez votre ' +
              'propre Claude sur le relevé que votre banque vous a donné et demandez-lui de le ' +
              'faire entrer : il lit le fichier là où il se trouve déjà, en extrait les ' +
              'opérations, vous montre ce qui est nouveau par rapport à ce que le compte ' +
              'contient déjà, puis écrit l’envoi. Un relevé envoyé deux fois n’entre qu’une.',
          ],
          [
            'Badlen n’appelle aucun modèle et ne stocke aucune clé de modèle. La lecture se ' +
              'fait sur votre machine, sur votre propre abonnement, et rien du fichier ' +
              'n’atteint la base de données en dehors des opérations.',
          ],
          [
            'C’est la seule voie d’ici qui demande plus que l’installation ordinaire : le ' +
              'serveur est un script Node que votre client démarre hors de Docker, si bien ' +
              'que la machine où tourne votre Claude veut Node, pnpm et un clone du dépôt.',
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
            'Pour un livret, un contrat d’assurance-vie ou un appartement, ce n’est pas un ' +
              'pis-aller : aucun cours et aucune chaîne ne les valorise, donc le chiffre que ' +
              'vous énoncez est le seul qui existe.',
          ],
        ],
      },
      {
        kicker: 'Sans vous',
        head: 'La part qui se remplit seule',
        body: [
          [
            'Un titre saisi par son ISIN est coté depuis des sources extérieures, et un passage ' +
              'nocturne rafraîchit tous les cours et enregistre le patrimoine net du jour. La ' +
              'valeur d’un portefeuille n’est pas un chiffre que quelqu’un doive réénoncer ' +
              'chaque mois.',
          ],
          [
            'Un portefeuille crypto déclaré par son adresse publique demande à la chaîne ce ' +
              'qu’il contient. Il ne vous demande aucun identifiant, parce qu’une adresse ' +
              'publique n’en est pas un.',
          ],
        ],
      },
    ],
    tail:
      'Et un export Badlen rentre en entier, ce qui est la façon dont une instance déménage ' +
      'vers une autre machine.',
    jump: { label: 'Comment un relevé entre', href: '/fr/docs/automation/mcp-server/' },
  },
  limits: {
    title: 'Et maintenant ce qu’il ne fait pas',
    body: [
      [
        'Badlen ne se connecte à aucune banque, et ',
        {
          link: 'c’est le droit qui le dit',
          href: '/fr/docs/start-here/limits/#aucune-synchronisation-bancaire',
          name:
            'C’est le droit qui le dit, sur la page qui explique l’absence de ' +
            'synchronisation bancaire',
        },
        ', pas un coin laissé inachevé. Lire un compte de paiement dans l’Union ' +
          'européenne est réservé aux entités enregistrées, identifiées auprès de la banque ' +
          'par un certificat qui porte leur numéro d’enregistrement, et aucun programme ' +
          'libre que vous installez chez vous n’en détient. Les chiffres entrent par les ' +
          'quatre voies ci-dessus.',
      ],
      [
        'Il en découle que ',
        { strong: 'les soldes se saisissent' },
        '. C’est le produit, et non un trou dedans : le patrimoine que Badlen lit est celui ' +
          'que son propriétaire énonce, et c’est pourquoi il ne détient aucun de vos ' +
          'identifiants bancaires et pourquoi rien n’a besoin de quitter la machine. Où cela ' +
          's’arrête est écrit limite par limite, chacune avec sa raison.',
      ],
    ],
    jump: {
      label: 'Lire les limites en entier',
      href: '/fr/docs/start-here/limits/',
    },
  },
  footer: {
    licence: 'AGPL-3.0',
    body: [
      ', une licence de logiciel libre, et activement maintenu. Elle garde le code ' +
        'lisible : vous pouvez lire ce que le logiciel fait de vos chiffres, et toute ' +
        'personne qui reçoit une version modifiée le peut aussi.',
    ],
    links: [
      { label: 'Les écrans', href: '/fr/docs/screens/' },
      { label: 'Guide d’installation', href: '/fr/docs/install/requirements/' },
      { label: 'Documentation', href: '/fr/docs/introduction/' },
      { label: 'Le code sur GitHub', href: 'https://github.com/Metalhearf/badlen' },
      { label: 'Confidentialité', href: '/fr/privacy/' },
    ],
  },
};

export const copy: Record<Lang, Copy> = { en, fr };

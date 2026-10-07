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
 * `Projections`, `Budget`, `Simulateurs`, `Apprendre`, `Reglages`, `Acces`,
 * `Masquer les montants` -- read from `apps/web/src/i18n/locales/fr/` and not invented
 * here. French typography applies: the no-break space before `:` and `%` is the character
 * U+00A0, written into the string, and it looks like an ordinary space in an editor.
 *
 * Addresses do not translate, and the documentation links carry the `/fr/` segment that is
 * the whole difference between a French page and its English twin.
 *
 * `Piece` is what a sentence is made of when it carries a word the page draws differently:
 * a plain string, a `code` run, or a `strong` run. The strings carry their own spaces, so
 * a language that puts no space before its full stop can leave one out -- French writes
 * "la surface /api/v1." and English "the /api/v1 surface.", and a template that injected
 * the space between the parts could not spell both.
 */

export type Lang = 'en' | 'fr';

/** A run of a sentence: plain words, a code span, or an emphasised word. */
export type Piece = string | { code: string } | { strong: string };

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

/** One of the things the product does not do. */
interface Limit {
  head: string;
  rest: Piece[];
}

/**
 * One of the two kinds of thing it does not do. The limitations page sorts them
 * -- two limits that follow from being self-hosted, three pieces of work not yet
 * written -- and the vitrine sorts them the same way, because a gap read as a
 * choice is a different objection from a gap read as a gap.
 */
interface LimitKind {
  title: string;
  /** What makes these two or three the same kind, in one sentence. */
  lead: string;
  items: Limit[];
  /** The page that argues this kind, when one exists. */
  jump?: Jump;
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
    source: Jump;
    /** The accessible name of the day/night switch. It carries a glyph and no word. */
    theme: string;
  };
  hero: {
    badge: string;
    title: string;
    lead: string;
    install: Jump;
    source: string;
    facts: string[];
    alt: string;
  };
  tour: {
    title: string;
    /** The alternative text of a frame in the walk, spelled by the language. */
    alt: (stop: Stop) => string;
    stops: Stop[];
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
  limits: {
    title: string;
    kinds: LimitKind[];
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
      'projections, from two containers on one machine.',
  },
  other: { lang: 'fr', href: '/fr/', code: 'FR', label: 'Français' },
  bar: {
    home: 'Badlen, home',
    nav: 'Site links',
    docs: { label: 'Documentation', href: '/docs/' },
    source: { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
    theme: 'Switch between the day and night drawing of this page',
  },
  hero: {
    badge: 'Self-hosted · AGPL-3.0',
    title: 'Everything your household owns, on one screen you host yourself.',
    lead:
      'Current and savings accounts, equity plans and securities accounts, life insurance, ' +
      'crypto, crowdlending, property and the loans against it. Badlen values what it can, ' +
      'keeps the history of the whole, and runs from two containers, with nothing else to ' +
      'install.',
    install: { label: 'Run your own instance', href: '/docs/install/requirements/' },
    source: 'GitHub',
    facts: ['100% on your machine', 'No subscription', 'Your data exports whole'],
    alt:
      'The overview screen: net worth over time, its curve by category, and the ten ' +
      'windows it is read over.',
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
        shows: 'the eight calculators, with compound interest open',
        says:
          'Eight calculators, from compound interest and a Monte-Carlo run to a mortgage and a ' +
          'monthly budget drawn as an editable Sankey.',
      },
    ],
  },
  aside: {
    title: 'And a course beside the figures',
    body: [
      [
        { strong: 'Learn' },
        ' is a finance course in eight chapters with quizzes, a glossary of concepts and a ' +
          'wealth pyramid. It is part of the product rather than a manual, and three screens ' +
          'read their thresholds from it. A ring at the top of the sidebar counts twenty-four ' +
          'small things to do, in four tiers, each naming what the application can tell you ' +
          'once it is done.',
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
    kinds: [
      {
        title: 'Two structural limits',
        lead:
          'They follow from what a program you install yourself is allowed to do, not from ' +
          'how much of it has been written, and no amount of work on this codebase removes ' +
          'them.',
        items: [
          {
            head: 'No bank connection.',
            rest: [
              'No aggregator, no scraper, no open banking. One exception: a crypto wallet ' +
                'declared by its public address is read from the chain.',
            ],
          },
          {
            head: 'Balances are what you type.',
            rest: [
              'A savings book, a contract, a property or a loan is a figure you state on a ' +
                'date. Securities are the part that resolves itself: an ISIN and a quantity, ' +
                'quoted from an outside source.',
            ],
          },
        ],
        jump: { label: 'Why no bank sync', href: '/docs/start-here/why-no-bank-sync/' },
      },
      {
        title: 'Three things it does not have yet',
        lead:
          'Nothing in the design stands in the way of any of them; they are simply not ' +
          'written. A gap named here is a piece of work that is possible, not one that is ' +
          'scheduled.',
        items: [
          {
            head: 'One currency.',
            rest: [
              'Every total is in euros and nothing converts. A security quoted elsewhere is ' +
                'named, counted among the unpriced holdings, and left out of totals.',
            ],
          },
          {
            head: 'No statement import from the interface.',
            rest: [
              'Operations are typed one at a time, or written in batches through the ',
              { code: '/api/v1' },
              ' surface.',
            ],
          },
          {
            head: 'No mail server.',
            rest: [
              'A password reset writes its link to the application log, where an ' +
                'administrator reads it.',
            ],
          },
        ],
      },
    ],
    jump: { label: 'Read the limits in full', href: '/docs/start-here/limitations/' },
  },
  footer: {
    licence: 'AGPL-3.0',
    body: [
      ', maintained by one person. The licence keeps the code readable: you can read what ' +
        'the software does with your figures, and so can anyone who receives a modified version.',
    ],
    links: [
      { label: 'Install guide', href: '/docs/install/requirements/' },
      { label: 'Documentation', href: '/docs/' },
      { label: 'Source on GitHub', href: 'https://github.com/Metalhearf/badlen' },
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
      'performance et projections, dans deux conteneurs sur une seule machine.',
  },
  other: { lang: 'en', href: '/', code: 'EN', label: 'English' },
  bar: {
    home: 'Badlen, accueil',
    nav: 'Liens du site',
    docs: { label: 'Documentation', href: '/fr/docs/' },
    source: { label: 'GitHub', href: 'https://github.com/Metalhearf/badlen' },
    theme: 'Basculer entre le dessin de jour et celui de nuit de cette page',
  },
  hero: {
    badge: 'Auto-hébergé · AGPL-3.0',
    title: 'Tout ce que votre foyer possède, sur un écran que vous hébergez.',
    lead:
      'Comptes courants et comptes d’épargne, PEA et compte-titres, assurance-vie, crypto, ' +
      'crowdlending, immobilier et les emprunts qui le financent. Badlen valorise ce qu’il ' +
      'peut, garde l’historique de l’ensemble, et tourne dans deux conteneurs, sans rien ' +
      'd’autre à installer.',
    install: { label: 'Installer votre instance', href: '/fr/docs/install/requirements/' },
    source: 'GitHub',
    facts: ['100 % sur votre machine', 'Aucun abonnement', 'Vos données s’exportent en entier'],
    alt:
      'L’écran Synthèse : le patrimoine net dans le temps, sa courbe par catégorie, et les ' +
      'dix fenêtres sur lesquelles il se lit.',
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
        shows: 'les huit calculateurs, celui des intérêts composés ouvert',
        says:
          'Huit calculateurs, des intérêts composés et d’un tirage Monte-Carlo à un prêt ' +
          'immobilier et à un budget mensuel dessiné en Sankey modifiable.',
      },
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
          'latérale compte vingt-quatre petites choses à faire, en quatre paliers, chacune ' +
          'nommant ce que l’application saura vous dire une fois qu’elle est faite.',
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
              'contient déjà, puis écrit le lot. Un relevé envoyé deux fois n’entre qu’une.',
          ],
          [
            'Badlen n’appelle aucun modèle et ne stocke aucune clé de modèle. La lecture se ' +
              'fait sur votre machine, sur votre propre abonnement, et rien du fichier ' +
              'n’atteint la base de données en dehors des opérations.',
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
            ' est ce qu’elles ouvrent : comptes, soldes, lignes et lots d’opérations, avec un ' +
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
    kinds: [
      {
        title: 'Deux limites de structure',
        lead:
          'Elles découlent de ce qu’un programme installé chez soi a le droit de faire, pas ' +
          'de la quantité de travail accomplie, et aucun effort sur ce code ne les lève.',
        items: [
          {
            head: 'Aucune connexion bancaire.',
            rest: [
              'Aucun agrégateur, aucun scraper, aucun open banking. Une exception : un ' +
                'portefeuille crypto déclaré par son adresse publique est lu depuis la ' +
                'chaîne.',
            ],
          },
          {
            head: 'Les soldes sont ceux que vous saisissez.',
            rest: [
              'Un livret, un contrat, un bien ou un prêt est un chiffre que vous énoncez à ' +
                'une date. Les titres sont la part qui se résout seule : un ISIN et une ' +
                'quantité, cotés depuis une source extérieure.',
            ],
          },
        ],
        jump: {
          label: 'Pourquoi aucune synchronisation',
          href: '/fr/docs/start-here/why-no-bank-sync/',
        },
      },
      {
        title: 'Trois choses qu’il n’a pas encore',
        lead:
          'Rien dans la conception ne s’y oppose ; elles ne sont simplement pas écrites. Un ' +
          'manque nommé ici est un chantier possible, pas un chantier programmé.',
        items: [
          {
            head: 'Une seule devise.',
            rest: [
              'Tous les totaux sont en euros et rien ne se convertit. Un titre coté ailleurs ' +
                'est nommé, compté parmi les lignes sans cours, et laissé hors des totaux.',
            ],
          },
          {
            head: 'Aucun import de relevé depuis l’interface.',
            rest: [
              'Les opérations se saisissent une par une, ou s’écrivent par lots à travers ' +
                'la surface ',
              { code: '/api/v1' },
              '.',
            ],
          },
          {
            head: 'Aucun serveur de courrier.',
            rest: [
              'Une réinitialisation de mot de passe écrit son lien dans le journal de ' +
                'l’application, où un administrateur le lit.',
            ],
          },
        ],
      },
    ],
    jump: { label: 'Lire les limites en entier', href: '/fr/docs/start-here/limitations/' },
  },
  footer: {
    licence: 'AGPL-3.0',
    body: [
      ', maintenu par une seule personne. Cette licence garde le code lisible : vous pouvez ' +
        'lire ce que le logiciel fait de vos chiffres, et toute personne qui reçoit une ' +
        'version modifiée le peut aussi.',
    ],
    links: [
      { label: 'Guide d’installation', href: '/fr/docs/install/requirements/' },
      { label: 'Documentation', href: '/fr/docs/' },
      { label: 'Le code sur GitHub', href: 'https://github.com/Metalhearf/badlen' },
    ],
  },
};

export const copy: Record<Lang, Copy> = { en, fr };

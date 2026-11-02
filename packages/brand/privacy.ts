/**
 * Every sentence of the privacy page, in both languages, in one file, read by both sites:
 * `site/` draws it with `PrivacyPage.astro` and `docs/` with `PrivacyBody.astro`. Only the
 * note above the opt-out button differs (`optOutNotes`), because the key sits in each
 * origin's own local storage.
 *
 * It is the sibling of `copy.ts` and follows the same rule for the same reason: the page
 * is drawn once and served twice, so the only thing that differs between the halves is
 * the words and the addresses they point at. The markup reads a `PrivacyCopy` out of this
 * table.
 *
 * It is a file of its own rather than a section of `copy.ts` because the two pages have
 * nothing to share: `copy.ts` is the shape of the front page -- a hero, a walk, four ways
 * in, five limits -- and none of it describes a page of prose. Two tables, two shapes,
 * and neither drags the other when it changes.
 *
 * `PrivacyCopy` is an interface rather than a shape inferred from the English, so a
 * French entry that is missing or misspelled is a type error rather than an English
 * sentence a French reader meets.
 *
 * `docs/TRANSLATION.md` governs the French here the way it governs the documentation:
 * the no-break space before `:` is U+00A0 written into the string, and the apostrophe
 * is U+2019. Addresses do not translate, which is why both halves of this page
 * answer at `privacy` and only the locale segment differs.
 *
 * WHAT IS WRITTEN HERE WAS MEASURED, not described from the sources. The sources say what
 * this repository asks a browser to load; they do not say what Cloudflare adds to a page
 * on the way out, and that is precisely the part a reader cannot check for themselves.
 * The whole of it was read off the published site on 7 October 2026: every request a
 * visit makes, every `Set-Cookie` it answers with, the contents of `localStorage`,
 * `sessionStorage` and `document.cookie` afterwards, and the one body the measurement tag
 * posts. Two things in it are in no file of this repository -- the bot-detection script
 * and the cookie it leaves -- and they are the two a privacy page is worth reading for.
 *
 * Nothing here is rounded in the product's favour. A figure that moves (the cookie's
 * year, the five keys) is a figure to re-measure before editing this file, and the date
 * in `measured` is what says when it was last true.
 */
export type Lang = 'en' | 'fr';

/** A run of a sentence: plain words, a code span, an emphasised word, or a linked word. */
export type Piece =
  string | { code: string } | { strong: string } | { link: string; href: string; name?: string };

/** The one link a section leads out to, with the arrow the page appends to it. */
interface Jump {
  label: string;
  href: string;
}

/** One of the things a visit leaves in the browser. */
interface Crumb {
  /** Its name, as a reader would find it in their own browser's inspector. */
  key: string;
  /** Which store it sits in, and who put it there. */
  what: string;
  /** How long it lasts. */
  life: string;
}

/** One stretch of the page: a heading, its prose, and whatever it ends on. */
interface Section {
  title: string;
  body: Piece[][];
  /** The things it names one by one, when it lists rather than describes. */
  items?: Crumb[];
  /** What it closes on, after that list. */
  tail?: Piece[];
  /** Short lines it ends on, each a statement standing by itself. */
  bullets?: string[];
  /** The one link it leads out to. */
  link?: Jump;
  /** The switch that stops this browser being counted, drawn by `OptOut.astro`. */
  optOut?: { stop: string; stopped: string; undo: string };
}

export interface PrivacyCopy {
  meta: { title: string; description: string };
  title: string;
  lead: string;
  /** When what is written below was last read off the published site. */
  measured: string;
  sections: Section[];
}

/**
 * Where each half of this page is served.
 *
 * One word and no hyphen, like the rest of the site, and the same word in both halves:
 * `docs/TRANSLATION.md` keeps addresses English, so the locale segment is the whole
 * difference between them. `Site.astro` builds the canonical address and the `hreflang`
 * pair out of this, and `PrivacyPage.astro` hands the other half to the language switch,
 * so a reader who switches languages stays on this page instead of being sent home.
 */
export const privacyPaths: Record<Lang, string> = { en: '/privacy/', fr: '/fr/privacy/' };

const en: PrivacyCopy = {
  meta: {
    title: 'Privacy | Badlen',
    description:
      'What badlen.fr and docs.badlen.fr learn from a visit: one audience counter run by ' +
      'the project itself, what the host adds, and what a visit leaves in your browser.',
  },
  title: 'Privacy',
  lead: 'What badlen.fr and docs.badlen.fr learn from a visit, and what they do not.',
  measured: 'Read off the published sites on 7 October 2026',
  sections: [
    {
      title: 'This is not the software',
      body: [
        [
          'This page covers ',
          { strong: 'badlen.fr' },
          ', the front page, and ',
          { strong: 'docs.badlen.fr' },
          ', the documentation, not Badlen the software. Badlen runs on your machine and ' +
            'contacts no server of this project: your accounts, amounts and history never ' +
            'pass through these sites. The demo is no instance either: it runs in ' +
            'your browser and nothing typed there leaves it.',
        ],
      ],
    },
    {
      title: 'Who runs these sites',
      body: [
        [
          'Both are published by the Badlen project. The pages are hosted on Cloudflare ' +
            'Pages, on a free plan, and the audience counter runs on a server the project ' +
            'operates, where its data stays. Cloudflare, as the host, is the only other ' +
            'party that sees a visit.',
        ],
      ],
      link: { label: 'The project on GitHub', href: 'https://github.com/Metalhearf/badlen' },
    },
    {
      title: 'What is counted',
      body: [
        [
          'Each page opening sends one line to the project’s own counter, ',
          {
            link: 'Umami',
            href: 'https://github.com/umami-software/umami',
            name: 'Umami on GitHub',
          },
          ', open source: the page address and title, the page you came from, your ' +
            'browser’s language and your screen size. It stores nothing in your browser and ' +
            'cannot recognise you from one visit to the next. Like any server, it sees your ' +
            'IP address. Nothing is sold or crossed with anything. The lines stay until ' +
            'they are deleted by hand: no retention period is promised.',
        ],
        [
          'A content blocker stops the counter, and so does your browser’s Do Not Track ' +
            'setting. You can also set the key ',
          { code: 'umami.disabled' },
          ' to ',
          { code: '1' },
          ' in a site’s local storage.',
        ],
      ],
      optOut: {
        stop: 'Don’t count my visits',
        stopped: 'Your visits are no longer counted.',
        undo: 'Undo',
      },
    },
    {
      title: 'What Cloudflare adds',
      body: [
        [
          'Cloudflare serves the pages, so it sees your IP address, the page you asked for ' +
            'and your browser. It also adds two things this project’s code does not: a ' +
            'bot-detection script, which leaves the cookie ',
          { code: 'cf_clearance' },
          ' and cannot be turned off on the free plan, and prefetching rules, so your ' +
            'browser may fetch a page you have not opened.',
        ],
        [
          'Cloudflare, Inc. is a United States company, so serving you a page, which means ' +
            'processing your IP address and your request, is a transfer outside the EU. It ' +
            'is made under the EU-US Data Privacy Framework, under which Cloudflare is ' +
            'certified (European Commission adequacy decision of 10 July 2023). Its own ',
          { link: 'privacy policy', href: 'https://www.cloudflare.com/privacypolicy/' },
          ' says the rest.',
        ],
      ],
    },
    {
      title: 'What stays in your browser',
      body: [['Five things, and these are all of them.']],
      items: [
        {
          key: 'cf_clearance',
          what: 'Cookie. Cloudflare’s bot detection puts it there; nothing on this site asks for it.',
          life: 'One year',
        },
        {
          key: 'badlen-site-theme',
          what:
            'Local storage. Light or dark, kept by each site for itself. Nothing is written ' +
            'until you touch the switch.',
          life: 'Until you clear this site’s data',
        },
        {
          key: 'badlen-site-skin',
          what:
            'Local storage, on badlen.fr. The palette the front page’s panels are drawn in. ' +
            'Nothing is written until you pick one.',
          life: 'Until you clear this site’s data',
        },
        {
          key: 'sl-sidebar-state',
          what: 'Session storage. Which parts of the documentation menu you folded away.',
          life: 'Until the tab closes',
        },
        {
          key: 'starlight-synced-tabs__…',
          what:
            'Local storage. Which tab you picked in a tabbed block that remembers your ' +
            'choice.',
          life: 'Until you clear this site’s data',
        },
      ],
      tail: [
        'No advertising cookie, tracking pixel or social button. The typefaces come from ' +
          'each site itself, and the documentation’s search runs inside your browser: the ' +
          'words you type are never sent.',
      ],
    },
    {
      title: 'Why there is no consent banner',
      body: [
        [
          'A banner is owed when a site stores something it does not need in order to ' +
            'deliver what you asked for. Here the cookie is the host’s, the four other keys ' +
            'only remember a display setting, and the counter stores nothing, so a banner ' +
            'would have nothing to ask you to accept.',
        ],
      ],
    },
    {
      title: 'Your rights',
      body: [
        [
          'European law gives you access, correction, erasure and objection. These counters ' +
            'hold nothing that designates you. For any question or request, write to ',
          { link: 'privacy@badlen.fr', href: 'mailto:privacy@badlen.fr' },
          '.',
        ],
      ],
    },
    {
      title: 'What these sites do not do',
      body: [],
      bullets: [
        'No account and no sign-in.',
        'No form: nothing asks for your name or address.',
        'No newsletter, so no list to be on.',
        'No advertising and no advertiser’s pixel.',
        'Nothing is sold or rented.',
      ],
    },
  ],
};

const fr: PrivacyCopy = {
  meta: {
    title: 'Confidentialité | Badlen',
    description:
      'Ce que badlen.fr et docs.badlen.fr apprennent d’une visite : un compteur ' +
      'd’audience tenu par le projet lui-même, ce que l’hébergeur ajoute, et ce qu’une ' +
      'visite laisse dans votre navigateur.',
  },
  title: 'Confidentialité',
  lead: 'Ce que badlen.fr et docs.badlen.fr apprennent d’une visite, et ce qu’ils n’en apprennent pas.',
  measured: 'Relevé sur les sites publiés le 7 octobre 2026',
  sections: [
    {
      title: 'Ce n’est pas le logiciel',
      body: [
        [
          'Cette page concerne ',
          { strong: 'badlen.fr' },
          ', la page d’accueil, et ',
          { strong: 'docs.badlen.fr' },
          ', la documentation, pas Badlen le logiciel. Badlen tourne sur votre machine et ' +
            'ne contacte aucun serveur de ce projet : vos comptes, vos montants et votre ' +
            'historique ne passent jamais par ces sites. La démo n’est pas non ' +
            'plus une instance : elle tourne dans votre navigateur et rien de ce qui y est ' +
            'saisi n’en sort.',
        ],
      ],
    },
    {
      title: 'Qui tient ces sites',
      body: [
        [
          'Les deux sont publiés par le projet Badlen. Les pages sont hébergées sur ' +
            'Cloudflare Pages, en offre gratuite, et le compteur d’audience tourne sur un ' +
            'serveur que le projet exploite, où ses données restent. Cloudflare, en tant ' +
            'qu’hébergeur, est la seule autre partie qui voit une visite.',
        ],
      ],
      link: { label: 'Le projet sur GitHub', href: 'https://github.com/Metalhearf/badlen' },
    },
    {
      title: 'Ce qui est compté',
      body: [
        [
          'Chaque ouverture de page envoie une ligne au compteur du projet, ',
          {
            link: 'Umami',
            href: 'https://github.com/umami-software/umami',
            name: 'Umami sur GitHub',
          },
          ', libre : l’adresse et le titre de la page, la page d’où vous venez, la langue ' +
            'de votre navigateur et la taille de votre écran. Il ne dépose rien dans votre ' +
            'navigateur et ne peut pas vous reconnaître d’une visite à l’autre. Comme tout ' +
            'serveur, il voit votre adresse IP. Rien n’est vendu ni croisé avec autre ' +
            'chose. Les lignes restent jusqu’à ce qu’on les supprime à la main : aucune ' +
            'durée de conservation n’est promise.',
        ],
        [
          'Un bloqueur de contenu arrête le compteur, tout comme le réglage ' +
            '« Ne pas me suivre » de votre navigateur. Vous pouvez aussi poser la clé ',
          { code: 'umami.disabled' },
          ' à ',
          { code: '1' },
          ' dans le stockage local d’un site.',
        ],
      ],
      optOut: {
        stop: 'Ne pas compter mes visites',
        stopped: 'Vos visites ne sont plus comptées.',
        undo: 'Annuler',
      },
    },
    {
      title: 'Ce que Cloudflare ajoute',
      body: [
        [
          'Cloudflare sert les pages, donc il voit votre adresse IP, la page demandée et ' +
            'votre navigateur. Il ajoute aussi deux choses qui ne viennent pas du code de ce ' +
            'projet : un script de détection de robots, qui dépose le cookie ',
          { code: 'cf_clearance' },
          ' et ne se désactive pas en offre gratuite, et des règles de préchargement, si ' +
            'bien que votre navigateur peut récupérer une page que vous n’avez pas ouverte.',
        ],
        [
          'Cloudflare, Inc. est une société des États-Unis : vous servir une page, ce qui ' +
            'revient à traiter votre adresse IP et votre requête, est donc un transfert hors ' +
            'de l’Union européenne. Il se fait dans le cadre du Data Privacy Framework ' +
            'UE-États-Unis, auquel Cloudflare est certifié (décision d’adéquation de la ' +
            'Commission européenne du 10 juillet 2023). Sa ',
          {
            link: 'politique de confidentialité',
            href: 'https://www.cloudflare.com/privacypolicy/',
          },
          ' dit le reste.',
        ],
      ],
    },
    {
      title: 'Ce qui reste dans votre navigateur',
      body: [['Cinq choses, et ce sont toutes.']],
      items: [
        {
          key: 'cf_clearance',
          what:
            'Cookie. C’est la détection de robots de Cloudflare qui le pose ; rien sur ce ' +
            'site ne le demande.',
          life: 'Un an',
        },
        {
          key: 'badlen-site-theme',
          what:
            'Stockage local. Clair ou sombre, retenu par chaque site pour lui-même. Rien ' +
            'n’est écrit tant que vous ne touchez pas l’interrupteur.',
          life: 'Jusqu’à l’effacement des données du site',
        },
        {
          key: 'badlen-site-skin',
          what:
            'Stockage local, sur badlen.fr. La palette dans laquelle sont dessinés les ' +
            'panneaux de la page d’accueil. Rien n’est écrit tant que vous n’en choisissez ' +
            'pas une.',
          life: 'Jusqu’à l’effacement des données du site',
        },
        {
          key: 'sl-sidebar-state',
          what: 'Stockage de session. Les parties du menu de documentation que vous avez repliées.',
          life: 'Jusqu’à la fermeture de l’onglet',
        },
        {
          key: 'starlight-synced-tabs__…',
          what:
            'Stockage local. L’onglet que vous avez choisi dans un bloc à onglets qui se ' +
            'souvient de votre choix.',
          life: 'Jusqu’à l’effacement des données du site',
        },
      ],
      tail: [
        'Aucun cookie publicitaire, pixel de traçage ou bouton de réseau social. Les ' +
          'polices viennent de chaque site lui-même, et la recherche de la documentation ' +
          'tourne dans votre navigateur : les mots que vous tapez ne sont jamais envoyés.',
      ],
    },
    {
      title: 'Pourquoi il n’y a pas de bandeau de consentement',
      body: [
        [
          'Un bandeau est dû quand un site dépose quelque chose dont il n’a pas besoin pour ' +
            'fournir ce que vous avez demandé. Ici le cookie est celui de l’hébergeur, les ' +
            'quatre autres clés ne retiennent qu’un réglage d’affichage, et le compteur ne ' +
            'dépose rien : un bandeau n’aurait rien à vous faire accepter.',
        ],
      ],
    },
    {
      title: 'Vos droits',
      body: [
        [
          'Le droit européen vous donne l’accès, la rectification, l’effacement et ' +
            'l’opposition. Ces compteurs ne contiennent rien qui vous désigne. Pour toute ' +
            'question ou demande, écrivez à ',
          { link: 'privacy@badlen.fr', href: 'mailto:privacy@badlen.fr' },
          '.',
        ],
      ],
    },
    {
      title: 'Ce que ces sites ne font pas',
      body: [],
      bullets: [
        'Ni compte ni connexion.',
        'Aucun formulaire : rien ne vous demande votre nom ou votre adresse.',
        'Pas de lettre d’information, donc aucune liste où figurer.',
        'Aucune publicité et aucun pixel d’annonceur.',
        'Rien n’est vendu ni loué.',
      ],
    },
  ],
};

export const privacy: Record<Lang, PrivacyCopy> = { en, fr };

/**
 * What stands above the opt-out button, per site: it works for the site it is on, and the
 * other site keeps a button of its own on its own privacy page.
 */
export const optOutNotes: Record<'site' | 'docs', Record<Lang, Piece[]>> = {
  site: {
    en: [
      'The button below sets that key for you on badlen.fr only, each site having its own local storage. The documentation has a button of its own on ',
      { link: 'its privacy page', href: 'https://docs.badlen.fr/privacy/' },
      '.',
    ],
    fr: [
      `Le bouton ci-dessous pose cette clé à votre place sur badlen.fr seulement, chaque site ayant son propre stockage local. La documentation a son propre bouton sur `,
      { link: 'sa page de confidentialité', href: 'https://docs.badlen.fr/fr/privacy/' },
      '.',
    ],
  },
  docs: {
    en: [
      'The button below sets that key for you on docs.badlen.fr only, each site having its own local storage. The front page has a button of its own on ',
      { link: 'its privacy page', href: 'https://badlen.fr/privacy/' },
      '.',
    ],
    fr: [
      `Le bouton ci-dessous pose cette clé à votre place sur docs.badlen.fr seulement, chaque site ayant son propre stockage local. La page d’accueil a son propre bouton sur `,
      { link: 'sa page de confidentialité', href: 'https://badlen.fr/fr/privacy/' },
      '.',
    ],
  },
};

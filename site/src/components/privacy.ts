/**
 * Every sentence of the privacy page, in both languages, in one file.
 *
 * It is the sibling of `copy.ts` and follows the same rule for the same reason: the page
 * is drawn once and served twice, so the only thing that differs between the halves is
 * the words and the addresses they point at. `PrivacyPage.astro` holds the markup and
 * reads a `PrivacyCopy` out of this table.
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
import type { Lang, Piece } from './copy';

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
      'What badlen.fr and docs.badlen.fr learn from a visit: one audience counter on a ' +
      'server the project runs itself, what the host adds on the way out, and the five ' +
      'things a visit leaves in your browser.',
  },
  title: 'Privacy',
  lead:
    'What badlen.fr and docs.badlen.fr learn from a visit, and what they do not. ' +
    'Everything below was read off the published sites.',
  measured: 'Measured on 7 October 2026',
  sections: [
    {
      title: 'This site is not the software',
      body: [
        [
          'This page is about two sites: ',
          { strong: 'badlen.fr' },
          ', the front page, and ',
          { strong: 'docs.badlen.fr' },
          ', the documentation. It is not about Badlen, the software.',
        ],
        [
          'Badlen runs on your machine, in your containers, against your database. An ' +
            'installed instance contacts no server of this project’s, sends no ' +
            'measurement anywhere, and there is no access through which this project could ' +
            'read what it holds. Your accounts, your amounts and your history have never ' +
            'passed through this site and will not. The online demo at demo.badlen.fr is ' +
            'no instance either: the whole application runs in your browser, and nothing ' +
            'typed there leaves it. Only the same anonymous visit counter, on a site of its ' +
            'own, counts its visits.',
        ],
      ],
    },
    {
      title: 'Who runs this site',
      body: [
        [
          'Both sites are published by the Badlen project, which also maintains the software. ' +
            'The pages are served by Cloudflare on a free plan, and the audience measurement ' +
            'runs on a server the project runs itself. There is no company behind it, no ' +
            'subcontractor, and none of it is handed to a third party.',
        ],
        ['The project answers for these pages, and its repository is how to reach it.'],
      ],
      link: { label: 'The project on GitHub', href: 'https://github.com/Metalhearf/badlen' },
    },
    {
      title: 'What is measured of a visit',
      body: [
        [
          'Every page loads one measurement script, ',
          { code: 'stats.js' },
          ', served by ',
          { code: 'umami.metalhearf.fr' },
          '. Each time a page opens it sends a single line, and that line holds this and ' +
            'nothing more: the site’s identifier, the page address, its title, the hostname, ' +
            'the page you came from, the language your browser is set to, and the size of ' +
            'your screen. Each of the two sites counts under an identifier of its own.',
        ],
        [
          'That server is one the project runs itself, not a service this site sends its ' +
            'traffic to. It runs ',
          {
            link: 'Umami',
            href: 'https://github.com/umami-software/umami',
            name: 'Umami on GitHub',
          },
          ', an open-source audience counter whose code is public. Those lines reach no ' +
            'provider, are sold to nobody and are crossed with nothing, because there is no ' +
            'ad network at the other end of them.',
        ],
        [
          'The script stores nothing in your browser and sends no identifier of your own, ' +
            'so nothing it sends can recognise you from one visit to the next or follow you ' +
            'to another site. It builds a page counter. Like every server that receives a ' +
            'request, that one sees the IP address the request comes from.',
        ],
        [
          'If you would rather not be counted, any content blocker stops the script and the ' +
            'site loses nothing without it. You can also set the key ',
          { code: 'umami.disabled' },
          ' to ',
          { code: '1' },
          ' in each site’s local storage, which the script reads before sending anything. ' +
            'The script also honours your browser’s Do Not Track setting. The button below ' +
            'sets that key for you on badlen.fr, and the link at the foot of every ' +
            'documentation page does the same there.',
        ],
      ],
      optOut: {
        stop: 'Don’t count my visits',
        stopped: 'Your visits are no longer counted.',
        undo: 'Undo',
      },
    },
    {
      title: 'What Cloudflare sees, and what it adds',
      body: [
        [
          'Cloudflare serves these pages and shields them from hostile traffic. Answering a ' +
            'request means receiving it, so Cloudflare necessarily sees your IP address, ' +
            'the address you asked for, which browser asked and which country it asked ' +
            'from. No site chooses that: it is what being hosted anywhere means, and a site ' +
            'that promises otherwise is promising something it does not control.',
        ],
        [
          'Two things are added to every page without passing through this repository’s ' +
            'code. Both are in the source of any page served here.',
        ],
        [
          'Cloudflare injects a bot-detection script into an invisible one-pixel frame on ' +
            'every page it serves. The script questions the browser and leaves the ',
          { code: 'cf_clearance' },
          ' cookie behind. This site did not ask for that script, and the free plan has no ' +
            'switch that turns it off.',
        ],
        [
          'Cloudflare also adds prefetching rules, so that the next page arrives faster. ' +
            'Your browser may therefore fetch a page you have not opened.',
        ],
      ],
    },
    {
      title: 'What a visit leaves in your browser',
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
        'There is no advertising cookie, tracking pixel or social button. The ' +
          'typefaces are served by each site itself rather than fetched from a font service. And ' +
          'the search box in the documentation sends nothing anywhere. It downloads pieces ' +
          'of an index from docs.badlen.fr and searches them inside your browser, so no server ' +
          'ever receives the words you type into it.',
      ],
    },
    {
      title: 'Why there is no consent banner',
      body: [
        [
          'A banner is owed when a site stores or reads something it does not need in order ' +
            'to deliver what you asked for, typically to follow you around or to show you ' +
            'advertising. Nothing here falls under that. The cookie is placed by the host to ' +
            'tell a reader from a robot, the four other keys carry nothing but a display ' +
            'setting (a theme, a palette, a folded menu, a chosen tab), and the audience ' +
            'measurement stores nothing at all, so a banner would have nothing to ask you to ' +
            'accept.',
        ],
      ],
    },
    {
      title: 'How long any of it is kept',
      body: [
        [
          'Cloudflare’s cookie expires a year after it is placed. You can clear it with this ' +
            'site’s data at any time, and it will be placed again on your next visit. ' +
            'The four settings last until you clear that same data, except the menu state, ' +
            'which goes when the tab closes.',
        ],
        [
          'The measurement lines do not expire on their own. The tool purges nothing, so ' +
            'they stay in its database until they are deleted by hand. No retention period ' +
            'is written here, because nothing would enforce one.',
        ],
      ],
    },
    {
      title: 'Your rights, and what they amount to here',
      body: [
        [
          'European law gives you a right of access, correction, erasure and objection, and ' +
            'they hold here as everywhere. Exercising a right of access means someone being ' +
            'able to find your data, and there is nothing in these counters that designates ' +
            'you: no account, no identifier, no name, nothing you could be asked to prove ' +
            'you are, so a request would find nothing to show you.',
        ],
        [
          'If you think otherwise, or want to ask all the same, the channel is the project’s ' +
            'repository. It is public, and it is the only channel this project has.',
        ],
      ],
      link: { label: 'Ask on GitHub', href: 'https://github.com/Metalhearf/badlen/discussions' },
    },
    {
      title: 'What this site does not do',
      body: [],
      bullets: [
        'No account and no sign-in. There is nothing to create here.',
        'No form: no page asks for your name, your address or anything else.',
        'No newsletter, so no list to be on.',
        'No advertising, no ad network, no advertiser’s pixel.',
        'Nothing is sold, rented or shared.',
      ],
    },
  ],
};

const fr: PrivacyCopy = {
  meta: {
    title: 'Confidentialité | Badlen',
    description:
      'Ce que badlen.fr et docs.badlen.fr apprennent d’une visite : un compteur ' +
      'd’audience sur un serveur que le projet tient lui-même, ce que l’hébergeur ajoute ' +
      'au passage, et les cinq traces qu’une visite laisse dans votre navigateur.',
  },
  title: 'Confidentialité',
  lead:
    'Ce que badlen.fr et docs.badlen.fr apprennent d’une visite, et ce qu’ils n’en ' +
    'apprennent pas. Tout ce qui suit a été relevé sur les sites publiés.',
  measured: 'Relevé le 7 octobre 2026',
  sections: [
    {
      title: 'Ce site n’est pas le logiciel',
      body: [
        [
          'Cette page parle de deux sites : ',
          { strong: 'badlen.fr' },
          ', la page d’accueil, et ',
          { strong: 'docs.badlen.fr' },
          ', la documentation. Elle ne parle pas de Badlen, le logiciel.',
        ],
        [
          'Badlen tourne sur votre machine, dans vos conteneurs, contre votre base de ' +
            'données. Une instance installée ne contacte aucun serveur de ce projet, ' +
            'n’envoie de mesure nulle part, et il n’existe aucun accès par lequel ce ' +
            'projet pourrait lire ce qu’elle contient. Vos comptes, vos montants et ' +
            'votre historique n’ont jamais traversé ce site et ne le traverseront pas. La ' +
            'démo en ligne, demo.badlen.fr, n’est pas une instance non plus : toute ' +
            'l’application tourne dans votre navigateur, et rien de ce que vous y saisissez ' +
            'n’en sort. Seul le même compteur de visites anonyme, sur un site à lui, en ' +
            'compte les visites.',
        ],
      ],
    },
    {
      title: 'Qui tient ce site',
      body: [
        [
          'Les deux sites sont publiés par le projet Badlen, qui maintient aussi le ' +
            'logiciel. Les pages sont servies par Cloudflare, sur un plan gratuit, et la ' +
            'mesure d’audience tourne sur un serveur que le projet tient lui-même. Il n’y a ' +
            'pas d’entreprise derrière, pas de sous-traitant, et rien de tout cela n’est ' +
            'transmis à un tiers.',
        ],
        ['C’est le projet qui répond de ces pages, et son dépôt est la manière de le joindre.'],
      ],
      link: { label: 'Le projet sur GitHub', href: 'https://github.com/Metalhearf/badlen' },
    },
    {
      title: 'Ce qui est mesuré d’une visite',
      body: [
        [
          'Chaque page charge un script de mesure, ',
          { code: 'stats.js' },
          ', servi par ',
          { code: 'umami.metalhearf.fr' },
          '. À chaque page ouverte il envoie une seule ligne, et cette ligne contient ceci ' +
            'et rien de plus : l’identifiant du site, l’adresse de la page, son titre, le ' +
            'nom de domaine, la page d’où vous venez, la langue réglée dans votre ' +
            'navigateur et la taille de votre écran. Chacun des deux sites est compté sous ' +
            'un identifiant à lui.',
        ],
        [
          'Ce serveur, c’est le projet qui le tient lui-même, pas un service à qui ce ' +
            'site enverrait son trafic. Il fait tourner ',
          {
            link: 'Umami',
            href: 'https://github.com/umami-software/umami',
            name: 'Umami sur GitHub',
          },
          ', un compteur d’audience libre dont le code est public. Ces lignes n’arrivent ' +
            'chez aucun prestataire, ne sont revendues à personne et ne sont croisées avec ' +
            'rien, parce qu’il n’y a aucune régie au bout.',
        ],
        [
          'Le script ne dépose rien dans votre navigateur et n’envoie aucun identifiant qui ' +
            'vous soit propre : rien dans ce qu’il transmet ne peut vous reconnaître d’une ' +
            'visite à l’autre ni vous suivre vers un autre site. Il construit un compteur de ' +
            'pages. Comme tout serveur qui reçoit une requête, celui-là voit l’adresse IP ' +
            'd’où elle part.',
        ],
        [
          'Si vous préférez n’être pas compté, n’importe quel bloqueur arrête ce script et ' +
            'le site ne perd rien sans lui. Vous pouvez aussi poser la clé ',
          { code: 'umami.disabled' },
          ' à ',
          { code: '1' },
          ' dans le stockage local de chaque site, que le script lit avant d’envoyer quoi ' +
            'que ce soit. Le script respecte aussi le réglage « Ne pas me suivre » de votre ' +
            'navigateur. Le bouton ci-dessous pose cette clé à votre place sur badlen.fr, et ' +
            'le lien en pied de chaque page de la documentation fait de même là-bas.',
        ],
      ],
      optOut: {
        stop: 'Ne pas compter mes visites',
        stopped: 'Vos visites ne sont plus comptées.',
        undo: 'Annuler',
      },
    },
    {
      title: 'Ce que Cloudflare voit, et ce qu’il ajoute',
      body: [
        [
          'Cloudflare sert ces pages et les protège du trafic hostile. Répondre à une ' +
            'requête suppose de la recevoir : Cloudflare voit donc nécessairement votre ' +
            'adresse IP, l’adresse demandée, quel navigateur l’a demandée et depuis quel ' +
            'pays. Aucun site ne choisit cela : c’est ce qu’implique d’être hébergé quelque ' +
            'part, et un site qui prétend le contraire promet une chose qu’il ne maîtrise ' +
            'pas.',
        ],
        [
          'Deux choses s’ajoutent à chaque page sans passer par le code de ce dépôt. ' +
            'Toutes deux sont dans la source de n’importe quelle page servie ici.',
        ],
        [
          'Cloudflare insère un script de détection de robots dans un cadre invisible d’un ' +
            'pixel sur chaque page servie. Le script interroge le navigateur et laisse ' +
            'derrière lui le cookie ',
          { code: 'cf_clearance' },
          '. Ce site n’a pas demandé ce script, et le plan gratuit n’offre aucun réglage qui ' +
            'l’éteigne.',
        ],
        [
          'Cloudflare ajoute aussi des règles de préchargement, pour que la page suivante ' +
            'arrive plus vite. Votre navigateur peut donc demander une page que vous n’avez ' +
            'pas ouverte.',
        ],
      ],
    },
    {
      title: 'Ce qu’une visite laisse dans votre navigateur',
      body: [['Cinq choses, et les voici toutes.']],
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
        'Il n’y a ni cookie publicitaire, ni pixel de traçage, ni bouton de réseau ' +
          'social. Les polices sont servies par chaque site ' +
          'lui-même au lieu d’être demandées à un service de polices. Et le champ de ' +
          'recherche de la documentation n’envoie rien nulle part. Il télécharge des ' +
          'morceaux d’index depuis docs.badlen.fr et les parcourt dans votre navigateur, si bien ' +
          'qu’aucun serveur ne reçoit jamais les mots que vous y tapez.',
      ],
    },
    {
      title: 'Pourquoi il n’y a pas de bandeau',
      body: [
        [
          'Un bandeau de consentement est dû quand un site dépose ou lit quelque chose dont ' +
            'il n’a pas besoin pour rendre le service demandé, typiquement pour vous suivre ' +
            'ou pour vous afficher de la publicité. Rien ici n’entre dans ce cas : le cookie ' +
            'est posé par l’hébergeur pour distinguer un lecteur d’un robot, les quatre ' +
            'autres clés ne portent rien d’autre qu’un réglage d’affichage (un thème, une ' +
            'palette, un menu replié, un onglet choisi), et la mesure d’audience ne dépose ' +
            'rien du tout, si bien qu’un bandeau n’aurait rien à vous faire accepter.',
        ],
      ],
    },
    {
      title: 'Combien de temps tout cela est gardé',
      body: [
        [
          'Le cookie de Cloudflare expire un an après avoir été posé. Vous pouvez l’effacer ' +
            'avec les données du site à tout moment, et il sera reposé à la visite ' +
            'suivante. Les quatre réglages durent jusqu’à l’effacement de ces mêmes ' +
            'données, sauf l’état du menu, qui part à la fermeture de l’onglet.',
        ],
        [
          'Les lignes de mesure, elles, n’expirent pas d’elles-mêmes. L’outil ne purge ' +
            'rien, donc elles restent dans sa base tant qu’elles ne sont pas supprimées à ' +
            'la main. Aucune durée de conservation n’est écrite ici, parce que rien ne la ' +
            'ferait respecter.',
        ],
      ],
    },
    {
      title: 'Vos droits, et ce qu’ils valent ici',
      body: [
        [
          'Le droit européen vous donne un droit d’accès, de rectification, d’effacement et ' +
            'd’opposition, et il s’applique ici comme partout. Exercer un droit d’accès ' +
            'suppose que quelqu’un puisse retrouver vos données, et il n’y a dans ces ' +
            'compteurs rien qui vous désigne : pas de compte, pas d’identifiant, pas de nom, ' +
            'rien dont on pourrait vous demander de prouver que c’est vous, si bien qu’une ' +
            'demande ne trouverait rien à vous montrer.',
        ],
        [
          'Si vous pensez le contraire, ou si vous voulez poser la question malgré tout, le ' +
            'canal est le dépôt du projet. Il est public, et c’est le seul canal qu’a ce ' +
            'projet.',
        ],
      ],
      link: {
        label: 'Demander sur GitHub',
        href: 'https://github.com/Metalhearf/badlen/discussions',
      },
    },
    {
      title: 'Ce que ce site ne fait pas',
      body: [],
      bullets: [
        'Pas de compte et pas de connexion. Il n’y a rien à créer ici.',
        'Pas de formulaire : aucune page ne demande votre nom, votre adresse ni quoi que ce soit.',
        'Pas de lettre d’information, donc aucune liste où figurer.',
        'Pas de publicité, pas de régie, pas de pixel d’annonceur.',
        'Rien n’est vendu, loué ni partagé.',
      ],
    },
  ],
};

export const privacy: Record<Lang, PrivacyCopy> = { en, fr };

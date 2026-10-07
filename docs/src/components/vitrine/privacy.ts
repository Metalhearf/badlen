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
    title: 'Privacy — Badlen',
    description:
      'What badlen.fr learns from a visit: one audience counter on the maintainer’s own ' +
      'machine, what the host adds on the way out, and the five things a visit leaves in ' +
      'your browser.',
  },
  title: 'Privacy',
  lead:
    'What badlen.fr learns from a visit, and what it does not. Everything below was read ' +
    'off the published site rather than written from memory.',
  measured: 'Measured on 7 October 2026',
  sections: [
    {
      title: 'This site is not the software',
      body: [
        [
          'This page is about ',
          { strong: 'badlen.fr' },
          ': the front page you came from and the documentation under ',
          { code: '/docs/' },
          '. It is not about Badlen, the software.',
        ],
        [
          'Badlen runs on your machine, in your containers, against your database. An ' +
            'installed instance contacts no server of the maintainer’s, sends no ' +
            'measurement anywhere, and there is no access through which anyone here could ' +
            'read what it holds. Your accounts, your amounts and your history have never ' +
            'passed through this site and will not. There is no public instance of Badlen ' +
            'to visit either: the demonstration account the documentation describes is one ' +
            'your own instance carries.',
        ],
        [
          'That is also why this page is short. A site that shows a product has a surface ' +
            'worth describing; a wealth manager you host yourself does not have one at all.',
        ],
      ],
    },
    {
      title: 'Who runs this site',
      body: [
        [
          'Badlen is maintained by one person in their spare time, and the same person runs ' +
            'this site. The pages are served by Cloudflare on a free plan, and the audience ' +
            'measurement runs on a machine of the maintainer’s own. There is no company ' +
            'behind it, no subcontractor, and nobody else for anything to be handed to.',
        ],
      ],
    },
    {
      title: 'What is measured of a visit',
      body: [
        [
          'Every page loads one measurement script, ',
          { code: 'stats.js' },
          ', served by ',
          { code: 'umami.metalhearf.fr' },
          '. Each time a page opens it sends a single line, and that line holds exactly: ' +
            'the site’s identifier, the page address, its title, the hostname, the page you ' +
            'came from, the language your browser is set to, and the size of your screen. ' +
            'Nothing else.',
        ],
        [
          'The address is the part that matters. ',
          { code: 'umami.metalhearf.fr' },
          ' is ',
          { strong: 'the maintainer’s own machine' },
          ', not a service this site sends its traffic to. Those lines reach no provider, ' +
            'are sold to nobody and are crossed with nothing, because there is no ad ' +
            'network at the other end of them.',
        ],
        [
          'The script stores nothing in your browser and sends no identifier of your own, ' +
            'so nothing in what it sends can recognise you from one visit to the next or ' +
            'follow you to another site. What it builds is a page counter, not a profile. ' +
            'Like every server that receives a request, that one sees the IP address the ' +
            'request comes from.',
        ],
        [
          'If you would rather not be counted, any content blocker stops the script and the ' +
            'site loses nothing without it. You can also set the key ',
          { code: 'umami.disabled' },
          ' to ',
          { code: '1' },
          ' in this site’s local storage, which the script reads before sending anything.',
        ],
      ],
    },
    {
      title: 'What Cloudflare sees, and what it adds',
      body: [
        [
          'Cloudflare serves these pages and shields them from hostile traffic. Answering a ' +
            'request means receiving it, so Cloudflare necessarily sees your IP address, ' +
            'the address you asked for, which browser asked and which country it asked ' +
            'from. That is not a choice this site made: it is what being hosted anywhere ' +
            'means, and a site that promises otherwise is promising something it does not ' +
            'control.',
        ],
        [
          'Two things are added to every page without passing through this repository’s ' +
            'code, and they are here because you will find them in the page if you look.',
        ],
        [
          { strong: 'A bot-detection script.' },
          ' Cloudflare injects it into an invisible one-pixel frame on every page it serves, ' +
            'it questions the browser, and it leaves the ',
          { code: 'cf_clearance' },
          ' cookie behind. ',
          { strong: 'The free plan offers no way to turn it off' },
          ' — it is there, it was not asked for, and there is no switch to remove it.',
        ],
        [
          { strong: 'Prefetching rules,' },
          ' which Cloudflare adds so that the next page arrives faster. Your browser may ' +
            'therefore fetch a page you have not opened.',
        ],
      ],
    },
    {
      title: 'What a visit leaves in your browser',
      body: [['Five things, and this is all of them.']],
      items: [
        {
          key: 'cf_clearance',
          what: 'Cookie. Cloudflare’s bot detection puts it there; nothing on this site asks for it.',
          life: 'One year',
        },
        {
          key: 'badlen-vitrine-theme',
          what:
            'Local storage. Light or dark, for the whole site. Nothing is written until ' +
            'you touch the switch.',
          life: 'Until you clear this site’s data',
        },
        {
          key: 'starlight-theme',
          what:
            'Local storage. The same choice again, under the name the documentation’s ' +
            'engine looks for. It is written as soon as you open a documentation page.',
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
        'There is no sixth: no advertising cookie, no tracking pixel, no social button. The ' +
          'typefaces are served from badlen.fr rather than fetched from a font service. And ' +
          'the search box in the documentation sends nothing anywhere — it downloads pieces ' +
          'of an index from this site and searches them inside your browser, so no server ' +
          'ever receives the words you type into it.',
      ],
    },
    {
      title: 'Why there is no consent banner',
      body: [
        [
          'A banner is owed when a site stores or reads something it does not need in order ' +
            'to deliver what you asked for — typically to follow you around, or to show you ' +
            'advertising. Nothing here falls under that. The cookie is placed by the host to ' +
            'tell a reader from a robot, the four other keys carry nothing but a display ' +
            'setting — a theme, a folded menu, a chosen tab — and the audience measurement ' +
            'stores nothing at all. Asking you to click “I accept” would be a rite with ' +
            'no object.',
        ],
      ],
    },
    {
      title: 'How long any of it is kept',
      body: [
        [
          'Cloudflare’s cookie expires a year after it is placed. You can clear it with this ' +
            'site’s data whenever you like, and it will be placed again on your next visit. ' +
            'The four settings last until you clear that same data, except the menu state, ' +
            'which goes when the tab closes.',
        ],
        [
          'The measurement lines do not expire on their own. The tool purges nothing, so ' +
            'they stay in its database until the maintainer deletes them. That is worth ' +
            'writing down rather than quoting a retention period nothing would enforce.',
        ],
      ],
    },
    {
      title: 'Your rights, and what they amount to here',
      body: [
        [
          'European law gives you a right of access, correction, erasure and objection, and ' +
            'they hold here as everywhere. It is worth saying plainly what they come to: ' +
            'exercising a right of access means someone being able to find your data, and ' +
            'there is nothing in these counters that designates you — no account, no ' +
            'identifier, no name, nothing you could be asked to prove you are. A request ' +
            'would find nothing to show you, not out of bad faith but because there is ' +
            'nothing there.',
        ],
        [
          'If you think otherwise, or simply want to ask, the channel is the project’s ' +
            'repository. It is public, and it is the only channel this project has.',
        ],
      ],
      link: { label: 'Ask on GitHub', href: 'https://github.com/Metalhearf/badlen/issues' },
    },
    {
      title: 'What this site does not do',
      body: [],
      bullets: [
        'No account and no sign-in. There is nothing to create here.',
        'No form. Not one page asks for your name, your address or anything else.',
        'No newsletter, so no list to be on.',
        'No advertising, no ad network, no advertiser’s pixel.',
        'Nothing is sold, rented or shared. There is no buyer, because there is no merchandise.',
      ],
    },
  ],
};

const fr: PrivacyCopy = {
  meta: {
    title: 'Confidentialité — Badlen',
    description:
      'Ce que badlen.fr apprend d’une visite : un compteur d’audience sur la machine du ' +
      'mainteneur, ce que l’hébergeur ajoute au passage, et les cinq traces qu’une visite ' +
      'laisse dans votre navigateur.',
  },
  title: 'Confidentialité',
  lead:
    'Ce que badlen.fr apprend d’une visite, et ce qu’il n’en apprend pas. Tout ce qui suit ' +
    'a été relevé sur le site publié plutôt qu’écrit de mémoire.',
  measured: 'Relevé le 7 octobre 2026',
  sections: [
    {
      title: 'Ce site n’est pas le logiciel',
      body: [
        [
          'Cette page parle de ',
          { strong: 'badlen.fr' },
          ' : la page d’accueil d’où vous venez et la documentation sous ',
          { code: '/docs/' },
          '. Elle ne parle pas de Badlen, le logiciel.',
        ],
        [
          'Badlen tourne sur votre machine, dans vos conteneurs, contre votre base de ' +
            'données. Une instance installée ne contacte aucun serveur du mainteneur, ' +
            'n’envoie de mesure nulle part, et il n’existe aucun accès par lequel ' +
            'quiconque ici pourrait lire ce qu’elle contient. Vos comptes, vos montants et ' +
            'votre historique n’ont jamais traversé ce site et ne le traverseront pas. Il ' +
            'n’existe pas non plus d’instance publique de Badlen à visiter : le compte de ' +
            'démonstration que décrit la documentation est celui que porte votre propre ' +
            'instance.',
        ],
        [
          'C’est aussi pourquoi cette page est courte. Un site qui présente un produit a ' +
            'une surface à décrire ; un gestionnaire de patrimoine que vous hébergez ' +
            'vous-même n’en a aucune.',
        ],
      ],
    },
    {
      title: 'Qui tient ce site',
      body: [
        [
          'Badlen est maintenu par une seule personne sur son temps libre, et c’est la même ' +
            'personne qui tient ce site. Les pages sont servies par Cloudflare, sur un plan ' +
            'gratuit, et la mesure d’audience tourne sur une machine du mainteneur. Il n’y ' +
            'a pas d’entreprise derrière, pas de sous-traitant, et personne d’autre à qui ' +
            'quoi que ce soit pourrait être transmis.',
        ],
      ],
    },
    {
      title: 'Ce qui est mesuré d’une visite',
      body: [
        [
          'Chaque page charge un script de mesure, ',
          { code: 'stats.js' },
          ', servi par ',
          { code: 'umami.metalhearf.fr' },
          '. À chaque page ouverte il envoie une seule ligne, et cette ligne contient ' +
            'exactement ceci : l’identifiant du site, l’adresse de la page, son titre, le ' +
            'nom de domaine, la page d’où vous venez, la langue réglée dans votre ' +
            'navigateur et la taille de votre écran. Rien d’autre.',
        ],
        [
          'L’adresse est ce qui compte. ',
          { code: 'umami.metalhearf.fr' },
          ' est ',
          { strong: 'la machine du mainteneur' },
          ', pas un service à qui ce site enverrait son trafic. Ces lignes n’arrivent chez ' +
            'aucun prestataire, ne sont revendues à personne et ne sont croisées avec rien, ' +
            'parce qu’il n’y a aucune régie au bout.',
        ],
        [
          'Le script ne dépose rien dans votre navigateur et n’envoie aucun identifiant qui ' +
            'vous soit propre : rien dans ce qu’il transmet ne peut vous reconnaître d’une ' +
            'visite à l’autre ni vous suivre vers un autre site. Ce qu’il construit est un ' +
            'compteur de pages, pas un profil. Comme tout serveur qui reçoit une requête, ' +
            'celui-là voit l’adresse IP d’où elle part.',
        ],
        [
          'Si vous préférez n’être pas compté, n’importe quel bloqueur arrête ce script et ' +
            'le site ne perd rien sans lui. Vous pouvez aussi poser la clé ',
          { code: 'umami.disabled' },
          ' à ',
          { code: '1' },
          ' dans le stockage local de ce site, que le script lit avant d’envoyer quoi que ' +
            'ce soit.',
        ],
      ],
    },
    {
      title: 'Ce que Cloudflare voit, et ce qu’il ajoute',
      body: [
        [
          'Cloudflare sert ces pages et les protège du trafic hostile. Répondre à une ' +
            'requête suppose de la recevoir : Cloudflare voit donc nécessairement votre ' +
            'adresse IP, l’adresse demandée, quel navigateur l’a demandée et depuis quel ' +
            'pays. Ce n’est pas un choix de ce site, c’est ce qu’implique d’être hébergé ' +
            'quelque part, et un site qui prétend le contraire promet une chose qu’il ne ' +
            'maîtrise pas.',
        ],
        [
          'Deux choses s’ajoutent à chaque page sans passer par le code de ce dépôt, et ' +
            'elles sont ici parce qu’on les trouve dans la page quand on la regarde.',
        ],
        [
          { strong: 'Un script de détection de robots.' },
          ' Cloudflare l’insère dans un cadre invisible d’un pixel sur chaque page servie, ' +
            'il interroge le navigateur, et il laisse derrière lui le cookie ',
          { code: 'cf_clearance' },
          '. ',
          { strong: 'Le plan gratuit n’offre aucun moyen de l’éteindre' },
          ' — il est là, il n’a pas été demandé, et il n’y a pas d’interrupteur pour ' +
            'l’enlever.',
        ],
        [
          { strong: 'Des règles de préchargement,' },
          ' que Cloudflare ajoute pour que la page suivante arrive plus vite. Votre ' +
            'navigateur peut donc demander une page que vous n’avez pas ouverte.',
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
          key: 'badlen-vitrine-theme',
          what:
            'Stockage local. Clair ou sombre, pour tout le site. Rien n’est écrit tant que ' +
            'vous ne touchez pas l’interrupteur.',
          life: 'Jusqu’à l’effacement des données du site',
        },
        {
          key: 'starlight-theme',
          what:
            'Stockage local. Le même choix une seconde fois, sous le nom que cherche le ' +
            'moteur de la documentation. Il s’écrit dès que vous ouvrez une page de ' +
            'documentation.',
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
        'Il n’y en a pas une sixième : pas de cookie publicitaire, pas de pixel de ' +
          'traçage, pas de bouton de réseau social. Les polices sont servies depuis ' +
          'badlen.fr au lieu d’être demandées à un service de polices. Et le champ de ' +
          'recherche de la documentation n’envoie rien nulle part — il télécharge des ' +
          'morceaux d’index depuis ce site et les parcourt dans votre navigateur, si bien ' +
          'qu’aucun serveur ne reçoit jamais les mots que vous y tapez.',
      ],
    },
    {
      title: 'Pourquoi il n’y a pas de bandeau',
      body: [
        [
          'Un bandeau de consentement est dû quand un site dépose ou lit quelque chose dont ' +
            'il n’a pas besoin pour rendre le service demandé — typiquement pour vous ' +
            'suivre, ou pour vous afficher de la publicité. Rien ici n’entre dans ce cas : ' +
            'le cookie est posé par l’hébergeur pour distinguer un lecteur d’un robot, les ' +
            'quatre autres clés ne portent rien d’autre qu’un réglage d’affichage — un ' +
            'thème, un menu replié, un onglet choisi — et la mesure d’audience ne dépose ' +
            'rien du tout. Vous demander de cliquer sur ' +
            '« j’accepte » serait un rite sans objet.',
        ],
      ],
    },
    {
      title: 'Combien de temps tout cela est gardé',
      body: [
        [
          'Le cookie de Cloudflare expire un an après avoir été posé. Vous pouvez l’effacer ' +
            'avec les données du site quand vous voulez, et il sera reposé à la visite ' +
            'suivante. Les quatre réglages durent jusqu’à l’effacement de ces mêmes ' +
            'données, sauf l’état du menu, qui part à la fermeture de l’onglet.',
        ],
        [
          'Les lignes de mesure, elles, n’expirent pas d’elles-mêmes. L’outil ne purge ' +
            'rien, donc elles restent dans sa base tant que le mainteneur ne les supprime ' +
            'pas. Mieux vaut l’écrire que citer une durée de conservation que rien ne ' +
            'ferait respecter.',
        ],
      ],
    },
    {
      title: 'Vos droits, et ce qu’ils valent ici',
      body: [
        [
          'Le droit européen vous donne un droit d’accès, de rectification, d’effacement et ' +
            'd’opposition, et il s’applique ici comme partout. Il vaut la peine de dire ' +
            'franchement à quoi ils reviennent : exercer un droit d’accès suppose que ' +
            'quelqu’un puisse retrouver vos données, et il n’y a dans ces compteurs rien ' +
            'qui vous désigne — pas de compte, pas d’identifiant, pas de nom, rien dont on ' +
            'pourrait vous demander de prouver que c’est vous. Une demande ne trouverait ' +
            'rien à vous montrer, non par mauvaise volonté mais parce qu’il n’y a rien.',
        ],
        [
          'Si vous pensez le contraire, ou si vous voulez simplement poser la question, le ' +
            'canal est le dépôt du projet. Il est public, et c’est le seul canal qu’a ce ' +
            'projet.',
        ],
      ],
      link: { label: 'Demander sur GitHub', href: 'https://github.com/Metalhearf/badlen/issues' },
    },
    {
      title: 'Ce que ce site ne fait pas',
      body: [],
      bullets: [
        'Pas de compte et pas de connexion. Il n’y a rien à créer ici.',
        'Pas de formulaire. Aucune page ne demande votre nom, votre adresse ni quoi que ce soit.',
        'Pas de lettre d’information, donc aucune liste où figurer.',
        'Pas de publicité, pas de régie, pas de pixel d’annonceur.',
        'Rien n’est vendu, loué ni partagé. Il n’y a pas d’acheteur, parce qu’il n’y a pas de marchandise.',
      ],
    },
  ],
};

export const privacy: Record<Lang, PrivacyCopy> = { en, fr };

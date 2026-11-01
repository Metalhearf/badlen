/**
 * The documentation home's cards: one per top-level sidebar section, each leading to the
 * section's first page. A section added to the sidebar needs a card here. `icon` names a
 * Lucide file in `assets/icons/sidebar/`. Read by `SectionGrid.astro` and by `llmsTxt.ts`.
 */
export const sections = [
  {
    icon: 'signpost',
    href: '/introduction/',
    en: ['Start here', 'What Badlen is, the screens, the online demo and the roadmap.'],
    fr: [
      'Pour commencer',
      "Ce qu'est Badlen, les écrans, la démo en ligne et la feuille de route.",
    ],
  },
  {
    icon: 'download',
    href: '/install/requirements/',
    en: ['Install', 'The machine you need, the configuration, the first start and the proxy.'],
    fr: ['Installer', 'La machine requise, la configuration, le premier démarrage et le proxy.'],
  },
  {
    icon: 'footprints',
    href: '/first-steps/your-first-account/',
    en: ['First steps', 'Your first account and holding, the safety net, and fixing a mistake.'],
    fr: [
      'Premiers pas',
      'Votre premier compte et votre première ligne, le matelas de sécurité, et corriger une erreur.',
    ],
  },
  {
    icon: 'inbox',
    href: '/getting-data-in/ways-in/',
    en: ['Getting data in', 'The five ways in: by hand, with your assistant, or from a file.'],
    fr: [
      'Faire entrer vos données',
      'Les cinq façons de procéder : à la main, avec votre assistant ou depuis un fichier.',
    ],
  },
  {
    icon: 'wallet',
    href: '/your-wealth/dashboard/',
    en: ['Your wealth', 'The dashboard, accounts, holdings, operations, real estate and advice.'],
    fr: [
      'Votre patrimoine',
      "Le tableau de bord, les comptes, les lignes, les opérations, l'immobilier et les conseils.",
    ],
  },
  {
    icon: 'trending-up',
    href: '/planning/goals/',
    en: ['Planning', 'Goals, budget, projections, performance, fees and the simulators.'],
    fr: [
      'Planification',
      'Les objectifs, le budget, les projections, la performance, les frais et les simulateurs.',
    ],
  },
  {
    icon: 'shield',
    href: '/settings-and-security/your-details/',
    en: [
      'Settings and security',
      'Your details, password and 2FA, encryption, export and deletion.',
    ],
    fr: [
      'Réglages et sécurité',
      "Vos informations, le mot de passe et la 2FA, le chiffrement, l'export et la suppression.",
    ],
  },
  {
    icon: 'plug',
    href: '/automation/api-keys/',
    en: ['Automation', 'Scoped API keys and the REST API reference.'],
    fr: ['Automatisation', "Les clés d'API à portée limitée et la référence de l'API REST."],
  },
  {
    icon: 'server',
    href: '/administration/users/',
    en: ['Administration', 'Users, registration, backups, restores and updates of an instance.'],
    fr: [
      'Administration',
      "Les utilisateurs, les inscriptions, les sauvegardes, les restaurations et les mises à jour d'une instance.",
    ],
  },
  {
    icon: 'cog',
    href: '/how-it-works/data-sources/',
    en: ['How it works', 'Where the data comes from, how it stays current, and why no bank sync.'],
    fr: [
      'Comment ça marche',
      "D'où viennent les données, comment elles restent à jour, et pourquoi aucune synchronisation bancaire.",
    ],
  },
  {
    icon: 'life-buoy',
    href: '/help/faq/',
    en: ['Help', 'The FAQ, troubleshooting, accessibility and where to send a report.'],
    fr: ['Aide', "La FAQ, le dépannage, l'accessibilité et où envoyer un signalement."],
  },
  {
    icon: 'heart',
    href: '/contributing/',
    en: ['Contributing', 'Running a checkout, the quality gate, and the architecture.'],
    fr: ['Contribuer', "Lancer une copie du dépôt, la porte de qualité, et l'architecture."],
  },
];

/**
 * The documentation home's cards: one per top-level sidebar section, each leading to the
 * section's first page. A section added to the sidebar needs a card here. `hue` is one of
 * Starlight's colour families, whose `-low` and `-high` steps starlight.css keeps legible in
 * both modes; `icon` names a Lucide
 * file in `assets/icons/sidebar/`. Read by `SectionGrid.astro` and by `llmsTxt.ts`.
 */
export const sections = [
  {
    icon: 'signpost',
    hue: 'blue',
    href: '/introduction/',
    en: ['Start here', 'What Badlen is, its screens, the demo, the roadmap.'],
    fr: ['Pour commencer', 'Badlen, ses écrans, la démo et la feuille de route.'],
  },
  {
    icon: 'download',
    hue: 'blue',
    href: '/install/requirements/',
    en: ['Install', 'Requirements, configuration, first start, proxy.'],
    fr: ['Installer', 'Prérequis, configuration, premier démarrage, proxy.'],
  },
  {
    icon: 'footprints',
    hue: 'blue',
    href: '/first-steps/your-first-account/',
    en: ['First steps', 'Your first account and holding, the safety net.'],
    fr: ['Premiers pas', 'Premier compte, première ligne, matelas de sécurité.'],
  },
  {
    icon: 'inbox',
    hue: 'green',
    href: '/getting-data-in/ways-in/',
    en: ['Getting data in', 'By hand, with your assistant, or from a file.'],
    fr: ['Faire entrer vos données', 'À la main, avec votre assistant ou depuis un fichier.'],
  },
  {
    icon: 'wallet',
    hue: 'green',
    href: '/your-wealth/dashboard/',
    en: ['Your wealth', 'Dashboard, accounts, holdings, operations, advice.'],
    fr: ['Votre patrimoine', 'Tableau de bord, comptes, lignes, opérations, conseils.'],
  },
  {
    icon: 'trending-up',
    hue: 'green',
    href: '/planning/goals/',
    en: ['Planning', 'Goals, budget, projections, fees, simulators.'],
    fr: ['Planification', 'Objectifs, budget, projections, frais, simulateurs.'],
  },
  {
    icon: 'shield',
    hue: 'orange',
    href: '/settings-and-security/your-details/',
    en: ['Settings and security', 'Your details, 2FA, encryption, export, deletion.'],
    fr: ['Réglages et sécurité', 'Vos informations, 2FA, chiffrement, export, suppression.'],
  },
  {
    icon: 'plug',
    hue: 'orange',
    href: '/automation/api-keys/',
    en: ['Automation', 'Scoped API keys and the REST API reference.'],
    fr: ['Automatisation', "Clés d'API à portée limitée et référence de l'API REST."],
  },
  {
    icon: 'server',
    hue: 'orange',
    href: '/administration/users/',
    en: ['Administration', 'Users, backups, restores and updates.'],
    fr: ['Administration', 'Utilisateurs, sauvegardes, restaurations, mises à jour.'],
  },
  {
    icon: 'cog',
    hue: 'purple',
    href: '/how-it-works/data-sources/',
    en: ['How it works', 'Data sources, upkeep, and why no bank sync.'],
    fr: ['Comment ça marche', 'Sources des données, mises à jour, aucune banque connectée.'],
  },
  {
    icon: 'life-buoy',
    hue: 'purple',
    href: '/help/faq/',
    en: ['Help', 'FAQ, troubleshooting, accessibility, reporting.'],
    fr: ['Aide', "FAQ, dépannage, accessibilité, signalement d'un problème."],
  },
  {
    icon: 'heart',
    hue: 'purple',
    href: '/contributing/',
    en: ['Contributing', 'Run a checkout, the quality gate, the architecture.'],
    fr: ['Contribuer', "Lancer le dépôt, la porte de qualité, l'architecture."],
  },
];

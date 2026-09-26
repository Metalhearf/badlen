/**
 * Scopes for programmatic API keys, shared so the API validates against the same list the
 * web UI offers.
 *
 * The two writes exist for the MCP import path, so a leaked key is not merely a leaked
 * view of the figures: it can create an account and write operations into one. No scope
 * deletes anything, which keeps the damage additive and visible.
 *
 * The rule for whatever is added here: never a credentials scope. The provider keys the
 * settings screen stores stay off this surface, because a key that can read the other
 * keys turns one leak into all of them.
 */
export const API_KEY_SCOPES = [
  'accounts:read',
  'dashboard:read',
  'insights:read',
  'transactions:read',
  'prices:read',
  'positions:read',
  'analytics:read',
  'transactions:write',
  'accounts:write',
] as const;
export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

/** Labels and help text for each scope, as the settings UI shows them. */
export const API_KEY_SCOPE_LABELS: Record<ApiKeyScope, { label: string; help: string }> = {
  'accounts:read': {
    label: 'Comptes',
    help: 'Lecture des comptes valorisés (valeur, plus-value, classe).',
  },
  'dashboard:read': {
    label: 'Synthèse',
    help: 'Lecture du patrimoine net et de la répartition.',
  },
  'insights:read': {
    label: 'Réalisations',
    help: 'Lecture des cartes de réalisations et statistiques.',
  },
  'transactions:read': {
    label: 'Transactions',
    help: 'Lecture des transactions récentes.',
  },
  'prices:read': {
    label: 'Prix',
    help: 'Lecture des derniers prix connus de vos actifs.',
  },
  'positions:read': {
    label: 'Positions',
    help: 'Lecture des positions par titre (plus-values latente, réalisée et totale).',
  },
  'analytics:read': {
    label: 'Évolution et performance',
    help: 'Lecture des séries de valeur, dérive, drawdown, jalons et métriques (TRI, TWR, volatilité, Sharpe).',
  },
  'transactions:write': {
    label: 'Import de transactions',
    help: "Écriture: importer des transactions (dédupliquées) dans un compte. Utilisé par l'import MCP.",
  },
  'accounts:write': {
    label: 'Création de comptes',
    help: "Écriture: créer des comptes. Utilisé par l'import MCP.",
  },
};

export function isApiKeyScope(value: string): value is ApiKeyScope {
  return (API_KEY_SCOPES as readonly string[]).includes(value);
}

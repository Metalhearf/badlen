/**
 * Scopes for programmatic API keys: seven reads, and two writes that exist for the
 * MCP import path.
 *
 * The list started read-only and no longer is. `transactions:write` and
 * `accounts:write` were added so Claude Code or Claude Desktop can push the
 * operations it extracted from a statement, which means a leaked key is not merely
 * a leaked view of the figures: it can create an account and write operations into
 * one. No scope here deletes anything, so the damage a stolen key can do stays
 * additive and visible, but calling this surface read-only would tell the reader the
 * wrong thing about what revoking a key is for.
 *
 * What is still true, and is the rule rather than the accident: never a credentials
 * scope. The three provider keys the settings screen stores (Moralis, CoinGecko,
 * OpenFIGI) stay off the programmatic surface entirely, because a key that can read
 * the other keys turns one leak into all of them. There is no Claude key among them
 * any more: that provider left with the statement extraction, and the reading is done
 * by the client that calls these scopes rather than by anything holding a key here.
 *
 * Shared so the API validates against the same list the web UI offers.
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

/** French labels + help text for each scope, used by the settings UI. */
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

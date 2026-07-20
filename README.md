# Badlen

Gestion de patrimoine financier, auto-hébergée et open source. Réunit comptes courants, livrets,
CTO, PEA, assurances-vie, ETF et crypto dans un tableau de bord sobre: patrimoine net/brut,
évolution, répartition par classe d'actif, performance par ligne.

Les données sont **déclaratives** (saisie manuelle et import CSV/PDF). Deux intégrations
automatiques gratuites sont prévues: soldes crypto depuis vos adresses BTC/ETH, et prix des ETF par
ISIN. Vous hébergez le tout, vos données restent chez vous.

## Stack

- **Monorepo** pnpm (`apps/api`, `apps/web`, `packages/shared`)
- **API**: NestJS + Prisma + PostgreSQL, auth Argon2 + JWT (cookies HttpOnly), secrets chiffrés AES-256-GCM
- **Web**: React + Vite + PWA, Tailwind v4 (design tokens custom), Recharts
- **Partagé**: types, schéma canonique d'import, calculs (Decimal) de patrimoine et de performance

## Développement local

Prérequis: Node 22+, pnpm 11+, Docker.

```bash
pnpm install
docker compose -f docker-compose.dev.yml up -d       # Postgres (+ Adminer sur :8081)

cp apps/api/.env.example apps/api/.env               # puis générez les secrets (voir le fichier)
pnpm --filter @badlen/api exec prisma migrate dev   # crée le schéma

pnpm dev                                             # API :3001, web :5173
```

Le front (`:5173`) proxifie `/api` vers l'API (`:3001`).

## Vérifications

```bash
pnpm -r lint
pnpm -r typecheck
pnpm -r test
pnpm -r build
```

## Auto-hébergement

```bash
cp .env.example .env      # renseignez les secrets et l'URL publique
docker compose up -d --build
```

Le service `web` (port `WEB_PORT`, 8080 par défaut) sert l'app et proxifie l'API. Placez votre
propre reverse proxy (Traefik, Caddy...) devant pour l'HTTPS, et mettez `COOKIE_SECURE=true`. Des
exemples de labels Traefik sont commentés dans `docker-compose.yml`.

## Sources de données

Certaines sources gratuites (Yahoo Finance via `yahoo-finance2`, scrapers de fonds FR) reposent sur
des endpoints non officiels, en zone grise vis-à-vis de leurs CGU. C'est acceptable pour un usage
personnel auto-hébergé où chacun fait tourner l'outil pour son propre portefeuille. Ne redistribuez
pas de données de prix mises en cache et n'en faites pas un SaaS commercial.

## Licence

[AGPL-3.0](./LICENSE).

# The demo

What [demo.badlen.fr](https://demo.badlen.fr) serves: the web app built with
`VITE_STATIC_DEMO=1`, and the real API in a worker of the page, on PGlite (PostgreSQL compiled
to WebAssembly). The repository's migrations build the schema and `DemoSeedService` seeds the
demo account, dated that day. The result is kept in the browser's IndexedDB as a snapshot, one
per build, day and language, that every new tab starts from. A tab's own copy is named by an id
in its `sessionStorage` (`apps/web/src/demo/demoDatabase.ts`): a reload finds its changes,
closing the tab loses them, and the next start purges copies untouched for a day. **Reset the
demo**, in the top bar's notice, drops the tab's copy. Nothing typed leaves the browser. The one request out is the project's Umami page-view counter (`countVisits` in
`apps/web/src/demo/staticDemo.ts`): `data-domains` keeps it silent anywhere but demo.badlen.fr,
and the visitor can switch it off from the notice in the top bar.

```sh
pnpm build:demo   # → apps/demo/dist, ready for any static host that falls back to index.html
```

It builds `@badlen/shared`, the API and the app, bundles the API with esbuild (`build.mjs`),
copies PGlite's files beside it, and fails if the output breaks Cloudflare's limits (20,000
files, 25 MiB each). The `CI / Static demo` job builds it and starts it in Chromium
on every push that touches more than the documentation, the sites or markdown
(`apps/web/e2e/static-demo.spec.ts`), served with the CSP of `_headers` (`preview.config.mjs`),
so a script the policy forbids fails the job rather than the live demo.

## What a new feature needs here

Nothing, as a rule: a route, a screen, a migration or a seeded row reaches the demo on its own.
Three cases need a line, and the CI job is what tells you:

- **A dependency a browser cannot run** (a native module, the file system, a socket): stub it
  in `STUB` in `build.mjs`.
- **A new required variable** in `apps/api/src/config/configuration.ts`: give it a value in
  `src/worker.mjs`.
- **An upgrade of Nest, Prisma or PGlite** can break `src/fetch-adapter.mjs` or a shim in
  `src/shims/`.

In the app, `apps/web/src/demo/staticDemo.ts` is the only module that reads
`VITE_STATIC_DEMO`. A setting that only touches the account's own figures opens with
`<DemoLock local>`; everything else stays veiled.

## Publishing on Cloudflare

Done once in the Cloudflare dashboard, the way the front page's project (`site/wrangler.jsonc`)
and the documentation's (`docs/wrangler.jsonc`) were. Nothing in the repository deploys.

1. **Workers & Pages → Create → Import a repository**, and pick `Metalhearf/badlen`.
2. Project name: `badlen-demo`, the `name` in `wrangler.jsonc`.
3. Build settings:
   - Build command: `pnpm run build:demo`
   - Deploy command: `npx wrangler deploy`
   - Root directory (advanced): `apps/demo`
4. Save and deploy, then wait for the first build to go green.
5. **Settings → Domains & Routes → Add → Custom domain**: `demo.badlen.fr`. The badlen.fr zone
   is already on Cloudflare, so the DNS record is created for you.

`wrangler.jsonc` publishes `dist/` as plain files, with `not_found_handling:
"single-page-application"` so that `/operations` or a reload on any screen opens the app.

/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Set by `pnpm build:demo`: the API runs in a worker of the page (demo/staticDemo.ts). */
  readonly VITE_STATIC_DEMO?: string;
}

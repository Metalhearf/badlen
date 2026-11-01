#!/usr/bin/env node
/**
 * `pnpm logos`: rewrites the coin logos the app ships, `apps/web/public/logos/crypto/` and
 * the list of them in `apps/web/src/lib/cryptoLogos.ts`, from `@web3icons/core` (MIT).
 *
 * Run by hand, a few times a year: it is the only step that reaches the network (npm), and
 * the app itself never fetches a logo. `COINS` is the coins Yahoo quotes in euros, which is
 * what Badlen can value (`yahooSymbol` in quote-refresh.service.ts); Yahoo publishes no
 * such list, so it is kept here, joined on the CoinGecko id because symbols collide.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CORE = '@web3icons/core@4.0.58';
const COMMON = '@web3icons/common@0.11.53';
const SVGO = 'svgo@4.1.0';

// Yahoo answered `<TICKER>-EUR` for these on 2026-10-31, among CoinGecko's top 250.
const COINS = {
  AAVE: 'aave',
  ADA: 'cardano',
  ALGO: 'algorand',
  AR: 'arweave',
  ATOM: 'cosmos',
  AVAX: 'avalanche-2',
  AXS: 'axie-infinity',
  BAT: 'basic-attention-token',
  BCH: 'bitcoin-cash',
  BDX: 'beldex',
  BEAM: 'beam-2',
  BNB: 'binancecoin',
  BSV: 'bitcoin-cash-sv',
  BTC: 'bitcoin',
  CAKE: 'pancakeswap-token',
  CHZ: 'chiliz',
  CRO: 'crypto-com-chain',
  CRV: 'curve-dao-token',
  DAI: 'dai',
  DASH: 'dash',
  DCR: 'decred',
  DOGE: 'dogecoin',
  DOT: 'polkadot',
  ETC: 'ethereum-classic',
  ETH: 'ethereum',
  FET: 'fetch-ai',
  FIL: 'filecoin',
  GLM: 'golem',
  GNO: 'gnosis',
  HBAR: 'hedera-hashgraph',
  ICP: 'internet-computer',
  IOTA: 'iota',
  LINK: 'chainlink',
  LTC: 'litecoin',
  LUNC: 'terra-luna',
  MANA: 'decentraland',
  NEO: 'neo',
  QNT: 'quant-network',
  RAY: 'raydium',
  RUNE: 'thorchain',
  SAND: 'the-sandbox',
  SHIB: 'shiba-inu',
  SOL: 'solana',
  THETA: 'theta-token',
  TRX: 'tron',
  TUSD: 'true-usd',
  TWT: 'trust-wallet-token',
  USDC: 'usd-coin',
  USDT: 'tether',
  VET: 'vechain',
  XDC: 'xdce-crowd-sale',
  XLM: 'stellar',
  XMR: 'monero',
  XRP: 'ripple',
  XTZ: 'tezos',
  ZEC: 'zcash',
};

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'apps/web/public/logos/crypto');
const LIST = join(ROOT, 'apps/web/src/lib/cryptoLogos.ts');

/** Relative luminance of a #rgb or #rrggbb colour (WCAG). */
function luminance(hex) {
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const work = mkdtempSync(join(tmpdir(), 'badlen-logos-'));
try {
  execFileSync('npm', ['pack', CORE, COMMON, '--silent'], { cwd: work, stdio: 'ignore' });
  for (const tgz of readdirSync(work).filter((f) => f.endsWith('.tgz'))) {
    const dir = join(work, tgz.startsWith('web3icons-core') ? 'core' : 'common');
    mkdirSync(dir);
    execFileSync('tar', ['xzf', join(work, tgz), '-C', dir, '--strip-components=1']);
  }
  const meta = (name) =>
    import(pathToFileURL(join(work, 'common/dist/metadata', `${name}.js`)).href);
  // Networks first: where a coin is both, the token drawing is often white-on-nothing.
  const entries = [...(await meta('networks')).networks, ...(await meta('tokens')).tokens];

  const raw = join(work, 'raw');
  mkdirSync(raw);
  for (const [ticker, id] of Object.entries(COINS)) {
    const entry = entries.find((e) => e.id === id && e.variants?.includes('branded'));
    if (!entry) throw new Error(`${ticker}: no branded logo for "${id}" in ${COMMON}`);
    const [kind, name] = entry.filePath.split(':');
    const js = readFileSync(
      join(
        work,
        'core/dist/svgs',
        kind === 'network' ? 'networks' : 'tokens',
        'branded',
        `${name}.svg.js`,
      ),
      'utf8',
    );
    const literal = /'((?:[^'\\]|\\.)*)'/s.exec(js)?.[1];
    if (!literal) throw new Error(`${ticker}: no SVG string in ${name}.svg.js`);
    const svg = literal
      .replace(/\\n/g, '\n')
      .replace(/\\(['\\])/g, '$1')
      .replace(' class="web3icons"', '');
    writeFileSync(join(raw, `${ticker}.svg`), svg);
    // Logos are drawn straight on the theme's ground (AssetMark): one flat colour that a
    // ground would swallow has to take the theme's ink there instead.
    const colours = [...svg.matchAll(/(?:fill|stop-color)="#([0-9a-f]{3}|[0-9a-f]{6})"/gi)].map(
      (m) => luminance(m[1]),
    );
    if (colours.every((l) => l > 0.9)) console.warn(`${ticker}: white only, add it to WHITE_ONLY`);
    if (colours.every((l) => l < 0.07)) console.warn(`${ticker}: dark only, add it to DARK_ONLY`);
  }

  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT).filter((f) => f.endsWith('.svg'))) rmSync(join(OUT, f));
  // Two decimals on a 24-unit box is a fiftieth of a pixel at the size it is drawn.
  execFileSync('npx', ['--yes', SVGO, '-q', '-p', '2', '-f', raw, '-o', OUT], { stdio: 'inherit' });

  const tickers = Object.keys(COINS).sort();
  writeFileSync(
    LIST,
    `// Written by \`pnpm logos\` (tools/logos.mjs): the coins with a file in public/logos/crypto.\n` +
      `export const CRYPTO_LOGOS: ReadonlySet<string> = new Set([\n` +
      tickers.map((t) => `  '${t}',\n`).join('') +
      `]);\n`,
  );
  console.log(`${tickers.length} logos written to ${OUT}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

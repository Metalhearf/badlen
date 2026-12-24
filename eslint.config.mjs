import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import badlen from './tools/eslint-rules/index.mjs';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dev-dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/*.config.*',
      '**/vite.config.ts',
      // Prisma emits the contract's types here; they are generated, not authored.
      'apps/api/src/prisma/contract.d.ts',
    ],
  },
  // A disable comment that stops matching anything is itself a finding: it is how an
  // exemption outlives the line it was written for.
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-namespace': 'off',
    },
  },
  {
    // The two classic rules only: the preset's others audit code for a compiler this app does not run.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  {
    // The house rules about this app's markup. tools/eslint-rules/index.mjs says why
    // they are lint rules rather than vitest files reading `src/` as text.
    // Both extensions: a class list is a string, and a `.ts` module holding one is as
    // able to spell a floor or a measure wrongly as the markup beside it.
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { badlen },
    rules: {
      'badlen/announce-outcomes': [
        'error',
        {
          exempt: [
            {
              file: 'pages/settings/SecurityTab.tsx',
              says: "t('sessions.current')",
              reason:
                'marks the session being used in the list: a standing state, not the ' +
                'outcome of a gesture.',
            },
            {
              file: 'components/tools/NetSalary.tsx',
              says: 'afterTax',
              reason:
                'the last line of a payslip, shown once the reader has typed their own ' +
                'withholding rate. It is a figure that appears because a field was ' +
                'filled, not a verdict on a gesture that succeeded or failed.',
            },
            {
              file: 'pages/settings/DataCard.tsx',
              says: "t('data.boxActive')",
              reason:
                'names which of the two boxes the reader picked. The radio says it ' +
                'already, and a screen reader reads "1 of 2" from it, so announcing it ' +
                'again would read the same choice twice.',
            },
            {
              file: 'pages/Progression.tsx',
              says: "t('youAreHere')",
              reason:
                'marks which of the four steps the path puts the reader on, read from ' +
                'the tier reached: a standing state, not the outcome of a gesture.',
            },
          ],
        },
      ],
      'badlen/border-colour': 'error',
      'badlen/busy-not-disabled': 'error',
      'badlen/chart-box': 'error',
      'badlen/chart-tooltip': 'error',
      'badlen/dialog-keyboard': 'error',
      'badlen/dialog-shell': 'error',
      'badlen/focus-ring': 'error',
      'badlen/listbox-name': 'error',
      'badlen/measure': 'error',
      'badlen/self-tinted-ground': 'error',
      'badlen/tooltip-card': 'error',
      'badlen/touch-floor': 'error',
    },
  },
  {
    // Tests included: a suite that sends the header is not a reader of it, but one that
    // looks it up the way the product does would be a second trust judgement.
    files: ['apps/api/src/**/*.ts'],
    plugins: { badlen },
    rules: {
      'badlen/trusted-ip': [
        'error',
        {
          header: 'x-forwarded-for',
          readers: [
            {
              file: 'common/throttling.ts',
              why: 'trustedRequestIp, which weighs the chain against TRUSTED_PROXY_HOPS',
            },
            {
              file: 'auth/session-ip.test.ts',
              why: 'the suite that owns the question, and the one that sends the header',
            },
          ],
        },
      ],
    },
  },
  {
    // The rule the API's own doors answer to. Tests are left out: they write the tables a
    // point is made of through their own doubles, which is a fixture and not a door.
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/**/*.test.ts'],
    plugins: { badlen },
    rules: {
      'badlen/take-the-point': [
        'error',
        {
          // What `ValuationService.computeForUser` reads to make a point.
          tables: ['Account', 'Holding', 'ManualBalance', 'PriceHistory', 'Trade', 'Asset'],
          taker: 'this.snapshots',
          controllers: [
            'accounts/accounts.controller.ts',
            'positions/positions.controller.ts',
            'data-io/data-io.controller.ts',
            'admin/quotes.controller.ts',
          ],
          writers: [
            {
              file: 'accounts/accounts.service.ts',
              takes: 'the ten write routes of accounts.controller.ts, each of them',
            },
            {
              file: 'bank-sync/bank-sync.service.ts',
              takes: 'settle, after the one balance it writes',
            },
            {
              file: 'accounts/snapshots.service.ts',
              takes: 'the backfill itself: it stores prices and rebuilds the points',
            },
            {
              file: 'admin/quotes.service.ts',
              takes: 'the three write routes of quotes.controller.ts, for each holder',
            },
            { file: 'data-io/data-io.service.ts', takes: 'POST /data/import, on the way out' },
            {
              file: 'data-io/wipe.service.ts',
              takes: 'nothing to take: the erasure takes the stored history away too',
            },
            {
              file: 'demo/demo-seed.service.ts',
              takes: 'the seed writes the demo history itself, and it is frozen',
            },
            {
              file: 'bank-sync/close-sessions.ts',
              takes: 'nothing to take: it flags a bank link to reconnect, not a figure',
            },
            {
              file: 'hand-over/hand-over.service.ts',
              takes: 'nothing to take: it flags which accounts the letter lists, not a figure',
            },
            {
              file: 'import/statement.service.ts',
              takes: 'nothing to take: it keeps a CSV column mapping, not a figure',
            },
            {
              file: 'positions/lots.service.ts',
              takes: 'the three lot routes, which rewrite the past as well',
            },
            {
              file: 'positions/positions.service.ts',
              takes: 'nothing to take: it caches an ETF composition, not a figure',
            },
            {
              file: 'positions/quote-refresh.service.ts',
              takes: 'POST /positions/:id/refresh, once a quote came back',
            },
          ],
          exempt: [
            {
              file: 'accounts/accounts.controller.ts',
              route: 'patch',
              reason: 'no field of PatchAccountDto moves the value of an account',
            },
            {
              file: 'data-io/data-io.controller.ts',
              route: 'exportWithPassphrase',
              reason: 'an export reads; the POST is for the passphrase',
            },
            {
              file: 'data-io/data-io.controller.ts',
              route: 'wipeFinancial',
              reason: 'the erasure takes the stored history with the rest',
            },
          ],
        },
      ],
    },
  },
  {
    // The demonstration's shims that must be a CommonJS module, because what `require`
    // answers is the shape they stand in for (`require('stream')` is a class).
    files: ['**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);

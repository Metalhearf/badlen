import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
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
      // Prisma writes its client here; it is generated, not authored.
      'apps/api/src/generated/**',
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
    // The house rules about this app's markup. tools/eslint-rules/index.mjs says why
    // they are lint rules rather than vitest files reading `src/` as text.
    files: ['apps/web/src/**/*.tsx'],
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
      'badlen/dialog-keyboard': 'error',
      'badlen/dialog-shell': 'error',
      'badlen/focus-ring': 'error',
      'badlen/touch-floor': 'error',
    },
  },
);

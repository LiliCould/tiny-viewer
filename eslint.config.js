import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import tinyViewer from './eslint-rules/index.js';

const COMMON_IGNORES = [
  'node_modules/**',
  'out/**',
  'dist/**',
  'coverage/**',
  'test-results/**',
  'playwright-report/**',
  '.yarn/**',
  '.opencode/**',
  '.superpowers/**',
  '.husky/**',
  'src/locales/**',
];

const tsFiles = ['**/*.ts', '**/*.tsx'];

export default tseslint.config(
  { ignores: COMMON_IGNORES },
  {
    files: ['**/*.{js,mjs,cjs}'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
    },
  },
  ...tseslint.configs.recommended.map((config) => ({
    ...config,
    files: tsFiles,
  })),
  {
    files: [...tsFiles, '**/*.{js,mjs,cjs}'],
    plugins: { 'tiny-viewer': tinyViewer },
    linterOptions: {
      reportUnusedDisableDirectives: 'error',
    },
  },
  {
    files: tsFiles,
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'tiny-viewer/no-inline-ipc-channel': 'error',
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'tiny-viewer/no-hardcoded-ui-text': 'error',
      'tiny-viewer/no-raw-style-values': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'electron',
                'electron/*',
                '**/main/**',
                '**/main',
                'node:*',
                'fs',
                'path',
                'os',
                'child_process',
              ],
              message:
                'Renderer code must not import Electron, Node built-ins, or main-process modules. Use the typed preload API.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'require', message: 'Renderer runs without Node integration.' },
        { name: 'process', message: 'Renderer runs without Node integration.' },
        { name: 'Buffer', message: 'Renderer runs without Node integration.' },
        { name: '__dirname', message: 'Renderer runs without Node integration.' },
        { name: '__filename', message: 'Renderer runs without Node integration.' },
        { name: 'module', message: 'Renderer runs without Node integration.' },
      ],
    },
  },
  {
    files: ['src/preload/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/main/**', '**/main', '**/renderer/**', '**/renderer'],
              message: 'Preload must not import main-process or renderer modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/main/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/renderer/**', '**/renderer'],
              message: 'Main process must not import renderer modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    languageOptions: {
      globals: {},
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'electron',
                'electron/*',
                'react',
                'react/*',
                'react-dom',
                'react-dom/*',
                'react-i18next',
                'i18next',
                '**/main/**',
                '**/renderer/**',
                '**/preload/**',
              ],
              message:
                'Shared layer must stay platform-neutral: no Electron, React, main, preload, or renderer imports.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'Shared layer must not depend on DOM globals.' },
        { name: 'document', message: 'Shared layer must not depend on DOM globals.' },
        { name: 'navigator', message: 'Shared layer must not depend on DOM globals.' },
        { name: 'localStorage', message: 'Shared layer must not depend on DOM globals.' },
        { name: 'sessionStorage', message: 'Shared layer must not depend on DOM globals.' },
      ],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
);

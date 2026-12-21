import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';

const lintFiles = ['**/*.{js,mjs,cjs}', 'bin/www'];

export default [
  {
    ignores: [
      'node_modules/**',
      'logs/**',
      'coverage/**',
      'packages/resume-master/**',
    ],
  },
  {
    files: lintFiles,
    ...js.configs.recommended,
  },
  {
    files: ['**/*.js', 'bin/www'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: globals.node,
    },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: globals.node,
    },
  },
  {
    files: ['public/js/**'],
    languageOptions: {
      sourceType: 'script',
      globals: {
        ...globals.browser,
        marked: 'readonly',
      },
    },
  },
  {
    files: lintFiles,
    rules: {
      eqeqeq: ['error', 'always'],
      'no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-console': 'error',
    },
  },
  eslintConfigPrettier,
];

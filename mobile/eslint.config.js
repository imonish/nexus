// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const prettierRecommended = require('eslint-plugin-prettier/recommended');

module.exports = defineConfig([
  expoConfig,
  prettierRecommended,
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      // Quality rule from the brief: strict TypeScript, no `any`.
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // Helper scripts run in Node, not in the app.
    files: ['scripts/*.js'],
    languageOptions: { globals: { __dirname: 'readonly' } },
  },
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*', 'expo-env.d.ts', 'stage/*'],
  },
]);

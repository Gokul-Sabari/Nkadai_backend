import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'src/generated', 'tmp', 'output', 'load-results'] },
  js.configs.recommended,
  { files: ['scripts/*.mjs'], languageOptions: { globals: { process: 'readonly', URL: 'readonly', setInterval: 'readonly', clearInterval: 'readonly', console: 'readonly', fetch: 'readonly', AbortSignal: 'readonly' } } },
  ...tseslint.configs.recommended,
);

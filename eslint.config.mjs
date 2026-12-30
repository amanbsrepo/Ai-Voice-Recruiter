import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });
const config = [
  { ignores: ['.next/**', 'coverage/**', 'out/**', 'build/**'] },
  { files: ['**/*.{js,jsx,mjs,cjs}'] },
  ...compat.extends('next/core-web-vitals'),
];

export default config;

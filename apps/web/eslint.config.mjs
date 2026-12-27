import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';

/** @type {import('eslint').Linter.Config[]} */
const eslintConfig = [
  ...nextCoreWebVitals,
  {
    ignores: [
      '.next/**',
      'public/sw.js',
      'public/sw.js.map',
      'node_modules/**',
      'e2e/**',
    ],
  },
  {
    rules: {
      // Reglas de estilo/migración progresiva como warning para no romper CI con código existente,
      // manteniendo como error las reglas críticas de React Hooks y bugs reales.
      '@next/next/no-img-element': 'warn',
      'react-hooks/exhaustive-deps': 'warn',
      'react/no-unescaped-entities': 'off',
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
      'react-hooks/immutability': 'off',
      'react-hooks/static-components': 'off',
      'react-hooks/purity': 'off',
      'react-hooks/refs': 'off',
    },
  },
];

export default eslintConfig;

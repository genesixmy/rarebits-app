export default [{
  files: ['src/**/*.{js,jsx}', 'tests/**/*.js', 'tools/**/*.js', 'vite.config.js'],
  languageOptions: {
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
  rules: {
    'no-debugger': 'error',
    'no-eval': 'error',
    'no-implied-eval': 'error',
    'no-new-func': 'error',
    'no-script-url': 'error',
  },
}];

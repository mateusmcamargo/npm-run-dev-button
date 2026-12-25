const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
    // copy of vs code downloaded by the integration tests
    { ignores: ['.vscode-test/'] },
    js.configs.recommended,
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'commonjs',
            globals: { ...globals.node },
        },
        rules: {
            // the ansi regex has to match escape characters
            'no-control-regex': 'off',
        },
    },
    {
        files: ['test/integration/**/*.js'],
        languageOptions: {
            globals: { ...globals.mocha },
        },
    },
];
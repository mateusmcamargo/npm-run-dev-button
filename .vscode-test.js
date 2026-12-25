const { defineConfig } = require('@vscode/test-cli');

module.exports = defineConfig({
    files: 'test/integration/**/*.test.js',
    workspaceFolder: 'test/fixtures/app',
    // the extension does not run in restricted mode, and other extensions would only add noise
    launchArgs: ['--disable-workspace-trust', '--disable-extensions'],
    mocha: {
        ui: 'tdd',
        timeout: 30000,
    },
});
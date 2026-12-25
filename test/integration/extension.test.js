const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const EXTENSION_ID = 'mateuscamargo.npm-dev-button';
// written by test/fixtures/app/dev.js
const MARKER = path.join(os.tmpdir(), 'npm-dev-button-test.marker');

async function waitFor(condition, ms, what) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 200));
    }
    assert.fail(`timed out waiting for ${what}`);
}

suite('extension', () => {
    let internals;

    suiteSetup(async () => {
        fs.rmSync(MARKER, { force: true });
        const extension = vscode.extensions.getExtension(EXTENSION_ID);
        assert.ok(extension, `${EXTENSION_ID} is not installed`);
        await extension.activate();
        // same module instance the extension host loaded
        internals = require(path.join(extension.extensionPath, 'extension.js'))._test;
    });

    suiteTeardown(() => {
        fs.rmSync(MARKER, { force: true });
    });

    test('activates', () => {
        assert.strictEqual(vscode.extensions.getExtension(EXTENSION_ID).isActive, true);
    });

    test('registers its commands', async () => {
        const commands = await vscode.commands.getCommands(true);
        assert.ok(commands.includes('npmDevButton.toggle'));
        assert.ok(commands.includes('npmDevButton.showLog'));
    });

    test('shows the status bar item in a workspace with a package.json', async () => {
        const { statusItem } = internals.state();
        let visible;
        const { show, hide } = statusItem;
        statusItem.show = () => ((visible = true), show.call(statusItem));
        statusItem.hide = () => ((visible = false), hide.call(statusItem));
        try {
            await internals.refreshVisibility();
        } finally {
            statusItem.show = show;
            statusItem.hide = hide;
        }
        assert.strictEqual(visible, true);
        assert.strictEqual(statusItem.text, '$(debug-start) npm run dev');
        assert.strictEqual(statusItem.command, 'npmDevButton.toggle');
    });

    test('runs the configured command in its terminal and stops it', async () => {
        await vscode.commands.executeCommand('npmDevButton.toggle');
        await waitFor(() => internals.state().session?.started, 20000, 'the command to be sent');

        const { session, statusItem } = internals.state();
        assert.strictEqual(session.command, 'npm run dev');
        assert.strictEqual(session.terminal.name, 'dev');
        assert.strictEqual(statusItem.text, '$(debug-stop) Stop Dev');

        await waitFor(() => fs.existsSync(MARKER), 20000, 'the dev script to run');
        const cwd = vscode.workspace.workspaceFolders[0].uri.fsPath;
        assert.strictEqual(fs.realpathSync(fs.readFileSync(MARKER, 'utf8')), fs.realpathSync(cwd));

        const closed = new Promise((resolve) => vscode.window.onDidCloseTerminal((t) => t === session.terminal && resolve()));
        await vscode.commands.executeCommand('npmDevButton.toggle');
        assert.strictEqual(internals.state().session, undefined);
        assert.strictEqual(statusItem.text, '$(debug-start) npm run dev');
        await closed;
    });
});
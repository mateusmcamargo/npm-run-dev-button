const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const { createVscodeStub, loadExtension, activate } = require('./vscode-stub.js');

const { normalizeUrl, detectUrl, portOf, candidateUrls, INTERRUPTED_EXIT_CODES } = loadExtension(createVscodeStub())._test;

// fake shell execution that yields the given output chunks
function fakeExecution(chunks) {
    return {
        async *read() {
            for (const chunk of chunks) yield chunk;
        },
    };
}

test('normalizeUrl drops trailing punctuation and maps 0.0.0.0 to localhost', () => {
    assert.strictEqual(normalizeUrl('http://localhost:5173/.'), 'http://localhost:5173/');
    assert.strictEqual(normalizeUrl('http://0.0.0.0:3000'), 'http://localhost:3000');
});

test('portOf uses the explicit port or the protocol default', () => {
    assert.strictEqual(portOf('http://localhost:5173'), 5173);
    assert.strictEqual(portOf('http://localhost'), 80);
    assert.strictEqual(portOf('https://localhost'), 443);
    assert.strictEqual(portOf('not a url'), undefined);
});

test('candidateUrls puts the fallback url first without duplicates', () => {
    const urls = candidateUrls('http://127.0.0.1:3000');
    const entries = [...urls];
    assert.deepStrictEqual(entries[0], [3000, 'http://127.0.0.1:3000']);
    assert.strictEqual(entries.filter(([port]) => port === 3000).length, 1);
    assert.ok(urls.has(5173));
});

test('detectUrl finds a url in colored vite output', async () => {
    const output = '\u001b[32m  ➜  Local:\u001b[39m   \u001b[36mhttp://localhost:\u001b[1m5174\u001b[22m/\u001b[39m\n';
    const url = await detectUrl(fakeExecution([output]), new AbortController().signal, 1000);
    assert.strictEqual(url, 'http://localhost:5174/');
});

test('detectUrl joins a url split between two chunks', async () => {
    const url = await detectUrl(
        fakeExecution(['ready on http://localhost:51', '73/\n']),
        new AbortController().signal,
        1000
    );
    assert.strictEqual(url, 'http://localhost:5173/');
});

test('detectUrl gives up when the output has no url', async () => {
    const url = await detectUrl(fakeExecution(['compiling...\n']), new AbortController().signal, 1000);
    assert.strictEqual(url, undefined);
});

test('detectUrl stops on abort', async () => {
    const abort = new AbortController();
    const never = {
        async *read() {
            yield await new Promise(() => {});
        },
    };
    const pending = detectUrl(never, abort.signal, 10000);
    abort.abort();
    assert.strictEqual(await pending, undefined);
});

test('ctrl+c exit codes are not failures', () => {
    for (const code of [130, -1073741510, 3221225786]) assert.ok(INTERRUPTED_EXIT_CODES.has(code));
    assert.ok(!INTERRUPTED_EXIT_CODES.has(1));
});

// starts a tcp server on a free port, standing in for the dev server
async function listen() {
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return { server, url: `http://127.0.0.1:${server.address().port}` };
}

test('the button shows up when the workspace has a package.json', async () => {
    const stub = createVscodeStub({ packageJsons: 1 });
    await activate(stub);
    assert.strictEqual(stub.statusItem.visible, true);
    assert.strictEqual(stub.statusItem.text, '$(debug-start) npm run dev');
});

test('the button stays hidden without a package.json', async () => {
    const stub = createVscodeStub({ packageJsons: 0 });
    await activate(stub);
    assert.strictEqual(stub.statusItem.visible, false);
});

test('the button shows up when the package.json search fails', async () => {
    const stub = createVscodeStub({ packageJsons: new Error('search failed') });
    await activate(stub);
    assert.strictEqual(stub.statusItem.visible, true);
});

test('both commands are registered', async () => {
    const stub = createVscodeStub();
    await activate(stub);
    assert.deepStrictEqual([...stub.commands.keys()].sort(), ['npmDevButton.showLog', 'npmDevButton.toggle']);
});

test('starting without a workspace folder shows an error and opens no terminal', async () => {
    const stub = createVscodeStub({ folders: [] });
    await activate(stub);
    await stub.commands.get('npmDevButton.toggle')();
    assert.match(stub.calls.errors[0], /Open a project folder/);
    assert.strictEqual(stub.calls.terminals.length, 0);
});

test('a missing working directory shows an error and opens no terminal', async () => {
    const stub = createVscodeStub({ settings: { workingDirectory: 'apps/web' }, existingPaths: [] });
    await activate(stub);
    await stub.commands.get('npmDevButton.toggle')();
    assert.match(stub.calls.errors[0], /Working directory not found/);
    assert.strictEqual(stub.calls.terminals.length, 0);
});

test('the configured command runs in the terminal and the browser stays closed when openBrowser is off', async () => {
    const stub = createVscodeStub({ settings: { command: 'pnpm dev', openBrowser: false } });
    await activate(stub);
    await stub.commands.get('npmDevButton.toggle')();
    const [terminal] = stub.calls.terminals;
    assert.deepStrictEqual(terminal.sent, ['pnpm dev']);
    assert.strictEqual(terminal.options.name, 'dev');
    assert.strictEqual(terminal.options.cwd.fsPath, '/workspace');
    assert.strictEqual(stub.statusItem.text, '$(debug-stop) Stop Dev');
    assert.deepStrictEqual(stub.calls.opened, []);
});

test('the browser opens once the server accepts connections', async (t) => {
    const { server, url } = await listen();
    t.after(() => server.close());
    const stub = createVscodeStub({ settings: { fallbackUrl: url, startupTimeoutSeconds: 5 } });
    await activate(stub);
    await stub.commands.get('npmDevButton.toggle')();
    assert.deepStrictEqual(stub.calls.opened, [url]);
    assert.deepStrictEqual(stub.calls.warnings, []);
});

test('a browser that cannot be opened shows a warning with the url', async (t) => {
    const { server, url } = await listen();
    t.after(() => server.close());
    const stub = createVscodeStub({ settings: { fallbackUrl: url, startupTimeoutSeconds: 5 } });
    stub.vscode.env.openExternal = async () => false;
    await activate(stub);
    await stub.commands.get('npmDevButton.toggle')();
    assert.match(stub.calls.warnings[0], new RegExp(`The browser could not be opened.*${url}`));
});
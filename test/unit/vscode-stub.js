const Module = require('node:module');
const path = require('node:path');

const EXTENSION_PATH = path.join(__dirname, '..', '..', 'extension.js');

const DEFAULT_SETTINGS = {
    command: 'npm run dev',
    workingDirectory: '',
    terminalName: 'dev',
    terminalIcon: 'developer-tools',
    terminalColor: 'terminal.ansiMagenta',
    shellPath: '',
    fallbackUrl: 'http://localhost:5173',
    openBrowser: true,
    startupTimeoutSeconds: 60,
};

const disposable = () => ({ dispose() {} });
const event = () => disposable;

class Uri {
    constructor(value) {
        this.fsPath = value;
        this.path = value;
    }
    toString() {
        return this.path;
    }
    static file(value) {
        return new Uri(value);
    }
    static parse(value) {
        return new Uri(value);
    }
    static joinPath(base, ...parts) {
        return new Uri(path.join(base.fsPath, ...parts));
    }
}

// minimal fake of the 'vscode' module, it only covers what extension.js uses.
// every call that matters to a test is recorded in `calls`
function createVscodeStub({ settings = {}, folders = ['/workspace'], packageJsons = 1, existingPaths } = {}) {
    const values = { ...DEFAULT_SETTINGS, ...settings };
    const calls = { errors: [], warnings: [], terminals: [], opened: [] };
    const commands = new Map();
    const statusItem = { visible: false, show() { this.visible = true; }, hide() { this.visible = false; }, dispose() {} };

    const vscode = {
        Uri,
        ThemeColor: class { constructor(id) { this.id = id; } },
        ThemeIcon: class { constructor(id) { this.id = id; } },
        StatusBarAlignment: { Left: 1, Right: 2 },
        window: {
            createOutputChannel: () => ({ info() {}, warn() {}, error() {}, show() {}, dispose() {} }),
            createStatusBarItem: () => statusItem,
            showErrorMessage: async (message) => void calls.errors.push(message),
            showWarningMessage: async (message) => void calls.warnings.push(message),
            showQuickPick: async (items) => items[0],
            createTerminal(options) {
                const terminal = { options, sent: [], show() {}, sendText(text) { this.sent.push(text); }, dispose() {} };
                calls.terminals.push(terminal);
                return terminal;
            },
            onDidCloseTerminal: event(),
        },
        workspace: {
            workspaceFolders: folders.map((folder) => ({ name: path.basename(folder), uri: Uri.file(folder) })),
            getConfiguration: () => ({ get: (key) => values[key] }),
            findFiles: async () => {
                if (packageJsons instanceof Error) throw packageJsons;
                return Array.from({ length: packageJsons }, (_, i) => Uri.file(`/workspace/${i}/package.json`));
            },
            createFileSystemWatcher: () => ({ onDidCreate: event(), onDidDelete: event(), dispose() {} }),
            onDidChangeConfiguration: event(),
            onDidChangeWorkspaceFolders: event(),
            fs: {
                stat: async (uri) => {
                    if (existingPaths && !existingPaths.includes(uri.fsPath)) throw new Error('ENOENT');
                    return {};
                },
            },
        },
        commands: {
            registerCommand(id, handler) {
                commands.set(id, handler);
                return disposable();
            },
        },
        env: {
            asExternalUri: async (uri) => uri,
            openExternal: async (uri) => {
                calls.opened.push(uri.toString());
                return true;
            },
        },
    };

    return { vscode, calls, commands, statusItem };
}

// loads a fresh copy of extension.js on top of the given stub, so no state leaks between tests
function loadExtension(stub) {
    const originalLoad = Module._load;
    Module._load = function (request, ...rest) {
        if (request === 'vscode') return stub.vscode;
        return originalLoad.call(this, request, ...rest);
    };
    try {
        delete require.cache[require.resolve(EXTENSION_PATH)];
        return require(EXTENSION_PATH);
    } finally {
        Module._load = originalLoad;
    }
}

// activates the extension and waits for the async work started by activate()
async function activate(stub) {
    const extension = loadExtension(stub);
    extension.activate({ subscriptions: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    return extension;
}

module.exports = { createVscodeStub, loadExtension, activate };
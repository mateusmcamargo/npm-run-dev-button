// stand-in dev server: leaves a marker so the test knows the command ran, then stays alive
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

fs.writeFileSync(path.join(os.tmpdir(), 'npm-dev-button-test.marker'), process.cwd());
setInterval(() => {}, 1000);
// Creates the Python environment and prepares the local Postgres binaries. Works on macOS, Linux and Windows.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { venvPython } from './python.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)), run = (c, a) => spawnSync(c, a, { cwd: root, stdio: 'inherit' }).status === 0;
if (!existsSync(venvPython(root)) && !['python3', 'python', 'py'].some((p) => spawnSync(p, ['-c', 'import sys;sys.exit(sys.version_info<(3,12))']).status === 0 && run(p, ['-m', 'venv', '.venv']))) { console.error('Install Python 3.12 or newer, then run this again.'); process.exit(1); }
if (!run(venvPython(root), ['-m', 'pip', 'install', '-q', '-r', 'backend/requirements.txt'])) process.exit(1);
// npm may block this package's install step, which only links Postgres libraries inside its own folder.
const pkgs = join(root, 'node_modules/@embedded-postgres');
for (const d of existsSync(pkgs) ? readdirSync(pkgs) : []) { const s = join(pkgs, d, 'scripts/hydrate-symlinks.js'); if (existsSync(s)) run(process.execPath, [s]); }
console.log('Ready. Next: npm run build, then npm run dev');

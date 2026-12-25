// Builds the web client and stamps it with the Git revision.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), client = join(root, 'client');
const git = (...a) => { try { return execFileSync('git', a, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; } };
const r = spawnSync(process.execPath, [join(client, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: client, stdio: 'inherit', env: process.env });
if (r.status) process.exit(r.status);
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const info = { version, revision: process.env.GIT_SHA || git('rev-parse', 'HEAD') || 'unversioned', dirty: process.env.GIT_DIRTY ? process.env.GIT_DIRTY === '1' : !!git('status', '--porcelain'), builtAt: new Date().toISOString() };
writeFileSync(join(client, 'dist/build-info.json'), JSON.stringify(info));
if (!existsSync(join(client, 'dist/index.html')) || !readdirSync(join(client, 'dist/assets')).some((f) => f.endsWith('.js'))) { console.error('The web build is incomplete.'); process.exit(1); }
console.log('Built', info.version, info.revision, info.dirty ? '(local changes)' : '');

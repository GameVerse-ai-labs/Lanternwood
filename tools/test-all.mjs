// Runs every fast check at once: database guard, backend, client logic and types.
import { spawn } from 'node:child_process'; import { connect } from 'node:net'; import { fileURLToPath } from 'node:url';
import { PORT, TEST_URL, startDb } from './dev-db.mjs'; import { offerLibpq, venvPython } from './python.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)), py = venvPython(root); offerLibpq(root);
const up = await new Promise((r) => { const s = connect(PORT, '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
const pg = process.env.TEST_DATABASE_URL || up ? null : await startDb(), env = { ...process.env, TEST_DATABASE_URL: process.env.TEST_DATABASE_URL || TEST_URL };
const run = (name, c, a) => new Promise((done) => { let out = ''; const p = spawn(c, a, { cwd: root, env }); p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d)); p.on('error', (e) => (out += e)); p.on('close', (code) => { console.log(`${code ? 'FAIL' : 'ok  '} ${name}`); if (code) console.log(out); else console.log('     ' + (out.trim().split('\n').findLast((l) => /passed|pass \d|refused/.test(l)) ?? '')); done(code ? 1 : 0); }); });
const r = await Promise.all([run('database guard', py, ['tools/check_db_guard.py']), run('backend', py, ['-m', 'pytest', '-q', '-rs', 'backend/tests']), run('client logic', process.execPath, ['--test', 'tools/ground.test.mjs']), run('types', process.execPath, ['client/node_modules/typescript/bin/tsc', '--noEmit', '-p', 'client'])]);
await pg?.stop(); process.exit(r.some(Boolean) ? 1 : 0);

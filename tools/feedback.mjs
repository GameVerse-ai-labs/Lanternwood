// Shows player feedback. Works whether or not the game is running. See backend/tools/feedback.py for the options.
import { spawnSync } from 'node:child_process'; import { connect } from 'node:net'; import { fileURLToPath } from 'node:url';
import { DEV_URL, PORT, startDb } from './dev-db.mjs'; import { offerLibpq, venvPython } from './python.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)), args = process.argv.slice(2); offerLibpq(root);
const elsewhere = process.env.DATABASE_URL || args.some((a) => a.startsWith('--url')) || args.includes('--help');
const up = elsewhere || await new Promise((r) => { const s = connect(PORT, '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
const pg = up ? null : await startDb(), r = spawnSync(venvPython(root), ['-m', 'backend.tools.feedback', ...args], { cwd: root, stdio: 'inherit', env: { DATABASE_URL: DEV_URL, PYTHONUTF8: '1', ...process.env } });
await pg?.stop(); process.exit(r.status ?? 1);

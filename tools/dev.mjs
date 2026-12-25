// Local database + API, serving the built client on http://localhost:8000
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offerLibpq, venvPython } from './python.mjs';
import { DEV_URL, startDb } from './dev-db.mjs';
const root = fileURLToPath(new URL('..', import.meta.url)); offerLibpq(root);
const pg = process.env.DATABASE_URL ? null : await startDb();
const app = spawn(venvPython(root), ['-m', 'uvicorn', 'backend.app.main:app', '--host', '127.0.0.1', '--port', process.env.PORT || '8000', '--ws-max-size', '4096'], { cwd: root, stdio: 'inherit', env: { DATABASE_URL: DEV_URL, LOCAL_DEV: '1', ...process.env } });
let ending = false; const end = async (code) => { if (ending) return; ending = true; app.kill('SIGTERM'); await pg?.stop(); process.exit(code); };
app.on('exit', (c) => end(c ?? 0)); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => end(0));

import { delimiter, join } from 'node:path';
export const venvPython = (root) => join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
// Windows Smart App Control can block psycopg's unsigned library. It then falls back to a libpq found on PATH, so offer the signed one bundled with local Postgres.
export const offerLibpq = (root) => { if (process.platform === 'win32') process.env.PATH = [join(root, 'node_modules/@embedded-postgres/windows-x64/native/bin'), process.env.PATH].join(delimiter); };

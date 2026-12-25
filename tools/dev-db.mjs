// Runs a project-local Postgres 16 for machines without Docker. Data stays in .data/pg.
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export const PORT = 54329, DEV_URL = `postgres://app:local_only@127.0.0.1:${PORT}/lanternwood`, TEST_URL = `postgres://app:local_only@127.0.0.1:${PORT}/lanternwood_test`;
export async function startDb() {
  const dir = join(fileURLToPath(new URL('..', import.meta.url)), '.data/pg');
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'app', password: 'local_only', port: PORT, persistent: true, initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories='], onLog: () => {}, onError: (e) => e && console.error(String(e)) });
  const fresh = !existsSync(join(dir, 'PG_VERSION')); if (fresh) await pg.initialise(); await pg.start(); if (fresh) for (const d of ['lanternwood', 'lanternwood_test']) await pg.createDatabase(d);
  return pg;
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) { const pg = await startDb(); console.log(`Postgres is ready on 127.0.0.1:${PORT}`); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, async () => { await pg.stop(); process.exit(0); }); }

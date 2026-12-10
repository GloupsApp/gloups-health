// Runs the end-to-end suite with one worker per core, each on its own copy of
// the database, so files that run at the same time never see each other's
// rows. TEST_DATABASE_URL names a migrated database; it stays untouched and
// serves as the template for the copies, which are dropped afterwards.
//
// usage: bun scripts/test-e2e.ts [bun test options]
import { availableParallelism } from 'node:os';
import { SQL } from 'bun';

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database.');

const template = decodeURIComponent(new URL(url).pathname.slice(1));
const workers = availableParallelism();
// test/test-api.ts connects each worker, numbered from 1, to its copy.
const copies = Array.from({ length: workers }, (_, index) => `${template}_${index + 1}`);
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

// Copies are made from the maintenance database: Postgres refuses to copy a
// template that has open connections.
const maintenance = new URL(url);
maintenance.pathname = '/postgres';
const sql = new SQL(maintenance.toString());

const dropCopies = async () => {
  for (const copy of copies) await sql.unsafe(`DROP DATABASE IF EXISTS ${quote(copy)} WITH (FORCE)`);
};

let code = 1;
try {
  await dropCopies();
  for (const copy of copies) await sql.unsafe(`CREATE DATABASE ${quote(copy)} TEMPLATE ${quote(template)}`);
  // In random order, so a test that leans on what another left behind fails.
  const tests = Bun.spawn(['bun', 'test', './test', `--parallel=${workers}`, '--randomize', ...process.argv.slice(2)], {
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  code = await tests.exited;
} finally {
  await dropCopies();
  await sql.close();
}
process.exit(code);

import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/effect-postgres/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { Data, Effect } from 'effect';
import { databaseUrl } from '../config';
import { Database, databaseLayer } from './database';

const migrationsFolder = resolve(import.meta.dirname, '../../drizzle');
const prismaMigrationsFolder = resolve(import.meta.dirname, '../../prisma/migrations');

class MigrationHistoryError extends Data.TaggedError('MigrationHistoryError')<{ readonly message: string }> {}

function applyMigrations(db: Database, adoptPrisma: boolean) {
  return db.transaction(() =>
    Effect.gen(function* () {
      yield* db.execute(sql`SELECT pg_advisory_xact_lock(hashtext('mioum:drizzle:migrate'))`);
      const config = { migrationsFolder };
      const [baseline, ...later] = readMigrationFiles(config);
      if (!baseline?.name?.endsWith('_mioum_baseline')) {
        return yield* new MigrationHistoryError({ message: 'The Drizzle baseline migration is missing' });
      }

      const {
        rows: [state],
      } = yield* db.execute<{ prisma: boolean; drizzle: boolean }>(sql`
      SELECT
        to_regclass('public."_prisma_migrations"') IS NOT NULL AS prisma,
        to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS drizzle
    `);
      if (!state) return yield* new MigrationHistoryError({ message: 'Could not check migration history' });

      const applied = state.drizzle
        ? yield* db.execute<{ hash: string; name: string | null }>(
            sql`SELECT hash, name FROM drizzle.__drizzle_migrations`,
          )
        : undefined;
      const recordedBaseline = applied?.rows.find(({ name }) => name === baseline.name);
      if (recordedBaseline && recordedBaseline.hash !== baseline.hash) {
        return yield* new MigrationHistoryError({
          message: 'The applied Drizzle baseline checksum does not match',
        });
      }

      if (adoptPrisma && !state.prisma) {
        return yield* new MigrationHistoryError({
          message: 'Adoption requires a database managed by Prisma',
        });
      }
      if (adoptPrisma && recordedBaseline) return;
      if (!adoptPrisma && state.prisma && !recordedBaseline) {
        return yield* new MigrationHistoryError({
          message: 'Existing Prisma database. Run db:migrate:adopt first',
        });
      }
      if (!adoptPrisma) return yield* migrate(db, config);

      if (applied?.rows.length) {
        return yield* new MigrationHistoryError({
          message: 'Drizzle history is missing the expected baseline',
        });
      }
      if (later.length) {
        return yield* new MigrationHistoryError({
          message: 'Adopt from the release that introduced the Drizzle baseline',
        });
      }

      const originalMigrations = readMigrationFiles({ migrationsFolder: prismaMigrationsFolder });
      const { rows } = yield* db.execute<{ migration_name: string; checksum: string; finished: boolean }>(sql`
      SELECT migration_name, checksum, finished_at IS NOT NULL AS finished
      FROM public."_prisma_migrations"
      WHERE rolled_back_at IS NULL
    `);
      const checksums = new Map(
        rows.filter(({ finished }) => finished).map((row) => [row.migration_name, row.checksum]),
      );
      if (
        rows.length !== originalMigrations.length ||
        checksums.size !== originalMigrations.length ||
        originalMigrations.some(({ name, hash }) => !name || checksums.get(name) !== hash)
      ) {
        return yield* new MigrationHistoryError({
          message: 'Prisma history does not match the checked-in migrations',
        });
      }

      // The PostgreSQL migrator supports baseline adoption through its init option.
      const adoption = { ...config, init: true };
      yield* migrate(db, adoption);
    }),
  );
}

await Effect.runPromise(
  Effect.gen(function* () {
    const url = yield* databaseUrl;
    yield* Database.pipe(
      Effect.flatMap((db) => applyMigrations(db, process.argv.includes('--adopt-prisma'))),
      Effect.provide(databaseLayer(url)),
    );
  }),
);
